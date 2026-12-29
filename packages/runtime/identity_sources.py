"""Read-only source identities. Never infer ownership from a generic folder or title."""
import json, re, sqlite3, urllib.parse
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from collections import defaultdict, Counter
from knowledge import STATE, digest, norm, scrub

HOME = Path.home()
SENSITIVE = re.compile(
    r"(?i)\bdonna?\b|privad|confidenc|segredo|credencia|senha|password|unimed|nordisk|shaira|\bfgb\b"
)


def records(path, sql):
    if not path.is_file() or path.is_symlink():
        return
    if path.name=='conversation_summaries.db':
        from catalogo_sql import query
        yield from query(path,sql)
        return
    with closing(
        sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=1)
    ) as db:
        yield from db.execute(sql)


def inventory():
    for sid, t, ms, cwd, title, path in records(
        HOME / ".codex/state_5.sqlite",
        "select id,updated_at,updated_at_ms,cwd,title,rollout_path from threads where archived=0 and source in ('vscode','cli','exec','unknown') and agent_role is null",
    ):
        if not path:
            continue
        f = Path(path)
        if not f.is_file():
            f = Path(path + ".zst")
        if f.is_file() and f.resolve().is_relative_to(HOME / ".codex/sessions"):
            yield "Codex", sid, t, cwd, title, digest(t, ms, cwd, title)
    for f in [HOME / ".hermes/state.db", *HOME.glob(".hermes/profiles/*/state.db")]:
        profile = f.parent.name
        if profile in ("donna", "intent-check") or not f.resolve().is_relative_to(
            HOME / ".hermes"
        ):
            continue
        if not re.fullmatch(r"(?:\.hermes|[\w-]+)", profile):
            continue
        for sid, t, rev, cwd, title in records(
            f,
            "select id,coalesce(last_activity_at,ended_at,started_at),transcript_revision,cwd,title from sessions where not archived and not hidden and message_count>0 and source in ('desktop','local','cli','tui')",
        ):
            yield "Hermes", profile + "/" + sid, t, cwd, title, digest(
                t, rev, cwd, title
            )
    for f in HOME.glob(".gemini/antigravity*/conversation_summaries.db"):
        for sid, t, uris, title in records(
            f,
            "select conversation_id,last_modified_time,workspace_uris,title from conversation_summaries",
        ):
            try:
                paths = json.loads(uris or "[]")
            except ValueError:
                continue
            if (
                isinstance(paths, list)
                and len(paths) == 1
                and isinstance(paths[0], str)
            ):
                cwd = urllib.parse.unquote(urllib.parse.urlparse(paths[0]).path)
                yield "Antigravity", sid, t, cwd, title, digest(t, cwd, title)
    # Claude's desktop archive and workspace rules are enforced by indexar.py.
    # Consume its live catalog below, including virtual workspaces.


