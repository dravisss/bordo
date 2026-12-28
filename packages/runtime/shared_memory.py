"""Project-scoped memory contract shared by the Mac, CLI, stdio and HTTP."""
import fcntl, json, re, sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from knowledge import STATE, dataset, digest, norm, rows_for, scrub, tokens, transcript
from knowledge_journal import Journal
from identity_sources import SENSITIVE

OPS = set(
    """resolve_project get_briefing semantic_search get_thread get_thread_summary
get_connections find_similar_work find_previous_attempts get_handoff get_impact
record_decision record_outcome confirm_connection memory_health""".split()
)
SECRET = re.compile(
    r"(?i)\[protegido\]|\b(?:authorization|bearer|password|passwd|api[_ -]?key|secret|senha|token)\s*[:= ]|-----BEGIN|\b(?:ghp_|sk-|xox[baprs]-)|[\w.+-]+@[\w.-]+\.\w+|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b"
)


def clean(text):
    text = str(text or "")
    if SECRET.search(text) or SENSITIVE.search(text):
        return ""
    return scrub(text)[:650]


def scope(data, ids, all_ok=False):
    if (
        not isinstance(ids, list)
        or not all(isinstance(i, str) for i in ids)
        or len(ids) != len(set(ids))
        or len(ids) > (200 if all_ok else 50)
    ):
        raise PermissionError()
    from collections import Counter

    counts = Counter(p["id"] for p in data["projects"])
    active = {
        p["id"]: p
        for p in data["projects"]
        if p.get("private") is False
        and p.get("status") == "active"
        and counts[p["id"]] == 1
        and not SENSITIVE.search(p["name"])
    }
    if all_ok:
        return {k: p for k, p in active.items() if not ids or k in ids}
    if not ids or not set(ids) <= active.keys():
        raise PermissionError()
    return {k: active[k] for k in ids}


def record(pid, kind, title, text, at, source="Bordo", **extra):
    return dict(
        projectId=pid,
        kind=kind,
        title=clean(title)[:155],
        excerpt=clean(text),
        at=at or "",
        source=source,
        revision=digest(pid, kind, at, text),
        **extra,
    )


def resolve(data, projects, req):
    from live_memory import read

    audit = read(STATE / "identity-audit.json")
    path = req.get("path")
    q = norm(req.get("query", "")).strip()
    if path and not Path(path).is_absolute():
        raise ValueError("Use caminho absoluto.")
    here = Path(path).resolve() if path else None
    if here and any(
        here.is_relative_to(Path(r).resolve())
        for p in data["projects"]
        if p.get("private")
        for r in [p.get("root"), *p.get("roots", [])]
        if r and r.startswith("/")
    ):
        raise PermissionError()
    ranks = {}
    roots = {}
    for pid, p in projects.items():
        a = audit.get(pid, {})
        if a.get("name") != p["name"]:
            a = {}
        roots[pid] = [
            Path(r).resolve()
            for r in [
                p.get("root"),
                *p.get("roots", []),
                *a.get("roots", []),
                *(
                    t["path"]
                    for t in data.get("environment", {}).get("worktrees", [])
                    if t.get("projectId") == pid and t.get("exists")
                ),
            ]
            if r and r.startswith("/")
        ]
        if here:
            ranks[pid] = max(
                [len(r.parts) for r in roots[pid] if here.is_relative_to(r)] + [0]
            )
        elif q:
            ranks[pid] = 3 if q == norm(pid) else 2 if q == norm(p["name"]) else int(
                q in {norm(x) for x in [pid, p["name"], *p.get("legacyIds",[]), *a.get("aliases", []), *p.get("aliases", [])]}
            )
    if here and not any(ranks.values()):
        # Read only Git's local worktree pointer. Never run commands in caller-provided paths.
        for parent in (here, *here.parents):
            f = parent / ".git"
            if (
                not parent.is_relative_to(Path.home())
                or f.is_symlink()
                or not f.is_file()
                or f.stat().st_size > 4096
            ):
                continue
            pointer = f.read_text().strip()
            if not pointer.startswith("gitdir: "):
                break
            meta = (parent / pointer[8:]).resolve()
            if meta.parent.name == "worktrees" and meta.parent.parent.name == ".git":
                for pid, rs in roots.items():
                    if meta.parents[2] in rs:
                        ranks[pid] = 1
            break
    best = max(ranks.values(), default=0)
    return [
        record(
            pid,
            "project",
            projects[pid]["name"],
            projects[pid]["name"],
            projects[pid].get("updatedAt"),
        )
        for pid, v in ranks.items()
        if v == best and best
    ]


