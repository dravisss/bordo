#!/usr/bin/env python3
"""
Adaptador real do Bordo: lê acervo.json (gerado por indexar.py), memoria.sqlite3,
conversas.json, rascunhos.json e state.json, e projeta no contrato BordoDataset do frontend React.
"""
from __future__ import annotations

import datetime as dt
from paridade import legacy, regroup, migrate_rooms
import hashlib
import json
import os
import sqlite3
import sys
import time
from contextlib import closing
from collections import Counter
from pathlib import Path
from typing import Any

HOME = Path.home()
DATA_DIR = HOME / "Library/Application Support/BordoEstudo3"
ACERVO_PATH = DATA_DIR / "acervo.json"
STATE_PATH = DATA_DIR / "bordo_next_state.json"
DELIVERY_PATH = DATA_DIR / "delivery_receipts.json"
ROOMS_PATH = DATA_DIR / "bordo_next_rooms.json"
DRAFTS_PATH = DATA_DIR / "bordo_next_drafts.json"
MEM_DB = DATA_DIR / "memoria.sqlite3"


def iso_from_ts(ts: Any) -> str:
    if isinstance(ts, str) and "T" in ts:
        return ts
    try:
        v = float(ts or 0)
        if v <= 0:
            return dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")
        while v > 1e11:
            v /= 1000.0
        return dt.datetime.fromtimestamp(v, dt.timezone.utc).isoformat().replace("+00:00", "Z")
    except Exception:
        return dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")


def read_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def write_json_secure(path: Path, value: Any) -> None:
    DATA_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    os.chmod(tmp, 0o600)
    tmp.replace(path)


def slug_id(root: str) -> str:
    base = Path(root).name or root
    short = hashlib.sha1(root.encode("utf-8")).hexdigest()[:6]
    clean = "".join(c.lower() if c.isalnum() else "-" for c in base).strip("-")
    return f"{clean}-{short}" if clean else short


def distinct_projects(acervo, previous, saved):
    """A common name alone is not a link between two repositories."""
    raw=acervo.get("projects",[])
    links={**previous.get("links",{}),**saved.get("links",{})}
    names={p["root"]:p["name"].casefold() for p in raw}
    trees={}
    for tree in acervo.get("trees",[]):
        trees.setdefault(tree.get("root"),set()).add(tree.get("path"))
    result=[]
    for group in regroup(raw,previous,saved):
        retained=[]
        for root in group["roots"]:
            siblings=[r for r in retained if names[r]==names[root]]
            if (not siblings or root in links or
                any(root in trees.get(r,()) or r in trees.get(root,()) for r in siblings)):
                retained.append(root)
            else:
                result.append(dict(name=group["name"],root=root,roots=[root]))
        result.append(dict(group,roots=retained))
    return result