def identity(data, base):
    audit = STATE / "identity-audit.json"
    facts = json.loads(audit.read_text()) if audit.exists() else {}
    counts = Counter(p["id"] for p in data["projects"])
    permitted = {
        p["id"]: p
        for p in data["projects"]
        if p.get("private") is False
        and counts[p["id"]] == 1
        and p.get("status") in ("active", "paused")
    }
    active = {k: p for k, p in permitted.items() if p["status"] == "active"}
    blocked = [
        Path(r).resolve()
        for p in data["projects"]
        if p["id"] not in permitted
        for r in [p.get("root"), *p.get("roots", [])]
        if r and r.startswith("/")
    ]
    roots = defaultdict(set)
    explicit = defaultdict(set)
    rejected = set()
    aliases = defaultdict(set)

    def slug(text):
        return re.sub("[^a-z0-9]", "", norm(text))

    for pid, p in active.items():
        a = facts.get(pid, {})
        if a.get("name") != p["name"] or SENSITIVE.search(p["name"]):
            a = {}
        for r in [p.get("root"), *p.get("roots", []), *a.get("roots", [])]:
            if r and r.startswith("/") and len(Path(r).parts) >= 5:
                roots[str(Path(r).resolve())].add(pid)
        for name in a.get("aliases", []):
            if len(slug(name)) >= 7:
                aliases[slug(name)].add(pid)
        for uid in a.get("uids", []):
            explicit[uid].add(pid)
        rejected.update((pid, u) for u in a.get("rejected", []))
    for tree in data.get("environment", {}).get("worktrees", []):
        if tree.get("exists") and tree.get("projectId") in active and tree.get("path"):
            roots[str(Path(tree["path"]).resolve())].add(tree["projectId"])
    for uid, rec in base.get("recovered", {}).items():
        owner=data.get('projectRedirects',{}).get(rec["pid"],rec["pid"])
        if owner in active:
            explicit[uid].add(owner)
    known = {s["uid"]: s for s in data["sessions"]}
    hits = {}
    excluded = 0

    def consider(uid, tool, sid, t, cwd, title, stamp, source=None):
        nonlocal excluded
        if not t or (
            source and (source["projectId"] not in permitted or source.get("archived"))
        ):
            return
        if SENSITIVE.search(str(title or "")[:350] + " " + str(cwd)):
            excluded += 1
            return
        path = Path(cwd).resolve() if cwd and cwd.startswith("/") else None
        if blocked and (not path or any(path.is_relative_to(b) for b in blocked)):
            excluded += 1
            return
        targets = explicit.get(uid, set()).copy()
        if path and not targets:
            for root in (path, *path.parents):
                if str(root) in roots:
                    targets = roots[str(root)]
                    break
        if not targets and path and path.parent in (HOME / "Apps", HOME / "Projects"):
            targets = aliases.get(slug(path.name), set())
        if len(targets) != 1 and uid not in explicit:
            return
        primary = base.get("recovered", {}).get(uid, {}).get("pid")
        for pid in sorted(targets):
            if (pid, uid) in rejected or (source and source["projectId"] == pid):
                continue
            if source and uid not in explicit and source["projectId"] in active:
                continue
            if SENSITIVE.search(active[pid]["name"]):
                continue
            try:
                at = (
                    source["updatedAt"]
                    if source
                    else datetime.fromtimestamp(t, timezone.utc).isoformat()
                )
            except (ValueError, TypeError, OverflowError, OSError):
                continue
            key = (
                "linked:" + digest(pid, uid)
                if source or (primary and pid != primary)
                else uid
            )
            hits[key] = dict(
                memoryKind=source.get("memoryKind","work") if source else "work",
                uid=key,
                id=sid,
                tool=tool,
                projectId=pid,
                projectName=active[pid]["name"],
                cwd=cwd or "",
                title=scrub(title or tool)[:125],
                updatedAt=at,
                originKind=source.get("originKind","desktop") if source else "desktop",
                messageCount=source.get("messageCount", 0) if source else 0,
                preview="",
                external=True,
                stamp=stamp,
            )
            if not source:
                from curation import classify
                hits[key]["memoryKind"]=classify(dict(hits[key],cwd=cwd),{},True)[0]

    for tool, sid, t, cwd, title, stamp in inventory():
        uid = tool.lower() + ":" + sid
        if uid not in known:
            consider(uid, tool, sid, t, cwd, title, stamp)
    unique = Counter(s["uid"] for s in data["sessions"])
    for uid, s in known.items():
        if unique[uid] != 1 or s.get("child") or s.get("autoLinked") or s.get("sourceBinding") or uid in data.get("sessionAssignments",{}):
            continue
        consider(
            uid,
            s["tool"],
            s["id"],
            s["updatedAt"],
            s.get("cwd"),
            s.get("title"),
            digest(uid, s["updatedAt"], s["projectId"]),
            s,
        )
    return (
        active,
        hits,
        excluded,
        {
            pid: a
            for pid, a in facts.items()
            if pid in active and active[pid]["name"] == a["name"]
        },
    )
