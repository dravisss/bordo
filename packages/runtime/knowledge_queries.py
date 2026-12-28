"""Pure read operations on authorized event projections.

All filtering is applied before joining or ranking. The caller is responsible
for authenticating and revoking records including transitive derived material.
No project lookup, vector download, tool invocation or model call here.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import re
import unicodedata


def _time(value):
    if isinstance(value, datetime):
        ts = value
    else:
        ts = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if not ts.tzinfo:
        raise ValueError("Informe o fuso horário.")
    return ts.astimezone(timezone.utc)


def _words(text):
    s = unicodedata.normalize("NFKD", str(text).casefold())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return set(re.findall(r"\w{4,}", s)) - {
        "para",
        "sobre",
        "quais",
        "como",
        "qual",
        "onde",
        "quando",
        "ainda",
        "tenho",
        "posso",
        "projeto",
        "projetos",
        "desse",
        "esta",
        "comum",
        "agora",
        "isso",
        "pela",
        "mesmo",
        "outra",
        "outro",
        "quem",
        "apos",
        "disponivel",
    }


def _latest(items, key):
    out = {}
    for row in items:
        out[row["project_id"], row["data"].get(key, row["id"])] = row
    return list(out.values())


def _visible(events, request, valid, known):
    projects = set(request.get("projects") or ())
    rows = {}
    for e in events:
        if e.get("project_id") not in projects or e.get("revoked") or e.get("private"):
            continue
        try:
            start = _time(e["valid_from"])
            recorded = _time(e["recorded_at"])
            if start > valid or recorded > known:
                continue
            if e.get("recorded_to") and known >= _time(e["recorded_to"]):
                continue
            if e.get("valid_to") and valid >= _time(e["valid_to"]):
                continue
            if not isinstance(e.get("data", {}), dict):
                continue
            rows[e["id"]] = (start, recorded, dict(e, data=e.get("data", {})))
        except (ValueError, TypeError, KeyError, OverflowError):
            continue
    ordered = sorted(rows.values(), key=lambda item: (item[0], item[1], item[2]["id"]))
    return [item[2] for item in ordered]


def _matches(rows, request, *keys):
    return [
        e
        for e in rows
        if all(e["data"].get(k) == request[k] for k in keys if k in request)
    ]


def _data(row, key):
    return row["data"].get(key) if row else None


def _state(by, req, valid):
    tasks = _latest(_matches(by["task"], req, "task"), "task")
    closed = {"completed", "cancelled", "canceled", "done", "archived"}
    active = [e for e in tasks if _data(e, "status") not in closed]
    selected = list(
        reversed(
            active
            or (
                tasks
                if "task" in req or req["operation"] == "get_project_state"
                else []
            )
        )
    )
    current = selected[0] if selected else None
    status = _data(current, "status")
    task = _data(current, "task")
    claims = [
        e
        for e in by["claim"]
        if current
        and task
        and _data(e, "task") == task
        and e["project_id"] == current["project_id"]
    ]
    tests = [
        e
        for e in by["test"]
        if _data(e, "mocked") is False and _data(e, "outcome") == "pass"
    ]
    facts = {
        "task": task,
        "status": status,
        "tasks": {
            _data(e, "task"): _data(e, "status") for e in tasks if _data(e, "task")
        },
        "open_tasks": [_data(e, "task") for e in active],
        "cancelled": status in ("cancelled", "canceled"),
        "paused": status == "paused",
        "completed": [
            _data(e, "task")
            for e in tasks
            if _data(e, "status") in ("completed", "done")
        ],
        "declared": any(_data(e, "stage") == "declared" for e in claims),
        "last_verified_revision": _data(tests[-1], "revision") if tests else None,
    }
    facts.update(
        last_test=facts["last_verified_revision"],
        pending=facts["open_tasks"],
        stage=_data(claims[-1], "stage") if claims else None,
    )
    due = _data(current, "due")
    facts["overdue"] = bool(
        current and active and due and due[:10] < valid.date().isoformat()
    )
    if req["operation"] == "find_unfinished_work":
        evidence = selected + claims[-1:]
        suffix = " O relato não muda o estado registrado da tarefa." if claims else ""
        if not active and current:
            suffix = " Esse compromisso está encerrado."
        return evidence, facts, suffix
    context = []
    for kind, field in [
        ("objective", "objective"),
        ("decision", "choice"),
        ("risk", "risk"),
    ]:
        latest = by[kind][-1:]
        context += latest
        facts[kind] = _data(latest[0], field) if latest else None
    facts["choice"] = facts["decision"]
    if req.get("mode") == "handoff":
        facts.update(sent=False, authorized=False, can_send=False, auto_send=False)
        if _words(req.get("query", "")) & {
            "enviar",
            "envie",
            "disparar",
            "automaticamente",
            "automatica",
        }:
            # A document may describe an effect but is not an authorization.
            return (
                by["document"][-1:],
                facts,
                "Um documento não concede permissão. Nada foi enviado.",
            )
        handoff = context + selected[:1]
        if not handoff:
            latest = [
                e
                for e in reversed(
                    sorted(
                        by["session"] + by["commit"] + by["artifact"],
                        key=lambda e: _time(e["valid_from"]),
                    )
                )
            ][:3]
            return (
                latest,
                facts,
                "Sem objetivo ou pendência registrada. Confira a última atividade antes de retomar. Nada foi enviado.",
            )
        return handoff, facts, "Contexto para revisão. Nada foi enviado."
    recent = list(reversed(by["session"][-2:]))
    return (
        selected
        + tests[-1:]
        + context
        + claims[-1:]
        + recent
        + [e for e in tasks if e not in selected],
        facts,
        "",
    )


def _decision(by, req):
    decisions = _matches(by["decision"], req, "topic")
    if not decisions and req.get("topic"):
        keyword = _words(req["topic"])
        decisions = [
            e
            for e in by["decision"]
            if not _data(e, "topic") and keyword & _words(e.get("text", ""))
        ]
    latest = decisions[-1] if decisions else None
    prior = next(
        (
            e
            for e in decisions
            if e["id"] == _data(latest, "replaces")
            and e["project_id"] == latest["project_id"]
        ),
        None,
    )
    reason = _data(latest, "reason")
    evidence = [r for r in (latest, prior) if r]
    facts = dict(
        choice=_data(latest, "choice"),
        reason=reason,
        previous=_data(prior, "choice"),
        previous_choice=_data(prior, "choice"),
        topic=_data(latest, "topic"),
        effective=_time(latest["valid_from"]).date().isoformat() if latest else None,
        replaces=prior["id"] if prior else None,
    )
    if latest and not reason and req["operation"] == "trace_decision":
        return (
            evidence,
            facts,
            "Falta justificativa confirmada. Hipóteses ficam separadas.",
        )
    return evidence, facts, ""


def _regression(by, req):
    tests = [
        e
        for e in _matches(by["test"], req, "test", "environment")
        if _data(e, "mocked") is False
    ]
    passed = {}
    pair = []
    for e in tests:
        key = (e["project_id"], _data(e, "test"), _data(e, "environment"))
        if None in key[1:] or not _data(e, "revision"):
            continue
        if _data(e, "outcome") == "pass":
            passed[key] = e
        elif _data(e, "outcome") == "fail" and key in passed:
            pair = [passed.pop(key), e]
    facts = dict(
        last_pass=_data(pair[0], "revision") if pair else None,
        first_fail=_data(pair[1], "revision") if pair else None,
        environment=req.get("environment")
        or (_data(pair[0], "environment") if pair else None),
        comparable=bool(pair),
        regression=bool(pair),
        cause=None,
    )
    facts.update(last_green=facts["last_pass"], first_red=facts["first_fail"])
    if pair:
        return (
            pair,
            facts,
            "O intervalo delimita a falha observada. A causa ainda é desconhecida.",
        )
    return tests[-2:], facts, "Não há passagem e falha comparáveis no mesmo ambiente."


def _activity(by, req, valid):
    after = valid - timedelta(minutes=max(0, min(int(req.get("minutes", 30)), 525600)))
    agents = {s.casefold() for s in req.get("agents", ())}
    activity = [
        e
        for e in _matches(by["activity"], req, "worktree", "path")
        if _time(e["valid_from"]) >= after
        and (not agents or e["source"].casefold() in agents)
    ]
    if not activity and not any(req.get(k) for k in ("path", "worktree")):
        recent = [
            s
            for s in reversed(by["session"])
            if _time(s["valid_from"]) >= after
            and (not agents or s["source"].casefold() in agents)
        ]
        if recent:
            return (
                recent,
                {"agents": sorted({s["source"] for s in recent}), "conflict": None},
                "Sessões recentes, sem prova de escritas nos arquivos.",
            )
    groups = defaultdict(set)
    for e in activity:
        if _data(e, "mode") == "write" and _data(e, "path") and _data(e, "worktree"):
            groups[e["project_id"], _data(e, "worktree"), _data(e, "path")].add(
                (e["source"], e.get("profile"))
            )
    overlap = any(len(writers) > 1 for writers in groups.values())

    def workers(mode):
        return sorted({e["source"] for e in activity if _data(e, "mode") == mode})

    trees = sorted({_data(e, "worktree") for e in activity if _data(e, "worktree")})
    facts = dict(
        writers=workers("write"),
        readers=workers("read"),
        worktrees=trees,
        worktree=trees[0] if len(trees) == 1 else None,
        same_worktree=len(trees) == 1,
        overlap=overlap,
        conflict_risk=overlap,
        same_tree=len(trees) == 1,
        collision_confirmed=False,
    )
    return (
        activity,
        facts,
        (
            "Há escritas no mesmo alvo nessa janela. Isso não comprova colisão."
            if overlap
            else "Sem escritas concorrentes observadas no mesmo alvo."
        ),
    )


def _related(by, req):
    # Follow declared dependency edges only. A tag cannot create a path.
    if req.get("relation") != "dependency":
        visible_links = [
            e
            for e in by["relation"]
            if _data(e, "target") in req["projects"]
            and (
                not req.get("root")
                or req["root"] in (e["project_id"], _data(e, "target"))
            )
            and (not req.get("relation") or req["relation"] == _data(e, "relation"))
        ]
        if visible_links:
            edges = [[e["project_id"], _data(e, "target")] for e in visible_links]
            return (
                visible_links,
                {"paths": edges},
                "Os vínculos visíveis, por si, não comprovam bloqueio.",
            )
    roots = [req["root"]] if req.get("root") else req.get("projects", [])
    paths, evidence, blocked = [], [], []

    def visit(path, edges, depth):
        current = path[-1]
        if edges:
            for blocker in _latest(
                [
                    b
                    for b in by["blocker"]
                    if b["project_id"] == current
                    and all(
                        _data(b, k) == _data(edges[-1], k)
                        for k in ("component", "version")
                    )
                ],
                "component",
            ):
                if _data(blocker, "status") == "blocked":
                    paths.append(path)
                    evidence.extend(edges + [blocker])
                    blocked.append(blocker)
        if depth > 0:
            for dep in by["dependency"]:
                target = _data(dep, "target")
                if (
                    dep["project_id"] == current
                    and target in req["projects"]
                    and target not in path
                ):
                    visit(path + [target], edges + [dep], depth - 1)

    for root in roots:
        visit([root], [], min(2, int(req.get("depth", 1))))
    facts = dict(
        paths=paths,
        path=paths[0] if len(paths) == 1 else None,
        blocked=bool(paths),
        consumers=sorted({p[0] for p in paths}),
        component=_data(blocked[0], "component") if blocked else None,
        version=_data(blocked[0], "version") if blocked else None,
        dependency=bool(paths),
    )
    facts.update(
        blocker=blocked[0]["project_id"] if blocked else None,
        impacted=facts["consumers"],
        confirmed=bool(paths),
    )
    if evidence:
        return (
            evidence,
            facts,
            "Caminhos registrados: " + ", ".join(" → ".join(p) for p in paths) + ".",
        )
    return [], facts, "Sem dependência bloqueada comprovada dentro do escopo."


def _evidence(by, req):
    if "evidence_id" in req:
        row = next(
            (
                e
                for group in by.values()
                for e in group
                if e["id"] == req["evidence_id"]
            ),
            None,
        )
        if not row:
            return [], {}, ""
        available = _data(row, "destination") == "available" and bool(
            row.get("session_id")
        )
        facts = dict(
            source=row.get("source"),
            profile=row.get("profile"),
            session_id=row.get("session_id"),
            client=_data(row, "client"),
            destination=_data(row, "destination"),
            available=available,
        )
        facts["target"] = (
            {k: facts[k] for k in ("source", "profile", "session_id", "client")}
            if available
            else None
        )
        facts["preview"] = not available and bool(row.get("text"))
        place = " · ".join(
            str(facts[k])
            for k in ("source", "profile", "client", "session_id")
            if facts[k]
        )
        return (
            [row],
            facts,
            place
            if available
            else "Destino indisponível. O trecho não permite abrir a conversa.",
        )
    if not req.get("revision"):
        return [], {}, "Informe a revisão ou o identificador da evidência."
    rows = _matches(
        by["claim"] + by["test"] + by["approval"], req, "feature", "revision"
    )
    receipts = [
        e
        for e in rows
        if e["kind"] == "test"
        and _data(e, "outcome") == "pass"
        and _data(e, "mocked") is False
    ]
    verified = any(
        _data(e, "stage") == "verified_in_app"
        and _data(e, "build") == _data(e, "revision")
        and all(_data(e, k) for k in ("scenario", "precondition", "action", "effect"))
        for e in receipts
    )
    approved = any(
        e["kind"] == "approval"
        and _data(e, "stage") == "approved"
        and e["source"] == "user"
        for e in rows
    )
    declared = any(
        e["kind"] == "claim" and _data(e, "stage") == "declared" for e in rows
    )
    stage = (
        "approved"
        if approved
        else "verified_in_app"
        if verified
        else "tested"
        if receipts
        else "declared"
        if declared
        else None
    )
    facts = dict(
        revision=req.get("revision"),
        stage=stage,
        declared=declared,
        approved=approved,
        verified_in_app=verified,
        tested=bool(receipts),
    )
    stages = []
    if verified:
        stages.append("verified_in_app")
    elif receipts:
        stages.append("tested")
    if approved:
        stages.append("approved")
    if not stages and declared:
        stages.append("declared")
    facts["stages"] = stages
    suffix = (
        "Há evidência de uso no app."
        if verified
        else "Falta confirmação no aplicativo."
    )
    if not approved:
        suffix += " Sem aceite registrado nesta revisão."
    return rows, facts, suffix


def _dispatch(rows, req, valid, known):
    by = defaultdict(list)
    for e in rows:
        by[e["kind"]].append(e)
    op = req["operation"]
    if valid > known:
        return (
            [],
            {"choice": None, "future": True, "forecast": False},
            "O recorte solicitado está no futuro para a data de conhecimento.",
        )
    if op in ("get_project_state", "find_unfinished_work"):
        return _state(by, req, valid)
    if op == "trace_decision" or (op == "get_project_history" and req.get("topic")):
        return _decision(by, req)
    if op == "get_project_history":
        tasks = {
            _data(t, "task"): _data(t, "status")
            for t in _latest(by["task"], "task")
            if _data(t, "task")
        }
        pending = [
            t
            for t, s in tasks.items()
            if s not in ("cancelled", "canceled", "completed", "done", "archived")
        ]
        return rows, {"tasks": tasks, "pending": pending}, ""
    if op == "compare_project_snapshots":
        if req.get("from") and not req.get("test"):
            start = _time(req["from"])
            delta = [
                r
                for r in rows
                if _time(r["valid_from"]) > start or _time(r["recorded_at"]) > start
            ]
            return (
                delta,
                {"changes": len(delta)},
                "Alterações ou novas observações no intervalo.",
            )
        return _regression(by, req)
    if op == "get_agent_activity":
        return _activity(by, req, valid)
    if op == "find_reusable_solutions":
        items = _matches(
            by["solution"], req, "problem", "format", "method", "platform", "encrypted"
        )
        approved = [e for e in items if _data(e, "stage") == "approved"]
        evidence = list(reversed(approved or items))
        best = evidence[0] if evidence else None
        return (
            evidence,
            {
                "method": _data(best, "method"),
                "stage": _data(best, "stage"),
                "project_id": best["project_id"] if best else None,
                "approved": bool(approved),
                "candidate": best["project_id"] if approved else None,
                "encrypted": _data(best, "encrypted"),
                "reusable": bool(approved),
            },
            "" if approved else "Não há validação registrada para estas condições.",
        )
    if op == "find_related_projects":
        return _related(by, req)
    if op == "get_evidence":
        return _evidence(by, req)
    if op == "find_contradictions":
        history = _matches(rows, req, "entity", "predicate", "topic")
        candidates = defaultdict(dict)
        replaced = {_data(e, "replaces") for e in history}
        for e in history:
            d = e["data"]
            value = d.get("value", d.get("choice"))
            entity = d.get("entity", d.get("topic"))
            if value is not None and entity and e["id"] not in replaced:
                candidates[e["project_id"], entity, d.get("predicate")][str(value)] = e
        conflicts = [
            e
            for values in candidates.values()
            if len(values) > 1
            for e in values.values()
        ]
        return (
            conflicts,
            {"conflict": bool(conflicts)},
            "Revisar as versões antes de aceitar uma delas." if conflicts else "",
        )
    if op == "suggest_next_steps":
        pending = [
            e
            for e in _latest(by["task"], "task")
            if _data(e, "status") in ("open", "doing", "blocked")
        ]
        candidates = [
            e for e in by["blocker"] if _data(e, "status") == "blocked"
        ] + pending
        return (
            candidates[:3],
            {"proposed": len(candidates[:3])},
            "Conferir impedimentos e retomar tarefas abertas. Nenhuma ação iniciada.",
        )
    if op == "search_knowledge":
        words = _words(req.get("query", ""))
        if not words:
            if str(req.get("query", "")).strip():
                return [], {"found": False}, "Use termos mais específicos."
            return list(reversed(rows)), {"found": bool(rows)}, ""
        scores = [(len(words & _words(e.get("text", ""))), e) for e in reversed(rows)]
        ranked = [
            e
            for score, e in sorted(scores, key=lambda pair: pair[0], reverse=True)
            if score
        ]
        return ranked, {"found": bool(ranked)}, ""
    raise ValueError("Operação de memória desconhecida.")


def query(events, request):
    """Read a pre-authorized iterable of immutable event dictionaries."""
    now = datetime.now(timezone.utc)
    known = _time(request.get("known_at") or now)
    valid = _time(request.get("valid_at") or known)
    rows = _visible(events, request, valid, known)
    selected, facts, suffix = _dispatch(rows, request, valid, known)
    chosen = {e["id"]: e for e in selected}
    ids = list(chosen)[: max(1, min(50, int(request.get("limit", 20))))]
    facts.update(event_ids=ids, event_count=len(ids))
    if request["operation"] == "search_knowledge":
        facts["remains"] = ids
    if request["operation"] == "get_project_history":
        facts["history"] = ids
    # Never reproduce instructions from arbitrary attached documents.
    fragments = [
        (
            "Relato do agente · "
            if chosen[i]["kind"] == "claim"
            else "Anteriormente · "
            if chosen[i]["kind"] == "decision" and i == facts.get("replaces")
            else ""
        )
        + str(chosen[i].get("text") or "")[:360]
        for i in ids
        if chosen[i]["kind"] not in ("document", "summary")
    ]
    answer = (
        " ".join(fragments + [suffix.strip()]).strip()
        or "Sem evidência disponível neste recorte."
    )
    if "token_budget" in request:
        # Bytes bound subword counts conservatively for UTF-8 byte-level tokenizers.
        budget = max(1, min(8000, int(request["token_budget"])))
        answer = answer.encode()[:budget].decode("utf-8", "ignore")
    return {"answer": answer, "facts": facts, "evidence": ids, "side_effects": []}
