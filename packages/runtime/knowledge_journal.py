"""Private event journal, durable revocations and replayable graph outbox."""

from __future__ import annotations
import asyncio
import json
import sqlite3
from collections import defaultdict
from contextlib import closing
from pathlib import Path
from knowledge import digest, scrub, rows_for


class Journal:
    def __init__(self, root, allowed):
        self.root = Path(root)
        self.allowed = set(allowed)
        self.db = sqlite3.connect(self.root / "journal.sqlite", timeout=8)
        self.db.executescript("""
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,pid TEXT,body TEXT,receipt INTEGER DEFAULT 0);
        CREATE INDEX IF NOT EXISTS scope ON events(pid);
        CREATE TABLE IF NOT EXISTS vectors(id TEXT PRIMARY KEY,vec BLOB);
        CREATE TABLE IF NOT EXISTS aliases(pid TEXT,kind TEXT,alias TEXT,PRIMARY KEY(pid,kind,alias));
        CREATE TABLE IF NOT EXISTS cursors(pid TEXT,origin TEXT,stamp TEXT,PRIMARY KEY(pid,origin));
        """)
        self.db.execute(
            "ATTACH DATABASE ? AS policy", (str(self.root / "revoked.sqlite"),)
        )
        self.db.execute("CREATE TABLE IF NOT EXISTS policy.denied(id TEXT PRIMARY KEY)")
        self.denied = {r[0] for r in self.db.execute("SELECT id FROM policy.denied")}
        self.revoke(self.denied)

    def close(self):
        self.db.close()

    def revoke(self, ids):
        ids = set(ids)
        if not ids:
            return
        events = [json.loads(r[0]) for r in self.db.execute("SELECT body FROM events")]
        while True:
            extra = {
                e["id"]
                for e in events
                if ids.intersection(e["data"].get("derived_from", []))
            } - ids
            if not extra:
                break
            ids.update(extra)
        with self.db:
            self.db.executemany(
                "INSERT OR IGNORE INTO policy.denied VALUES(?)", [(i,) for i in ids]
            )
            self.db.executemany("DELETE FROM events WHERE id=?", [(i,) for i in ids])
            self.db.executemany("DELETE FROM vectors WHERE id=?", [(i,) for i in ids])
        self.denied.update(ids)

    def append(self, e, fail=None):
        pid = e["project_id"]
        if pid not in self.allowed or e["id"] in self.denied:
            return False
        if self.denied.intersection(e["data"].get("derived_from", [])):
            self.revoke([e["id"]])
            return False
        raw = json.dumps(e, sort_keys=True, ensure_ascii=False)
        with self.db:
            row = self.db.execute(
                "SELECT body FROM events WHERE id=?", (e["id"],)
            ).fetchone()
            if row:
                if row[0] != raw:
                    raise ValueError("Conflito de revisão imutável")
                return False
            self.db.execute(
                "INSERT INTO events(id,pid,body) VALUES(?,?,?)", (e["id"], pid, raw)
            )
            self.db.execute(
                "INSERT INTO cursors VALUES(?,?,?) ON CONFLICT(pid,origin) DO UPDATE SET stamp=max(stamp,excluded.stamp)",
                (pid, e["source"] + "/" + e["profile"], e["recorded_at"]),
            )
            if fail == "before_commit":
                raise InterruptedError(fail)
        if fail == "after_commit_before_receipt":
            raise InterruptedError(fail)
        return True

    def events(self, projects, raw=False):
        ids = sorted(set(projects) & self.allowed)
        return [
            json.loads(r[0])
            for r in self.db.execute(
                "SELECT body FROM events WHERE pid IN ("
                + ",".join("?" for _ in ids)
                + ") AND id NOT IN (SELECT id FROM policy.denied)"
                + ("" if raw else " AND receipt>=0") + " ORDER BY rowid",
                ids,
            )
        ]

    def project(self, projects):
        from knowledge_graph import project

        groups = defaultdict(list)
        for e in self.events(projects):
            groups[e["project_id"]].append(
                dict(revision=e["id"], source=e["kind"], at=e["valid_from"])
            )
        visible = set()

        async def run():
            from graphiti_core.driver.relate_driver import RelateDriver

            driver = RelateDriver(str(self.root / "events.relate"))
            try:
                for pid in sorted(set(projects) & self.allowed):
                    rows = await project(None, pid, groups[pid], driver)
                    if len(rows) != len(groups[pid]):
                        raise RuntimeError("Projeção incompleta")
                    visible.update(r["revision"] for r in rows)
            finally:
                await driver.close()

        asyncio.run(run())
        with self.db:
            self.db.executemany(
                "UPDATE events SET receipt=1 WHERE id=? AND receipt=0",
                [(i,) for i in visible],
            )
        return visible

    def backup(self, path):
        with closing(sqlite3.connect(path)) as target:
            self.db.backup(target)

    def restore(self, path):
        with closing(sqlite3.connect(path)) as source:
            source.backup(self.db)
        self.revoke(self.denied)

    def ingest(self, data, projects):
        from datetime import datetime, timezone

        count = 0
        scope = set(projects) & self.allowed
        active = defaultdict(set)

        def add(
            pid,
            kind,
            identity,
            stamp,
            title,
            fields,
            source="Bordo",
            sid="",
            recorded=None,
        ):
            nonlocal count
            if pid not in scope or not stamp:
                return
            try:
                at = (
                    datetime.fromisoformat(stamp)
                    .astimezone(timezone.utc)
                    .isoformat()
                    .replace("+00:00", "Z")
                )
            except (TypeError, ValueError):
                return
            text = scrub(title)[:220]
            eid = digest(pid, kind, identity, at, text, fields)
            active[pid].add(eid)
            if self.db.execute("SELECT 1 FROM events WHERE id=?", (eid,)).fetchone():
                return
            e = dict(
                id=eid,
                project_id=pid,
                kind=kind,
                text=text,
                valid_from=at,
                recorded_at=recorded
                or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                source=source,
                profile=(
                    sid.split(":", 1)[-1].split("/")[0]
                    if source == "Hermes" and "/" in sid
                    else "local"
                ),
                session_id=sid,
                data=fields,
            )
            count += int(self.append(e))

        for p in data["projects"]:
            pid = p["id"]
            if pid not in scope or p.get("private"):
                continue
            with self.db:
                self.db.execute("DELETE FROM aliases WHERE pid=?", (pid,))
                for k, v in [("api", p.get("apiId"))] + [("name", a) for a in p.get("aliases",[])] + [
                    ("root", r) for r in p.get("roots", [])
                ]:
                    if v:
                        self.db.execute(
                            "INSERT OR IGNORE INTO aliases VALUES(?,?,?)",
                            (pid, k, digest(v)),
                        )
            for s in rows_for(data, pid, raw=True):
                add(
                    pid,
                    "session",
                    s["sessionId"],
                    s["at"],
                    s["source"] + " · sessão",
                    {
                        "destination": "available",
                        "client": s["source"],
                        "digest": s["revision"],
                    },
                    s["source"],
                    s["sessionId"],
                )
                row=data.get("continuous",{}).get(s["sessionId"],{})
                if row.get("pid")==pid and row.get("read"):
                    for b in row["analysis"]:
                        if not b.get("mid") or b.get("part"):continue
                        add(pid,"passage",b["mid"],b["at"],b["quote"],{"mid":b["mid"],"role":b["role"]},s["source"],s["sessionId"])
                        if b.get("reflection"):
                            add(pid,"reflection",b["mid"],b["at"],b["reflection"],{"mid":b["mid"],"category":b["reflectionKind"]},"Hermes",s["sessionId"])
            if p.get("context"):
                add(
                    pid,
                    "objective",
                    "context",
                    p.get("updatedAt"),
                    p["context"],
                    {"objective": scrub(p["context"])[:180]},
                )
            if p.get("nextStep"):
                add(
                    pid,
                    "task",
                    "next",
                    p.get("updatedAt"),
                    p["nextStep"],
                    {"task": "next", "status": "open"},
                )
        for t in data["tasks"]:
            add(
                t.get("projectId"),
                "task",
                t["id"],
                t.get("updatedAt") or t.get("createdAt"),
                t["title"],
                {"task": digest(t["id"]), "status": t.get("status")},
            )
        for f in data["memoryFacts"]:
            add(
                f.get("projectId"),
                f["kind"],
                f["id"],
                f.get("validFrom"),
                f.get("title"),
                {
                    "entity": digest(f.get("entityId")),
                    "origin": f.get("provenance"),
                    **(
                        {
                            "choice": scrub(f.get("title"))[:180],
                            "reason": scrub(f.get("detail"))[:180],
                        }
                        if f["kind"] == "decision"
                        else {}
                    ),
                },
                recorded=f.get("recordedAt"),
            )
        for d in data["deliverables"]:
            add(
                d.get("projectId"),
                "artifact",
                d["id"],
                d.get("updatedAt"),
                d["title"],
                {
                    "approved": bool(d.get("approved")),
                    "revision": str(d.get("version", ""))[:55],
                },
            )
        for edge in data["memoryEdges"]:
            if edge["source"] in scope and edge["target"] in scope:
                add(
                    edge["source"],
                    "relation",
                    edge["id"],
                    edge["createdAt"],
                    edge["label"],
                    {
                        "target": edge["target"],
                        "relation": edge["type"],
                        "origin": edge["origin"],
                    },
                )
        for w in data["environment"]["worktrees"]:
            pid = w.get("projectId")
            if pid in scope and w.get("path"):
                with self.db:
                    self.db.execute(
                        "INSERT OR IGNORE INTO aliases VALUES(?,?,?)",
                        (pid, "worktree", digest(w["path"])),
                    )
        # A missing session can reflect deletion, reassignment or privacy change.
        # Purge it instead of exposing an old association on a historical query.
        removed = [
            e["id"]
            for e in self.events(scope,raw=True)
            if (e["kind"] == "session" or ("continuous" in data and e["kind"] in ("passage","reflection"))) and e["id"] not in active[e["project_id"]]
        ]
        removed_ids = set(removed)
        self.removed_projects = (
            {e["project_id"] for e in self.events(scope,raw=True) if e["id"] in removed_ids}
            if removed
            else set()
        )
        if removed:
            with self.db:
                self.db.executemany(
                    "DELETE FROM events WHERE id=?", [(i,) for i in removed]
                )
                self.db.executemany(
                    "DELETE FROM vectors WHERE id=?", [(i,) for i in removed]
                )
        # Negative receipt keeps operational history out of the graph. Restore
        # to the outbox when classification changes, even after a restart.
        from curation import visible
        hidden={(s["projectId"],s["uid"]) for s in data["sessions"] if not visible(s)}
        with self.db:
            for pid in scope:
                for eid,body,receipt in self.db.execute("select id,body,receipt from events where pid=?", (pid,)).fetchall():
                    e=json.loads(body)
                    if e["kind"] not in ("session","passage","reflection"): continue
                    hide=(pid,e.get("session_id")) in hidden
                    if hide != (receipt < 0):
                        self.db.execute("update events set receipt=? where id=?",(-1 if hide else 0,eid))
                        self.removed_projects.add(pid)
        return count