def write_event(req, pid, journal, valid_sessions):
    op = req["operation"]
    key = req.get("key", "")
    agent = req.get("agent", "")
    text = req.get("text", "")
    if (
        not re.fullmatch(r"[\w.:-]{1,128}", key)
        or not re.fullmatch(r"[\w.:-]{1,64}", agent)
        or not isinstance(text, str)
        or not text.strip()
        or len(text) > 650
        or not clean(text)
    ):
        raise ValueError("Registro inválido.")
    uid = req.get("session_id", "")
    if uid and (pid, uid) not in valid_sessions:
        raise PermissionError()
    eid = digest("handoff-v1", pid, key)
    kind = "decision" if op == "record_decision" else "outcome"
    payload = dict(shared=True, topic=clean(req.get("topic", ""))[:100])
    if kind == "decision":
        payload["choice"] = clean(text)
    row = journal.db.execute("SELECT body FROM events WHERE id=?", (eid,)).fetchone()
    when = (
        json.loads(row[0])["recorded_at"]
        if row
        else datetime.now(timezone.utc).isoformat()
    )
    event = dict(
        id=eid,
        project_id=pid,
        kind=kind,
        text=clean(text),
        source=agent,
        profile="shared",
        session_id=uid,
        valid_from=when,
        recorded_at=when,
        data=payload,
    )
    journal.append(event)
    if eid not in journal.project([pid]):
        raise PermissionError()
    return event


def event_record(e):
    r = record(
        e["project_id"],
        e["kind"],
        "Decisão" if e["kind"] == "decision" else "Resultado",
        e["text"],
        e["valid_from"],
        e["source"],
    )
    r["revision"] = e["id"]
    return r


def session_record(row, kind, text, title, extra):
    r = record(
        row["projectId"],
        kind,
        title,
        text,
        row["at"],
        row["source"],
        sessionId=row["sessionId"],
        recovered=row["sessionId"] in extra,
    )
    r["revision"] = row["revision"]
    return r


def rank(records, q, semantic):
    if not q:
        return records
    words = tokens(q)
    scores = {}
    if semantic and (STATE / "semantic-e5.sqlite").is_file():
        import numpy as np
        from knowledge_vec import encode

        with closing(
            sqlite3.connect(
                (STATE / "semantic-e5.sqlite").as_uri() + "?mode=ro", uri=True
            )
        ) as db:
            vec = next(encode(["query: " + q]))
            for r in records:
                hit = db.execute(
                    "select v from embeddings where id=?",
                    (digest(r.get("_quote", "")),),
                ).fetchone()
                if hit:
                    scores[id(r)] = float(vec @ np.frombuffer(hit[0], dtype="float32"))

    def score(r):
        common = len(
            words & tokens(r["title"] + " " + r["excerpt"] + " " + r.get("_search", ""))
        )
        return common / max(1, len(words)) + max(0, scores.get(id(r), 0) - 0.815) * 3

    return sorted([r for r in records if score(r) > 0], key=score, reverse=True)


def link_id(link):
    return digest("affinity", link["left"], link["right"], link["label"])


def reviews():
    path = STATE / "link-reviews.sqlite"
    if not path.is_file():
        return {}
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        return dict(db.execute("select evidence,verdict from reviews order by rowid"))


