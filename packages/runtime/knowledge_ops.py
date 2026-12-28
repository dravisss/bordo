"""Incremental projection job. No sockets or external analysis."""

from __future__ import annotations

import asyncio
import fcntl
import json
import shutil
import time
from contextlib import closing
from collections import Counter
from knowledge import STATE, dataset, digest
from knowledge_journal import Journal


def refresh(force=False):
    start = time.monotonic()
    receipt = STATE / "last-refresh.json"
    from knowledge import refresh_due
    if not force and not refresh_due():
        return {"status": "fresh"}
    if shutil.disk_usage(STATE).free < 20 * 1024**3:
        return {"status": "disk"}
    data = dataset()
    scope = {p["id"] for p in data["projects"] if p.get("private") is False}
    with (STATE / "writer.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"status": "busy"}
        from live_memory import sync
        from curator import scan
        census=scan(data)
        data=dataset()
        original=data
        data,incremental=sync(data)
        incremental["queue"]=incremental.get("queue",0)+census["pending"]
        if incremental.get("status")=="ok":
            from live_memory import read,FILE
            data=dict(data,continuous=read(FILE).get("cache",{}))
        with closing(Journal(STATE, scope)) as j:
            old = {
                r[0]
                for r in j.db.execute(
                    "SELECT DISTINCT pid FROM events UNION SELECT pid FROM aliases"
                )
            }
            # Retain immutable source events from confirmed aliases. They are
            # outside active scope; privacy/revocation still takes precedence.
            for pid in old - scope - data.get("projectRedirects",{}).keys():
                with j.db:
                    for table in ["events", "aliases", "cursors"]:
                        j.db.execute("DELETE FROM " + table + " WHERE pid=?", (pid,))
                from knowledge_graph import project

                for file in ("events.relate", "topics.relate", digest(pid) + ".relate"):
                    if (STATE / file).exists():
                        asyncio.run(project(STATE / file, pid, []))
                (STATE / (digest(pid) + ".vectors")).unlink(missing_ok=True)
            history={}
            for previous,canonical in data.get("projectRedirects",{}).items():
                if canonical not in scope or previous not in old:continue
                # Project historical records not present in today's catalog as well.
                if j.db.execute("SELECT 1 FROM events WHERE pid=? AND receipt>=0",(previous,)).fetchone() and (STATE/"events.relate").exists():
                    from knowledge_graph import project
                    asyncio.run(project(STATE/"events.relate",previous,[]))
                history[previous]=[json.loads(r[0]) for r in j.db.execute("SELECT body FROM events WHERE pid=?",(previous,))]
                with j.db:
                    j.db.execute("UPDATE events SET receipt=-1 WHERE pid=?",(previous,))
            added = j.ingest(data, scope)
            for previous,canonical in data.get("projectRedirects",{}).items():
                if canonical not in scope or previous not in old:continue
                def stamp(e):return (e["kind"],e["text"],e["valid_from"],e["session_id"])
                seen={stamp(e) for e in j.events([canonical],raw=True)}
                for e in history[previous]:
                    if e["kind"] in ("session","passage","reflection","relation") or stamp(e) in seen:continue
                    copy=dict(e,id=digest("canonical",canonical,e["id"]),project_id=canonical,
                              data=dict(e["data"],derived_from=[e["id"]]))
                    added+=int(j.append(copy))
                    seen.add(stamp(e))
            events = j.events(scope)
            # Receipts are committed only after Graphiti reads back the projected IDs.
            dirty = {
                r[0]
                for r in j.db.execute("SELECT DISTINCT pid FROM events WHERE receipt=0")
            }
            dirty |= getattr(j, "removed_projects", set())
            if force:
                dirty = scope
            if dirty:
                j.project(dirty)
            counts = Counter(e["kind"] for e in events)
            sources = Counter(e["source"] for e in events if e["kind"] == "session")
            result = dict(
                status="ready",curator=census,incremental=incremental,
                curation=Counter(s.get("memoryKind","work") for s in data["sessions"] if s["projectId"] in scope),
                hiddenEvents=j.db.execute("select count(*) from events where receipt<0").fetchone()[0],
                projects=len(scope),
                withEvents=len({e["project_id"] for e in events}),
                kinds=counts,
                origins=sources,
                added=added,
                revision=digest(sorted(e["id"] for e in events)),
                aliases=dict(
                    j.db.execute("SELECT kind,count(*) FROM aliases GROUP BY kind")
                ),
                pending=j.db.execute(
                    "SELECT count(*) FROM events WHERE receipt=0"
                ).fetchone()[0],
                elapsed=round(time.monotonic() - start, 2),
                at=int(time.time()),
            )
        if incremental.get('status')=='ok':
            from semantic_atlas import semantic_links
            result['semanticLinks']=len(semantic_links(original,{},[],{}))
        temporary = receipt.with_suffix(".new")
        temporary.write_text(json.dumps(result))
        temporary.replace(receipt)
        return result