def load_dataset(*, display=False) -> dict[str, Any]:
    acervo = read_json(ACERVO_PATH, {})
    previous = legacy()
    saved = read_json(STATE_PATH, {})
    previous["privateProjects"]={**previous.get("privateProjects",{}),**saved.get("privateProjects",{})}
    next_map: dict[str, str] = saved.get("next", {})
    context_map: dict[str, str] = saved.get("context", {})
    pinned_set: set[str] = set(saved.get("pinned", previous.get("pins", [])))
    if not saved.get("pinsMigrated") and not pinned_set:
        pinned_set.update(previous.get("pins",[]))
    approved_delivs: set[str] = set(saved.get("approvedDeliverables", []))
    fav_delivs: set[str] = set(saved.get("favoriteDeliverables", []))
    fav_skills: set[str] = set(saved.get("favoriteSkills", []))
    local_notes: list[dict[str, Any]] = saved.get("localTasks", [])
    local_decisions: list[dict[str, Any]] = saved.get("decisions", [])
    resolved_att: dict[str, str] = saved.get("resolvedAttention", {})

    from bordo_runtime import DB_PATH
    if DB_PATH.is_file():
        from catalogo_sql import query as read_catalog
        existing={f['id'] for f in local_decisions}
        for row in read_catalog(DB_PATH,"SELECT id,entity_id,project_id,kind,title,detail,source,provenance,valid_from,valid_to,recorded_at,superseded_by,contradicts_id FROM memory_facts WHERE kind='decision' ORDER BY valid_from DESC"):
            if row[0] not in existing:
                local_decisions.append(dict(zip('id entityId projectId kind title detail source provenance validFrom validTo recordedAt supersededBy contradictsId'.split(),row)))
    raw_projects = distinct_projects(acervo,previous,saved)
    raw_sessions = acervo.get("sessions", [])
    roots = {r:p['root'] for p in raw_projects for r in p['roots']}
    raw_counts=Counter(p['name'] for p in raw_projects)
    by_name = {p['name']:p['root'] for p in raw_projects if raw_counts[p['name']]==1}
    by_id = {slug_id(p['root']):p['root'] for p in raw_projects}
    def session_root(s):
        key = s["tool"].lower()+":"+s["id"]
        assigned = saved.get("sessionAssignments",{}).get(key)
        old = previous.get("assign",{}).get(s["tool"]+s["id"])
        return by_id.get(assigned) or by_name.get(old) or roots.get(s["root"],s["root"])
    raw_trees = acervo.get("trees", [])
    raw_ports = acervo.get("ports", [])
    raw_disk = acervo.get("disk", {})
    raw_library_obj = acervo.get("library", [])
    raw_library = raw_library_obj.get("rows", []) if isinstance(raw_library_obj, dict) else (raw_library_obj or [])
    raw_skills = acervo.get("skills", [])
    raw_daily = acervo.get("daily", [])
    raw_archive = acervo.get("archive", {}) or {}
    raw_mem = acervo.get("memory", {}) or {}

    now = time.time()
    root_to_id: dict[str, str] = {}
    root_to_name: dict[str, str] = {}
    sessions_by_root: dict[str, list[dict[str, Any]]] = {}
    for s in raw_sessions:
        sessions_by_root.setdefault(session_root(s), []).append(s)

    branch_by_root: dict[str, str] = {}
    for tr in raw_trees:
        if tr.get("main"):
            branch_by_root[tr.get("root", "")] = tr.get("branch", "main")

    projects: list[dict[str, Any]] = []
    for p in raw_projects:
        root = p.get("root", "")
        name = p.get("name") or Path(root).name
        pid = slug_id(root)
        for alias in p['roots']:
            root_to_id[alias] = pid
            root_to_name[alias] = name
        psess = sessions_by_root.get(root, [])
        last_ts = max((s.get("t", 0) for s in psess), default=0)

        # Faixa real de 14 dias a partir dos timestamps das sessões
        activity14d = [0] * 14
        for s in psess:
            age_days = int((now - (s.get("t", 0) or 0)) // 86400)
            if 0 <= age_days < 14:
                activity14d[13 - age_days] = min(5, activity14d[13 - age_days] + 1)

        is_external = root.startswith(('claude-external:', 'pi-external:'))
        status = "active" if (last_ts and (now - last_ts) < 21 * 86400) else "paused"
        projects.append(
            {
                "id": pid,
                "name": name,
                "root": root,
                "source": "mac", "roots": p["roots"], "private":bool(previous.get("privateProjects",{}).get(name)),
                "status": status,
                "category": "Externo" if is_external else ("Apps" if "/Apps/" in root else "Projetos"),
                "tags": [],
                "pinned": pid in pinned_set or name in pinned_set,
                "nextStep": next_map.get(pid, next_map.get(name) or ""),
                "context": context_map.get(pid, context_map.get(name) or ""),
                "branch": branch_by_root.get(root),
                "createdAt": iso_from_ts(min((s.get("t", 0) for s in psess if s.get("t")), default=now)),
                "updatedAt": iso_from_ts(last_ts or 1),
                "lastActivityAt": iso_from_ts(last_ts or 1),
                "activity14d": activity14d,
            }
        )

    # Projetos da API Bordo (quando presentes no archive)
    api_proj_id_map: dict[str, str] = {}
    # Só unir nomes exatos e inequívocos, mantendo os IDs da API.
    api_rows = raw_archive.get("projects", [])
    counts = Counter(p["name"].casefold() for p in api_rows)
    local_counts=Counter(p["name"].casefold() for p in projects)
    locals_by_name = {p["name"].casefold():p for p in projects if local_counts[p["name"].casefold()]==1}
    local_by_root = {p["root"]:p for p in projects}
    bound_counts=Counter(ap.get("localRoot") for ap in api_rows)
    for ap in api_rows:
        key = ap["name"].casefold()
        bound=ap.get("localRoot")
        local=local_by_root.get(bound) if bound and bound_counts[bound]==1 else None
        if not bound and counts[key]==1 and key in locals_by_name and not bound_counts[locals_by_name[key]["root"]]:
            local=locals_by_name[key]
        if local is not None and not local.get("apiId"):
            api_proj_id_map[str(ap["id"])]=local["id"]
            local["apiId"]=ap["id"]
            if ap.get("archived_at"): local["status"]="archived"
            local["category"]=ap.get("category") or local["category"]
            local["tags"]=sorted(set(local["tags"]+(ap.get("tags") or [])))
            local["createdAt"]=min(local["createdAt"],iso_from_ts(ap["created_at"]))
            local["lastActivityAt"]=max(local["lastActivityAt"],iso_from_ts(ap["updated_at"]))
            continue
        apid = f"api-{ap.get('id', '')}"
        api_proj_id_map[str(ap.get("id", ""))] = apid
        projects.append(
            {
                "id": apid,
                "name": ap.get("name", "Projeto API"),
                "root": f"api://bordo/{ap.get('id', '')}",
                "source": "api", "apiId":ap["id"], "roots":[],
                "status": "archived" if ap.get("archived_at") else ap.get("status", "active"),
                "category": ap.get("category") or "API Bordo",
                "tags": ap.get("tags") or [],
                "pinned": apid in pinned_set,
                "nextStep": next_map.get(apid) or "",
                "context": context_map.get(apid) or "",
                "createdAt": iso_from_ts(ap.get("created_at")),
                "updatedAt": iso_from_ts(ap.get("updated_at")),
                "lastActivityAt": iso_from_ts(ap.get("updated_at")),
                "activity14d": [0] * 14,
            }
        )

    originals={ap["id"]:ap for ap in api_rows}
    for p in projects:
        p["private"]=bool(previous["privateProjects"].get(p["name"]))
        # Antes da separação, o controle de privacidade de Bordo cobria também o Next.
        if p["root"] in (str(HOME/"Apps/Bordo/bordo-next"),str(HOME/"Apps/Bordo/Prototipo3/Teste")) and previous["privateProjects"].get("Bordo"):
            p["private"]=True
        if p.get("apiId"):
            row=originals[p["apiId"]]
            # A cópia automática antiga pode conter edições manuais. Preserve-a
            # separadamente, sem deixar que substitua a descrição atual.
            if raw_archive.get("online") or raw_archive.get("cached") or (not p["context"] and row.get("description")):
                if p["context"] and p["context"] != (row.get("description") or ""):
                    p["legacyContext"]=p["context"]
                p["context"]=row.get("description") or ""
            if isinstance(row.get("nextStep"),str):
                p["nextStep"]=row["nextStep"]
            p["apiFields"]={k:originals[p["apiId"]].get(k) for k in ("name","description","subtitle","category","tags","status","updated_at")}
    from project_identity import unify,portfolio
    redirects=unify(projects,root_to_id,root_to_name,api_proj_id_map,saved,HOME)
    from project_identity import reconcile
    from knowledge import STATE
    redirects.update(reconcile(projects, root_to_name, api_proj_id_map, saved,
                               read_json(STATE/'identity-audit.json', {}),
                               {row['id']:row.get('localRoot') for row in api_rows}))
    # Pinned first, then most recent activity
    projects.sort(key=lambda x: x.get("lastActivityAt", ""), reverse=True)
    projects.sort(key=lambda x: not x.get("pinned", False))
    sidebar=saved.get("sidebarConfig")
    if sidebar and not saved.get("pinsMigrated") and not sidebar.get("itemOrder",{}).get("pinned"):
        sidebar["itemOrder"]["pinned"]=[p["id"] for n in previous.get("pins",[]) for p in projects if p["name"]==n and p["pinned"]]
    alias_ids={slug_id(root):pid for root,pid in root_to_id.items()}
    alias_ids.update({"api-"+key:pid for key,pid in api_proj_id_map.items()})
    for item in local_notes + local_decisions:
        if item.get("projectId") in alias_ids:item["projectId"]=alias_ids[item["projectId"]]

    # Tarefas da API + Notas/Soltas locais
    tasks: list[dict[str, Any]] = list(local_notes)
    for t in raw_archive.get("tasks", []):
        tasks.append(
            {
                "id": f"api-task-{t.get('id', '')}",
                "projectId": api_proj_id_map.get(str(t.get("project_id") or "")),
                "title": t.get("title", ""),
                "status": t.get("status", "open"),
                "dueDate": t.get("due_date") or undefined_none(),
                **{k:t[k] for k in ("owner","criteria","sessionUid","decisionId") if isinstance(t.get(k),str)},
                "apiFields": {k: t[k] for k in ("owner", "description") if k in t},
                "tags": [],
                "createdAt": iso_from_ts(t.get("created_at")),
                "updatedAt": iso_from_ts(t.get("updated_at")),
                "source": "API Bordo",
            }
        )

    # Sessões reais
    sessions: list[dict[str, Any]] = []
    source_projects={p["root"]:p for p in projects if p["root"].startswith("api://bordo/")}
    for s in raw_sessions:
        if s.get('sourceBinding') and s['root'] not in root_to_id and s['root'] not in source_projects:continue
        root = roots.get(s["root"],s["root"]) if s["tool"].lower()+":"+str(s.get("id","")) in saved.get("sessionAssignments",{}) else session_root(s)
        if root in source_projects:
            root_to_id[root]=source_projects[root]['id']
            root_to_name[root]=source_projects[root]['name']
        tool = s.get("tool", "Codex")
        sid = str(s.get("id", ""))
        uid = f"{tool.lower()}:{sid}"
        sessions.append(
            {
                "uid": uid,
                "id": sid,
                "tool": tool,
                "projectId": root_to_id.get(root, slug_id(root)),
                "projectName": root_to_name.get(root, Path(root).name),
                "title": s.get("title") or f"{tool} · {sid[:8]}",
                "subject": s.get("native") or tool,
                "originKind": "desktop" if (s.get("desktop") or s.get("agDesktop") or s.get("native")=="Desktop") else "cli",
                "updatedAt": iso_from_ts(s.get("t")) if (s.get("t") or 0)>0 else "",
                "messageCount": s.get("messageCount",0),
                **{k:s.get(k) for k in ("sourceBinding","parentUid","nativeSource","routine","refs","archived","child","external","desktopOnly","native","cli","model","agDesktop")},
                "hasAnswer":bool(s.get("answer")), "cli":bool(s.get("cli")) if tool=="Antigravity" else not bool(s.get("desktopOnly")),
                "preview": s.get("answer") or s.get("title") or "",
                "cwd": s.get("cwd") or root,
                "desktopId": s.get("desktop"),
            }
        )

    from curation import curate,visible
    public={p['id']:p for p in projects if p.get('private') is False}
    pi_links=read_json(STATE/'pi-links.json',{})
    for s in sessions:
        assigned=saved.get("sessionAssignments",{}).get(s["uid"])
        if s['tool']=='Pi' and not assigned and s['projectId'] in public and isinstance(pi_links,dict):
            link=pi_links.get(s['uid']) or (pi_links.get(s.get('parentUid')) if s.get('child') and s.get('external') else None)
            if isinstance(link,dict) and link.get('projectId') in public and public[link['projectId']]['status']!='archived':
                assigned=link['projectId']
                s['piReviewed']=True
                if not s.get('child') and isinstance(link.get('title'),str):
                    s['title']=link['title'][:140]
        destination=public.get(alias_ids.get(assigned,assigned))
        if destination and destination.get("status")!="archived" and s["projectId"] in public and destination["id"]!=s["projectId"]:
            s.update(originProjectId=s["projectId"],originName=s["projectName"],projectId=destination["id"],projectName=destination["name"])
    curate(projects,sessions,saved)
    by_project={p["id"]:p for p in projects}
    for p in projects:
        if p["source"]=="mac":
            p["activity14d"]=[0]*14
            p["lastActivityAt"]=iso_from_ts(originals[p["apiId"]]["updated_at"]) if p.get("apiId") in originals else iso_from_ts(1)
    for s in sessions:
        p=by_project.get(s["projectId"])
        if not p or not visible(s) or not s["updatedAt"]:continue
        p["lastActivityAt"]=max(p["lastActivityAt"],s["updatedAt"])
        age=int((now-dt.datetime.fromisoformat(s["updatedAt"].replace("Z","+00:00")).timestamp())//86400)
        if 0<=age<14:p["activity14d"][13-age]=min(5,p["activity14d"][13-age]+1)
    for p in projects:
        if p['source']=='mac' and not p.get('apiId') and p['status']!='archived':
            last=dt.datetime.fromisoformat(p['lastActivityAt'].replace('Z','+00:00')).timestamp()
            p['status']='active' if now-last<21*86400 else 'paused'
    projects.sort(key=lambda p:p["lastActivityAt"],reverse=True)
    # Entregas reais
    deliverables: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_library):
        path_str = item.get("path", "")
        ext = Path(path_str).suffix.lower().lstrip(".")
        kind = (
            "image" if ext in ("png", "jpg", "jpeg", "webp", "gif", "svg") else
            "pdf" if ext == "pdf" else
            "html" if ext in ("html", "htm") else
            "audio" if ext in ("mp3", "wav", "m4a", "flac") else
            "doc" if ext in ("md", "txt", "docx") else "code"
        )
        root = item.get("root", "")
        did = f"del-{hashlib.sha1(path_str.encode()).hexdigest()[:10]}" if path_str else f"del-{idx}"
        file_id=did
        did=did+"-"+hashlib.sha1(str((item.get('stamp'),item.get('t'),item.get('size'))).encode()).hexdigest()[:10]
        deliverables.append(
            {
                "id": did,
                "projectId": root_to_id.get(root, slug_id(root)),
                "projectName": root_to_name.get(root, Path(root).name),
                "title": item.get("name") or Path(path_str).name,
                "path": path_str,
                "kind": "video" if ext in ("mp4","mov","webm","m4v") else kind,
                "purpose": item.get("group") or item.get("kind") or kind,
                "version": item.get("version") or "atual",
                "approved": did in approved_delivs,
                "favorite": did in fav_delivs or file_id in fav_delivs,
                "collection": item.get("collection") or root_to_name.get(root, ""),
                "updatedAt": iso_from_ts(item.get("t")),
                "sizeBytes": item.get("size"), "mtime":item.get("t"), "family":item.get("family"),
                "fileStamp":item.get("stamp"),"changeStamp":item.get("changeStamp"),
                "previewText": path_str,
            }
        )

    from delivery_actions import evidence
    evidence(dict(deliverables=deliverables,sessions=sessions),DELIVERY_PATH)

    # Ambiente real (processos deduplicados por PID + worktrees)
    procs_by_pid: dict[int, dict[str, Any]] = {}
    for port in raw_ports:
        try:
            pid = int(port.get("pid", 0))
        except ValueError:
            continue
        pnum = int(port["port"]) if str(port.get("port", "")).isdigit() else None
        if pid in procs_by_pid:
            if pnum and pnum not in procs_by_pid[pid]["ports"]:
                procs_by_pid[pid]["ports"].append(pnum)
            continue
        root = port.get("root", "")
        cpu = float(port.get("cpu", 0.0) or 0.0)
        procs_by_pid[pid] = {
            "pid": pid,
            "name": port.get("process", "processo"),
            "command": port.get("command") or port.get("process", ""),
            "projectId": root_to_id.get(root) if root else None,
            "projectName": root_to_name.get(root) if root else None,
            "cwd": port.get("cwd") or "",
            "cpuPercent": cpu,
            "rssMiB": float(port.get("mem_mb", 0.0) or 0.0),
            "ports": [pnum] if pnum else [],
            "state": "active" if cpu >= 0.5 else "idle",
            "attribution": "exact" if root else "inferred",
            "observedAt": iso_from_ts(port.get("observed_at")),
        }
    processes = sorted(procs_by_pid.values(), key=lambda x: x["rssMiB"], reverse=True)

    worktrees: list[dict[str, Any]] = []
    for tr in raw_trees:
        root = tr.get("root", "")
        worktrees.append(
            {
                "path": tr.get("path", ""),
                "projectId": root_to_id.get(root, slug_id(root)),
                "projectName": root_to_name.get(root, Path(root).name),
                "branch": tr.get("branch", "HEAD"),
                "dirty": tr.get("dirty"), "main":bool(tr.get("main")), "locked":bool(tr.get("locked")), "exists":tr.get("exists",True),
                "orphan": bool(tr.get("prunable") or not tr.get("exists", True)),
            }
        )

    environment = {
        "sampledAt": iso_from_ts(acervo.get("at")),
        "diskFreeGiB": float(raw_disk.get("free_gb", 0.0) or 0.0),
        "diskTotalGiB": float(raw_disk.get("total_gb", 0.0) or 0.0),
        "totalCpuPercent": round(sum(p["cpuPercent"] for p in processes), 1),
        "totalRssMiB": round(sum(p["rssMiB"] for p in processes), 1),
        "processes": processes,
        "worktrees": worktrees,
    }

    # Skills reais (~670)
    skills: list[dict[str, Any]] = []
    for sk in raw_skills:
        origin = "Shared" if sk.get("origin") == "Compartilhada" else sk.get("origin", "Shared")
        skid = sk.get("id", "")
        skills.append(
            {
                "id": skid, "projectRoot":sk.get("projectRoot"), "projectId":root_to_id.get(sk.get("projectRoot")),
                "name": sk.get("name", ""),
                "origin": origin,
                "scope": "global" if sk.get("scope") in ("local", "shared", "builtin") else "project",
                "path": sk.get("path", ""),
                "description": sk.get("description", ""),
                "compatibleWith": sk.get("harnesses") or ["Hermes", "Codex", "Claude", "Antigravity"],
                "aoExclusive": bool(sk.get("aoExclusive")),
                "favorite": skid in fav_skills,
            }
        )

    # Memória Temporal real (decisões salvas + commits Git + eventos da API)
    memory_facts: list[dict[str, Any]] = list(local_decisions)
    for pid,rule in saved.get('projectRules',{}).items():
        if pid in redirects:continue
        memory_facts.append(dict(id='rule-'+pid,entityId=pid,projectId=pid,kind='fact',title='Preferência do projeto',detail=rule['text'],source='Assistente · preferência local',provenance='local-sqlite',validFrom=rule['updatedAt'],recordedAt=rule['updatedAt']))
    for g in (raw_mem.get("git") or []):
        root = g.get("root", "")
        memory_facts.append(
            {
                "id": f"git-{g.get('id', '')[:12]}",
                "entityId": f"git-{g.get('id', '')[:12]}",
                "projectId": root_to_id.get(root, slug_id(root)),
                "kind": "commit",
                "title": g.get("title", ""),
                "detail": f"Commit {g.get('id', '')[:9]} em {root_to_name.get(root, Path(root).name)}",
                "source": "Git",
                "provenance": "local-sqlite",
                "validFrom": iso_from_ts(g.get("t")),
                "recordedAt": iso_from_ts(raw_mem.get("at")),
            }
        )
    for ev in (raw_archive.get("events") or []):
        ev_id = ev.get("id") or hashlib.sha1(json.dumps(ev,sort_keys=True).encode()).hexdigest()[:18]
        memory_facts.append(
            {
                "id": f"ev-{ev_id}",
                "entityId": f"ev-{ev_id}",
                "projectId": api_proj_id_map.get(str(ev.get("project_id") or ""), "global"),
                "kind": "event",
                "title": (ev.get("text") or "")[:140],
                "detail": ev.get("text") or "",
                "source": ev.get("type") or "API Bordo",
                "provenance": "api-bordo",
                "validFrom": iso_from_ts(ev.get("created_at")),
                "recordedAt": iso_from_ts(ev.get("created_at")),
            }
        )

    seen_ids=Counter()
    for f in memory_facts:
        base=f["id"]
        seen_ids[base]+=1
        if seen_ids[base]>1: f["id"]=base+"-"+str(seen_ids[base])
    memory_edges: list[dict[str, Any]] = []
    for edge in (raw_archive.get("graph") or {}).get("edges", []):
        memory_edges.append(
            {
                "id": str(edge.get("id", "")),
                "source": api_proj_id_map.get(str(edge.get("source", "")), str(edge.get("source", ""))),
                "target": api_proj_id_map.get(str(edge.get("target", "")), str(edge.get("target", ""))),
                "type": "relates_to",
                "origin": "declared" if edge.get("origin") == "declared" else "derived",
                "label": edge.get("type", "relacionado"),
                "evidence": edge.get("evidence") or [],
                "createdAt": iso_from_ts(edge.get("created_at")),
            }
        )

    # Atenção real (worktrees órfãs + tarefas vencidas + alertas de disco)
    attention: list[dict[str, Any]] = []
    if environment["diskFreeGiB"] and environment["diskFreeGiB"] < 20:
        aid = "att-disk-low"
        attention.append(
            {
                "id": aid,
                "kind": "risk",
                "projectId": projects[0]["id"] if projects else "global",
                "projectName": "Mac",
                "title": f"Espaço em disco abaixo de 20 GiB ({environment['diskFreeGiB']} GiB livres)",
                "reason": "Builds e caches de dependências podem falhar abaixo de 10 GiB.",
                "evidence": f"/System/Volumes/Data · {environment['diskFreeGiB']} GiB / {environment['diskTotalGiB']} GiB",
                "consequence": "Pouco espaço pode interromper uma compilação. Confira o uso em Ambiente.",
                "destination": "Ambiente",
                "createdAt": environment["sampledAt"],
                "resolved": aid in resolved_att,
                "resolution": resolved_att.get(aid),
            }
        )
    for w in worktrees:
        if w["orphan"]:
            aid = f"att-wt-{hashlib.sha1(w['path'].encode()).hexdigest()[:8]}"
            attention.append(
                {
                    "id": aid,
                    "kind": "risk",
                    "projectId": w["projectId"],
                    "projectName": w["projectName"],
                    "title": f"Worktree órfã em {w['projectName']} ({w['branch']})",
                    "reason": "Árvore Git secundária ausente ou marcada como removível.",
                    "evidence": w["path"],
                    "consequence": "A referência pode estar desatualizada. Confira a árvore antes de qualquer remoção.",
                    "destination": "Ambiente → Worktrees",
                    "createdAt": environment["sampledAt"],
                    "resolved": aid in resolved_att,
                    "resolution": resolved_att.get(aid),
                }
            )

    from triage import capture_events, triage
    triage(attention, deliverables, projects, saved)
    memory_facts.extend(capture_events(local_notes))

    # Diário real (agrupado por dia a partir de Diário de Projetos + commits + sessões)
    diary_by_day: dict[str, dict[str, Any]] = {}
    for d in raw_daily:
        day = d.get("day", "")
        if not day:
            continue
        diary_by_day[day] = {
            "date": day,
            "summary": f"Registros consolidados de {day}.",
            "commits": [],
            "decisions": [],
            "sessionCountByProject": [],
            "diaryFile": d.get("path"),
        }
    for g in (raw_mem.get("git") or []):
        day = iso_from_ts(g.get("t"))[:10]
        entry = diary_by_day.setdefault(
            day,
            {
                "date": day,
                "summary": f"Movimentações registradas em {day}.",
                "commits": [],
                "decisions": [],
                "sessionCountByProject": [],
            },
        )
        root = g.get("root", "")
        entry["commits"].append(
            {
                "projectId": root_to_id.get(root, slug_id(root)),
                "projectName": root_to_name.get(root, Path(root).name),
                "hash": g.get("id", "")[:8],
                "message": g.get("title", ""),
            }
        )
    names = {p["id"]:p["name"] for p in projects}
    def entry_for(iso):
        day = dt.datetime.fromisoformat(iso.replace("Z","+00:00")).astimezone().date().isoformat()
        return diary_by_day.setdefault(day,dict(date=day,summary="",commits=[],decisions=[],sessionCountByProject=[]))
    for s in sessions:
        if not visible(s) or not s["updatedAt"]: continue
        items = entry_for(s["updatedAt"])["sessionCountByProject"]
        count = next((x for x in items if x["projectId"]==s["projectId"]),None)
        if count: count["count"]+=1
        else: items.append(dict(projectId=s["projectId"],projectName=s["projectName"],count=1))
    for f in local_decisions:
        entry_for(f["validFrom"])["decisions"].append(dict(id=f["id"],projectId=f["projectId"],projectName=names.get(f["projectId"],"Geral"),title=f["title"]))
    diary = sorted(diary_by_day.values(), key=lambda x: x["date"], reverse=True)

    all_counts=Counter(names.values())
    old_rooms=migrate_rooms(read_json(DATA_DIR/"conversas.json",[]),root_to_id,{n:i for i,n in names.items() if all_counts[n]==1},iso_from_ts)
    rooms=read_json(ROOMS_PATH,[])
    room_ids={r['id'] for r in rooms}
    if not saved.get("legacyRoomsImported"):
        rooms.extend(r for r in old_rooms if r["id"] not in room_ids)
    for room in rooms:
        for m in room.get("messages",[]):
            for ref in m.get("references") or []:
                if isinstance(ref,dict):
                    for k in ('projectId','id'):
                        if isinstance(ref.get(k),str) and ref[k] in redirects:ref[k]=redirects[ref[k]]
            if isinstance(m.get("scopeIds"),list):m["scopeIds"]=list(dict.fromkeys(alias_ids.get(x,x) for x in m["scopeIds"]))
        room['projectIds']=list(dict.fromkeys(alias_ids.get(pid,pid) for pid in room.get('projectIds',[])))
    legacy_drafts=read_json(DATA_DIR/"rascunhos.json",{})
    legacy_assist=legacy_drafts.get("assistant",{}).get("__ALL__",{})
    drafts=read_json(DRAFTS_PATH,{})
    if "assistant" not in drafts and legacy_assist.get("text"):drafts["assistant"]=legacy_assist["text"]
    for old in legacy_drafts.get("pending",[]):
        if isinstance(old,dict) and old.get("room") and old.get("text"):drafts.setdefault(old["room"],old["text"])
    # Keep recovered evidence out of the native input to graph refreshes.
    # Recheck accepted revisions and access for every display, including after revocation.
    if display:
        from session_sources import append_verified
        append_verified(projects,sessions,environment,saved)
    portfolio(projects,sessions,tasks,memory_facts)
    return {
        "projectRedirects":redirects,
        "generatedAt": iso_from_ts(acervo.get("at")),
        "projects": projects,
        "tasks": tasks,
        "sessions": sessions,
        "deliverables": deliverables,
        "environment": environment,
        "skills": skills,
        "memoryFacts": memory_facts,
        "memoryEdges": memory_edges,
        "attention": attention,
        "hermesRecs": [],
        "diary": diary,
        "projectRules":saved.get('projectRules',{}),"defaultAgent":saved.get('defaultAgent','Hermes'),"previousSidebar":saved.get('previousSidebar'),
        "rooms":rooms,"assistantRoom":saved.get("assistantRoom"),
        "models":saved.get("models",previous.get("models",{})), "efforts":saved.get("efforts",previous.get("efforts",{})),
        "privateProjects":previous.get("privateProjects",{}), "sessionAssignments":saved.get("sessionAssignments",{}),
        "constellations":raw_archive.get("graph",{}).get("constellations",[]),
        "positions":{api_proj_id_map[x["id"]]:dict(x=x["x"],y=x["y"]) for x in raw_archive.get("graph",{}).get("nodes",[]) if x["id"] in api_proj_id_map},
        "atlasThemes":saved.get("atlasThemes",{}), "atlasTerritories":saved.get("atlasTerritories",{}),
        "drafts":drafts,
        "sidebarConfig": sidebar,
        "density":saved.get("density","comfortable"),
        "apiOnline": bool(raw_archive.get("online")),
    }


def undefined_none() -> None:
    return None


def main() -> None:
    raw = sys.stdin.read().strip()
    req = json.loads(raw) if raw else {"op": "loadDataset"}
    op = req.get("op", "loadDataset")

    # Serialize read/merge/write across the central window, popover and action receipts.
    if op in ("saveState","saveRooms","saveDrafts"):
        import fcntl
        DATA_DIR.mkdir(mode=0o700,parents=True,exist_ok=True)
        lock=(DATA_DIR/".bordo-state.lock").open('a')
        fcntl.flock(lock.fileno(),fcntl.LOCK_EX)
    if op == "bordoApi" and req.get("action")=="clientInventory":
        from client_inventory import inventory
        result=inventory((req.get("input") or {}).get("agent"))
        print(json.dumps(dict(ok=result is not None,result=result)))
    elif op == "bordoApi" and req.get('action') in ('approve','favorite','groupDeliveries','compareDeliveries','inspectDelivery'):
        from delivery_actions import execute
        try:
            result=execute(load_dataset(),req['action'],req['input'],DELIVERY_PATH)
            print(json.dumps(dict(ok=True,result=result),ensure_ascii=False))
        except (OSError,KeyError,TypeError,ValueError) as error:
            message=str(error) if type(error) is ValueError else 'Não foi possível conferir as entregas. Atualize a biblioteca.'
            print(json.dumps(dict(ok=False,error=message),ensure_ascii=False))
    elif op == "bordoApi" and req.get('action') in ('skillPatterns','createLocalSkill'):
        from local_skills import patterns,create
        try:
            args=req['input']
            data=load_dataset()
            result=patterns(data,args['projectId']) if req['action']=='skillPatterns' else create(data,args)
            print(json.dumps(dict(ok=True,result=result),ensure_ascii=False))
        except (OSError,KeyError,ValueError,TypeError) as error:
            message=str(error) if type(error) is ValueError else 'Operação interrompida. Confira a pasta e o catálogo de skills.'
            print(json.dumps(dict(ok=False,error=message),ensure_ascii=False))
    elif op == "bordoApi":
        import subprocess
        try:
            response=subprocess.run([str(HOME/'.local/bin/node'),str(Path(__file__).with_name('live.mjs')),'--request'], input=raw, capture_output=True,text=True,timeout=18,check=True)
            print(json.dumps(json.loads(response.stdout)))
        except Exception:
            print(json.dumps(dict(ok=False,error="API do Bordo não confirmou a operação. Confira o índice antes de repetir.")))
    elif op == "loadDataset":
        print(json.dumps({"ok": True, "data": load_dataset(display=True)}, ensure_ascii=False))
    elif op == "saveState":
        saved = read_json(STATE_PATH, {})
        patch = req.get("patch") or {}
        if "expected" in req:
            expected=req["expected"]
            allowed={"density","models","efforts","sidebarConfig","previousSidebar","defaultAgent","projectRules"}
            if not isinstance(expected,dict) or not isinstance(patch,dict) or set(expected)!=set(patch) or set(patch)-allowed:
                print(json.dumps({"ok":False,"error":"Preferências inválidas."}))
                return
            current=load_dataset()
            if any(current.get(k)!=v for k,v in expected.items()):
                print(json.dumps({"ok":False,"conflict":True}))
                return
        if "pinned" in patch: patch["pinsMigrated"]=True
        for key in ("next","context","sessionFavorites"):
            if key in patch:
                patch[key]={**saved.get(key,{}),**patch[key]}
        # Escolhas do Atlas, uma por território ou projeto; null devolve ao automático.
        for key in ("atlasThemes","atlasTerritories"):
            if key in patch:
                merged={**saved.get(key,{}),**patch[key]}
                patch[key]={k:v for k,v in merged.items() if v is not None}
        if "memoryChoices" in patch:
            patch["memoryChoices"]={**saved.get("memoryChoices",{}),**patch["memoryChoices"]}
        saved.update(patch)
        write_json_secure(STATE_PATH, saved)
        if "memoryChoices" in patch or "sessionAssignments" in patch:
            marker=HOME/"Library/Application Support/BordoNext/intelligence/curation-dirty"
            if marker.parent.exists():marker.touch()
        print(json.dumps({"ok": True}))
    elif op == "saveRooms":
        write_json_secure(ROOMS_PATH, req.get("rooms") or [])
        state=read_json(STATE_PATH,{})
        state["legacyRoomsImported"]=True
        write_json_secure(STATE_PATH,state)
        print(json.dumps({"ok": True}))
    elif op == "saveDrafts":
        write_json_secure(DRAFTS_PATH, req.get("drafts") or {})
        print(json.dumps({"ok": True}))
    else:
        print(json.dumps({"ok": False, "error": f"Operação desconhecida: {op}"}))


if __name__ == "__main__":
    os.umask(0o077)
    main()