def review(req, links, ids):
    evidence = req.get("evidence_id")
    decision = req.get("decision")
    key = req.get("key", "")
    agent = req.get("agent", "")
    if (
        not re.fullmatch(r"[\w.:-]{1,128}", key)
        or not re.fullmatch(r"[\w.:-]{1,64}", agent)
        or decision not in ("confirm", "reject")
    ):
        raise ValueError("Revisão inválida.")
    link = next((l for l in links if link_id(l) == evidence), None)
    if not link or {link["left"]["project"], link["right"]["project"]} != set(ids):
        raise PermissionError()
    with closing(sqlite3.connect(STATE / "link-reviews.sqlite")) as db, db:
        db.execute(
            "create table if not exists reviews(id text primary key,evidence text,verdict text,agent text,at text)"
        )
        rid = digest(sorted(ids), key)
        prior = db.execute(
            "select evidence,verdict,agent from reviews where id=?", (rid,)
        ).fetchone()
        if prior and prior != (evidence, decision, agent):
            raise ValueError("Chave reutilizada.")
        db.execute(
            "insert or ignore into reviews values(?,?,?,?,?)",
            (rid, evidence, decision, agent, datetime.now(timezone.utc).isoformat()),
        )
    return link


def connections(links, projects, rows, extra, req):
    results = []
    for link in links:
        if req.get("include_inferred") is False and link.get("verdict") != "confirm":
            continue
        a, b = link["left"], link["right"]
        if a["project"] not in projects or b["project"] not in projects:
            continue
        if (
            (not a["session"] and b["session"])
            or req.get("session_id") == b["session"]
            and b["session"]
        ):
            a, b = b, a
        if req.get("session_id") and a["session"] != req["session_id"]:
            continue
        r = record(
            a["project"],
            "connection",
            link["label"],
            link["question"],
            a["at"],
            "Atlas",
            targetProjectId=b["project"],
            targetTitle=projects[b["project"]]["name"],
            evidenceId=link_id(link),
            status=link.get("verdict", "suggested"),
        )
        if a["session"]:
            row = rows.get((a["project"], a["session"]))
            if not row:
                continue
            r.update(
                sessionId=a["session"],
                revision=row["revision"],
                source=row["source"],
                recovered=a["session"] in extra,
            )
        if b["session"]:
            r["targetSessionId"] = b["session"]
        if r["title"] and r["excerpt"]:
            results.append(r)
    return results


