"""Read-only Atlas candidates. Recheck the source before showing a recovered conversation."""
from pathlib import Path
import sqlite3
import re
import json
from knowledge import STATE, ROOT, digest, dataset

def recovered(data, snapshot):
    projects = {p["id"]: p for p in data["projects"] if p.get("private") is False
                and p["status"] == "active"}
    private = [Path(r).resolve() for p in data["projects"] if p.get("private", True)
               for r in [p.get("root"), *p.get("roots", [])] if r and r.startswith("/")]
    known = {s["uid"] for s in data["sessions"]}
    home = Path.home()
    connections = {}
    def query(path, stmt, args=()):
        if path not in connections:
            connections[path] = sqlite3.connect(path.as_uri()+"?mode=ro", uri=True)
        return connections[path].execute(stmt,args)
    result = {}
    try:
        if digest(sorted(r[0] for r in query(ROOT/"revoked.sqlite","select id from denied"))) != snapshot["policy"]:
            return {}
        for uid, rec in snapshot.get("recovered", {}).items():
            pid = rec["pid"]
            if pid not in projects or uid in known:
                continue
            p = projects[pid]
            if digest(p["name"],p.get("tags"),p.get("nextStep"),p.get("context")) != rec["projectRev"]:
                continue
            tool, sid = rec["tool"],rec["id"]
            if uid != tool.lower()+":"+sid:
                continue
            if tool=="Codex":
                row=query(home/".codex/state_5.sqlite",
                    "select updated_at,updated_at_ms,cwd,title,rollout_path from threads where id=? and archived=0",(sid,)).fetchone()
                if not row or not row[4]:
                    continue
                f=Path(row[4])
                if not f.is_file(): f=Path(str(f)+".zst")
                if not f.is_file() or not f.resolve().is_relative_to(home/".codex/sessions"):
                    continue
                row=row[:4]
            elif tool=="Hermes":
                profile, sep, key = sid.partition("/")
                if not sep or not re.fullmatch(r"(?:\.hermes|[a-zA-Z0-9_-]+)",profile):continue
                f=(home/".hermes" if profile==".hermes" else home/".hermes/profiles"/profile)/"state.db"
                if not f.is_file() or not f.resolve().is_relative_to(home/".hermes"):continue
                row=query(f,"select coalesce(last_activity_at,ended_at,started_at),transcript_revision,cwd,title from sessions where id=? and not archived and not hidden",(key,)).fetchone()
            else:continue
            if not row or digest(*row)!=rec["stamp"]:continue
            if private and (not row[2] or any(Path(row[2]).resolve().is_relative_to(r) for r in private)):continue
            result[uid]=dict(uid=uid,id=sid,tool=tool,projectId=pid,projectName=p["name"],
                title=rec["title"],updatedAt=rec["at"],originKind="desktop",messageCount=rec["n"],
                preview="",external=True)
    finally:
        for conn in connections.values():conn.close()
    return result

def can_read(tool, sid):
    snap=json.loads((STATE/"semantic.json").read_text())
    from live_memory import valid
    data=dataset()
    live,sources=valid(data)
    if live:return any(s["tool"]==tool and s["id"]==sid for s in sources)
    return tool.lower()+":"+sid in recovered(data,snap)