def answer(req):
    with (STATE / "writer.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return run(req)


def run(req):
    from live_memory import valid

    op = req["operation"]
    ids = req.get("projects", [])
    data = dataset()
    from project_identity import normalize
    req=normalize(req,data)
    ids=req.get("projects",[])
    projects = scope(data, ids, op in ("resolve_project", "memory_health"))
    limit = max(1, min(int(req.get("limit", 8)), 50))
    q = str(req.get("query", "")).strip()[:650]
    facts = {}
    results = []
    gaps = ["partial_history"]
    msg = ""
    if op == "resolve_project":
        results = resolve(data, projects, req)
        facts["ambiguous"] = len(results) > 1
        msg = (
            "Projeto identificado."
            if len(results) == 1
            else "Identificação ambígua."
            if results
            else "Sem correspondência segura."
        )
    else:
        live, sources = valid(data)
        extra = {s["uid"] for s in sources if s["projectId"] in projects}
        merged = dict(data, sessions=data["sessions"] + sources)
        rows = {
            (pid, r["sessionId"]): r for pid in projects for r in rows_for(merged, pid)
        }
        titles = {s["uid"]: s["title"] for s in merged["sessions"] if s.get("title")}
        if op == "memory_health":
            h = live.get("health", {})
            facts = dict(
                active=len(projects),
                covered=len({k[0] for k in rows}),
                **{k: h.get(k) for k in ("queue", "errors", "spent", "at", "captured", "reflections")},
            )
            msg = f"{facts['covered']} de {len(projects)} projetos com fontes neste escopo."
        elif op in ("record_decision", "record_outcome", "get_handoff", "get_briefing"):
            with closing(Journal(STATE, projects)) as j:
                if op.startswith("record_"):
                    if len(projects) != 1:
                        raise PermissionError()
                    event = write_event(req, ids[0], j, rows)
                    results = [event_record(event)]
                    msg = "Registro persistido e verificado no grafo local."
                else:
                    events = [
                        e
                        for e in j.events(projects)
                        if e["data"].get("shared")
                        and (
                            not req.get("key")
                            or digest("handoff-v1", e["project_id"], req["key"])
                            == e["id"]
                        )
                        and (
                            not e.get("session_id")
                            or (e["project_id"], e["session_id"]) in rows
                        )
                    ]
                    results = [event_record(e) for e in reversed(events)]
                    if not req.get("key"):
                        notes=[]
                        for uid,entry in live.get("cache",{}).items():
                            r=rows.get((entry["pid"],uid))
                            if not r or not entry.get("read") or r["revision"]!=entry["rev"]:continue
                            for b in entry["analysis"]:
                                if b.get("reflection"):
                                    note=session_record(r,"reflection",b["reflection"],"Hermes · hipótese a conferir",extra)
                                    note["at"]=b["at"]
                                    notes.append(note)
                        results=sorted(results+notes,key=lambda item:item.get("at") or "",reverse=True)
                    if op == "get_briefing":
                        head = []
                        for pid, p in projects.items():
                            for kind, title, key in [
                                ("next", "Próximo passo", "nextStep"),
                                ("context", "Direção e contexto", "context"),
                            ]:
                                if clean(p.get(key)):
                                    head.append(
                                        record(
                                            pid, kind, title, p[key], p.get("updatedAt")
                                        )
                                    )
                        results = head + results[:3]
                        for t in data.get("tasks", []):
                            if (
                                t.get("projectId") in projects
                                and t["status"] in ("open", "doing", "blocked")
                                and clean(t["title"])
                            ):
                                results.append(
                                    record(
                                        t["projectId"],
                                        "task",
                                        "Tarefa · " + t["status"],
                                        t["title"],
                                        t.get("updatedAt"),
                                    )
                                )
                        results = results[: max(1, limit - 2)]
                    if not req.get("key") and (op == "get_briefing" or not results):
                        for r in sorted(
                            rows.values(), key=lambda x: x["at"], reverse=True
                        ):
                            t = titles.get(r["sessionId"], "")
                            if clean(t):
                                results.append(
                                    session_record(r, "session", t, t, extra)
                                )
                    results = rank(results, q, False)
        elif op in ("get_thread", "get_thread_summary"):
            uid = req.get("session_id")
            found = [r for (p, u), r in rows.items() if uid == u]
            if len(found) != 1:
                raise PermissionError()
            row = found[0]
            msgs = [
                (role, clean(text))
                for role, text in transcript(row)
                if not text.startswith(("<", "{", "# AGENTS")) and clean(text)
            ]
            if op == "get_thread_summary":
                msgs = [x for x in msgs[:-3] if x[0] == "user"][-1:] + msgs[-3:]
                msg = (
                    "Último pedido disponível e trechos recentes em ordem cronológica."
                )
            results = [
                dict(
                    session_record(
                        row, "message", text, titles.get(uid, "Conversa"), extra
                    ),
                    role=role,
                )
                for role, text in msgs[-limit:]
            ]
            if row["source"] == "Antigravity":
                gaps.append("preview_only")
        else:
            from semantic_atlas import semantic_links

            coverage = {}
            recovered = []
            links = semantic_links(
                data, coverage, recovered, include_rejected=op == "confirm_connection"
            )
            if op in ("get_connections", "get_impact", "confirm_connection"):
                if op == "confirm_connection":
                    link = review(req, links, ids)
                    links = [dict(link, verdict=req["decision"])]
                results = connections(links, projects, rows, extra, req)
                if op == "get_impact":
                    declared = [
                        record(
                            e["source"],
                            "relation",
                            e.get("label") or e["type"],
                            e["type"],
                            e.get("createdAt"),
                            "Atlas",
                            targetProjectId=e["target"],
                            status=e["origin"],
                        )
                        for e in data["memoryEdges"]
                        if e["source"] in projects
                        and e["target"] in projects
                        and (
                            req.get("include_inferred") is not False
                            or e["origin"] == "declared"
                        )
                    ]
                    results = declared + results
                    msg = "Afinidade sugere investigação. Só uma dependência declarada comprova impacto."
                results = rank(results, q, False)
                if len(projects) > 1:
                    results.sort(key=lambda r: r["projectId"] == r["targetProjectId"])
            else:
                if not q:
                    raise ValueError("Informe a busca.")
                for pid in projects:
                    for story in coverage.get(pid, {}).get("stories", []):
                        uid = story["uid"]
                        r = rows.get((pid, uid))
                        if not r:
                            continue
                        for b in story["blocks"]:
                            if not clean(b.get("quote")):
                                continue
                            text = " ".join(
                                filter(
                                    None,
                                    [
                                        b.get("goal"),
                                        b.get("decision"),
                                        b.get("issue"),
                                        b["quote"],
                                    ],
                                )
                            )
                            if op == "find_previous_attempts" and not (
                                b.get("issue")
                                or re.search(
                                    r"falh|tentativ|erro|revert|descart|nao funcion|failed",
                                    norm(text),
                                )
                            ):
                                continue
                            item = session_record(
                                r,
                                "attempt"
                                if op == "find_previous_attempts"
                                else "passage",
                                b["quote"],
                                b.get("goal") or titles.get(uid, ""),
                                extra,
                            )
                            item["_search"] = " ".join(
                                clean(x)
                                for x in (
                                    titles.get(uid),
                                    b.get("decision"),
                                    b.get("issue"),
                                    b.get("concepts"),
                                    b.get("tags"),
                                )
                            )
                            item["_quote"] = b["quote"]
                            results.append(item)
                if op == "find_similar_work" and req.get("session_id"):
                    results = [
                        r for r in results if r["sessionId"] != req["session_id"]
                    ]
                results = rank(results, q, True)
                seen = set()
                unique = []
                for r in results:
                    r.pop("_quote", None)
                    r.pop("_search", None)
                    if r["sessionId"] not in seen:
                        unique.append(r)
                        seen.add(r["sessionId"])
                results = unique
                msg = "Afinidades locais por trecho e significado. Verifique a fonte antes de reutilizar."
    results = results[:limit]
    if results and op != "resolve_project":
        fresh = dataset()
        if set(scope(fresh, list(projects))) != set(projects):
            raise PermissionError()
        if any(r.get("sessionId") or r.get("targetSessionId") for r in results):
            _, new_extra = valid(fresh)
            fresh = dict(fresh, sessions=fresh["sessions"] + new_extra)
            current = {
                (pid, r["sessionId"]): r["revision"]
                for pid in projects
                for r in rows_for(fresh, pid)
            }
            for item in results:
                for pk, sk in [
                    ("projectId", "sessionId"),
                    ("targetProjectId", "targetSessionId"),
                ]:
                    if item.get(sk):
                        pair = (item[pk], item[sk])
                        if (
                            pair not in rows
                            or current.get(pair) != rows[pair]["revision"]
                        ):
                            raise PermissionError()
    if not results and op != "memory_health":
        msg = "Sem evidência suficiente neste escopo."
    return dict(
        schema="result.v1",
        answer=msg
        or (
            "1 registro neste escopo."
            if len(results) == 1
            else f"{len(results)} registros neste escopo."
        ),
        records=results,
        items=[],
        facts=facts,
        evidence=[r.get("evidenceId", r["revision"]) for r in results],
        coverage="partial",
        gaps=gaps,
        revision=digest(results, facts),
        as_of=datetime.now(timezone.utc).isoformat(),
        next_cursor=None,
    )
