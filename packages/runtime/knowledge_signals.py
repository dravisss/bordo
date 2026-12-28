"""Read-only rules over a BordoDataset snapshot. No network, file access or LLM.

Store a journal event in memoryFacts[].detail as JSON. The owning fact is the
access boundary, source locator and validity interval. Use the same format as
avaliacao/entrada.json, e.g. {"kind":"test","project_id":"p","data":{
"test":"auth","environment":"mac","revision":"r2","outcome":"pass","mocked":false}}.
Additional fields in data:
test: optional task and criterion
activity: worktree, path, mode=write with source and session_id in event
decision: forbiddenDependency (fact.kind must be decision)
dependency: component, version
contract: name, breaking=true, revision
problem: constraint
solution: constraint, stage=approved, revision
sequence: session_id in event, steps (list of actions), stage=approved, revision

A receipt in a fact is a reported observation, not independent validation. Never
infer approvals or passing tests from conversation text or names. Never execute
an action, close a task or stop a process from these suggestions.
"""

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from pathlib import PurePosixPath

RULES = (
    "forgotten",
    "possible_done",
    "regression",
    "overlap",
    "reuse",
    "skill",
    "architecture",
    "idle",
    "dependency",
    "priority",
)


def timestamp(value):
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return result.astimezone(timezone.utc) if result.tzinfo else None
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def receipt(f):
    raw = f.get("detail")
    if not nonempty(raw) or len(raw) > 8192 or not raw.lstrip().startswith("{"):
        return {}
    try:
        rec = json.loads(raw)
    except (ValueError, RecursionError):
        return {}
    if (
        not isinstance(rec, dict)
        or rec.get("project_id") != f.get("projectId")
        or not nonempty(rec.get("kind"))
        or not isinstance(rec.get("data"), dict)
    ):
        return {}
    if rec["kind"] == "test" and rec["data"].get("mocked") is not False:
        return {}
    return dict(
        rec["data"],
        kind=rec["kind"],
        sessionUid=rec.get("session_id"),
        agent=rec.get("source"),
    )


def signals(data, pid):
    clock = timestamp(data.get("generatedAt"))
    entries = data.get("projects", [])
    counts = Counter(p.get("id") for p in entries)
    private = data.get("privateProjects") or {}
    eligible = {
        p["id"]: p
        for p in entries
        if counts[p.get("id")] == 1
        and nonempty(p.get("id"))
        and p.get("private") is False
        and not private.get(p.get("id"))
        and not private.get(p.get("name"))
        and not p.get("signalsDisabled")
        and not p.get("paused")
        and p.get("status") == "active"
    }
    if (
        not clock
        or not nonempty(pid)
        or pid not in eligible
        or data.get("signalsPaused")
    ):
        return {"error": "Sem leitura disponível neste recorte.", "signals": []}
    project = eligible[pid]
    today = clock.astimezone().date()
    candidates = {}
    observed = set()

    def ref(kind, record, owner=pid):
        key = {"session": "uid", "process": "pid"}.get(kind, "id")
        return dict(
            kind=kind,
            id=str(record.get(key) or ""),
            projectId=owner,
            at=record.get("updatedAt")
            or record.get("validFrom")
            or record.get("observedAt")
            or record.get("createdAt")
            or "",
        )

    def emit(rule, score, title, reason, action, sources, version=None):
        if any(not s["id"] for s in sources):
            return
        # Re-reading a server sample does not create a new suggestion for the same instance.
        key = json.dumps(
            [
                rule,
                pid,
                version,
                [
                    (
                        s["kind"],
                        s["id"],
                        s["projectId"],
                        "" if s["kind"] == "process" else s["at"],
                    )
                    for s in sources
                ],
            ],
            sort_keys=True,
        )
        sid = "signal-" + sha256(key.encode()).hexdigest()[:20]
        item = dict(
            id=sid,
            rule=rule,
            title=title,
            reason=reason,
            action=action,
            sources=sources,
        )
        if rule not in candidates or score > candidates[rule][0]:
            candidates[rule] = (score, item)

    tasks = []
    activity = [timestamp(project.get("lastActivityAt"))]
    for t in data.get("tasks", []):
        if t.get("projectId") != pid:
            continue
        activity.append(timestamp(t.get("updatedAt")))
        if t.get("status") not in ("open", "doing"):
            continue
        try:
            due = datetime.strptime((t.get("dueDate") or "")[:10], "%Y-%m-%d").date()
        except (TypeError, ValueError):
            due = None
        tasks.append((t, due))
    tasks.sort(key=lambda x: (x[1] is None, x[1]))
    session_counts = Counter(s.get("uid") for s in data.get("sessions", []))
    sessions = {}
    touches = {}
    from curation import visible
    for s in data.get("sessions", []):
        if not visible(s): continue
        if (
            s.get("projectId") != pid
            or not s.get("uid")
            or session_counts[s["uid"]] != 1
            or s.get("archived")
            or s.get("child")
            or not s.get("tool")
        ):
            continue
        at = timestamp(s.get("updatedAt"))
        if not at or at > clock:
            continue
        activity.append(at)
        sessions[s["uid"]] = s
        if clock - at > timedelta(minutes=30):
            continue
        root = s.get("cwd")
        if not nonempty(root) or not root.startswith("/"):
            continue
        for path in s.get("refs") or []:
            if not nonempty(path):
                continue
            target = PurePosixPath(root, path)
            if ".." in target.parts or PurePosixPath(root) not in target.parents:
                continue
            observed.add("overlap")
            other = touches.setdefault(target, s)
            if other["tool"] != s["tool"]:
                emit(
                    "overlap",
                    90,
                    "Conferir trabalho em paralelo",
                    "Duas ferramentas citaram o mesmo arquivo nesta árvore nos últimos 30 min. A escrita simultânea não está confirmada.",
                    "Comparar as duas sessões e combinar o escopo.",
                    [ref("session", x) for x in (other, s)],
                    str(target),
                )

    tests, sequences, records = defaultdict(list), defaultdict(dict), defaultdict(list)
    for f in data.get("memoryFacts", []):
        owner = f.get("projectId")
        at = timestamp(f.get("validFrom"))
        known = timestamp(f.get("recordedAt"))
        if owner not in eligible or not at or at > clock or not known or known > clock:
            continue
        if owner == pid:
            activity.append(at)
        if (
            f.get("supersededBy")
            or f.get("contradictsId")
            or f.get("provenance") == "inferred"
            or f.get("validTo")
            and (timestamp(f["validTo"]) or clock) <= clock
        ):
            continue
        r = receipt(f)
        kind = r.get("kind")
        if not kind or (owner != pid and kind != "solution"):
            continue
        source = ref("fact", f, owner)
        if kind == "test" and all(
            nonempty(r.get(k)) for k in ("test", "environment", "revision")
        ):
            if r.get("outcome") in ("pass", "fail"):
                tests[(r["test"], r["environment"])].append((at, r, source))
        elif (
            kind == "sequence"
            and r.get("stage") == "approved"
            and nonempty(r.get("revision"))
        ):
            steps = r.get("steps")
            sid = r.get("sessionUid")
            if (
                nonempty(sid)
                and sid in sessions
                and isinstance(steps, list)
                and 2 <= len(steps) <= 20
                and all(nonempty(step) for step in steps)
            ):
                sequences[tuple(steps)][sid] = source
        elif kind != "decision" or f.get("kind") == "decision":
            records[kind].append((at, r, source))

    writes = {}
    for at, event, proof in records["activity"]:
        if (
            clock - at > timedelta(minutes=30)
            or event.get("mode") != "write"
            or not all(
                nonempty(event.get(k))
                for k in ("agent", "worktree", "path", "sessionUid")
            )
        ):
            continue
        path = PurePosixPath(event["path"])
        if ".." in path.parts or not path.name:
            continue
        observed.add("overlap")
        key = (event["worktree"], path)
        previous, source = writes.setdefault(key, (event, proof))
        if (
            previous["agent"].casefold() != event["agent"].casefold()
            and previous["sessionUid"] != event["sessionUid"]
        ):
            emit(
                "overlap",
                91,
                "Conferir edições em paralelo",
                "Duas ferramentas registraram escritas no mesmo arquivo da mesma árvore nos últimos 30 min. Não há prova de conflito.",
                "Comparar os registros e combinar o escopo.",
                [source, proof],
            )

    last = max((d for d in activity if d and d <= clock), default=None)
    if last and any(due for _, due in tasks):
        observed.add("forgotten")
        if clock - last >= timedelta(days=14) and tasks[0][1] < today:
            emit(
                "forgotten",
                66,
                "Retomar compromisso vencido",
                f"Última atividade registrada há {(clock - last).days} dias. Há uma tarefa vencida desde {tasks[0][1].strftime('%d/%m/%Y')}.",
                "Conferir a tarefa e decidir se o prazo ainda vale.",
                [ref("task", tasks[0][0]), ref("project", project)],
            )

    for history in tests.values():
        history.sort(key=lambda x: x[0])
        at, latest, proof = history[-1]
        if len(history) >= 2:
            observed.add("regression")
            if history[-2][0] == at:
                continue
            # Keep a failing streak visible until a subsequent pass. Attribute it
            # to the first confirmed failure, rather than blaming the last run.
            last_pass = next(
                (
                    i
                    for i in reversed(range(len(history)))
                    if history[i][1]["outcome"] == "pass"
                ),
                None,
            )
            if last_pass is not None and last_pass < len(history) - 1:
                before, previous, old = history[last_pass]
                after, failure, first_failure = history[last_pass + 1]
                if before == after or previous["revision"] == failure["revision"]:
                    continue
                emit(
                    "regression",
                    98,
                    "Investigar possível regressão",
                    "O mesmo teste passou e depois falhou em outra revisão no mesmo ambiente registrado.",
                    "Comparar as duas revisões antes de atribuir uma causa.",
                    [old, first_failure],
                )
        if latest["outcome"] == "pass":
            for t, _ in tasks:
                if t.get("id") == latest.get("task") and nonempty(t.get("criteria")):
                    observed.add("possible_done")
                    changed = timestamp(t.get("updatedAt"))
                    if (
                        latest.get("criterion") == t["criteria"]
                        and changed
                        and changed <= at
                    ):
                        emit(
                            "possible_done",
                            62,
                            "Revisar possível conclusão",
                            "Um teste aprovado menciona o critério atual e a tarefa segue aberta.",
                            "Conferir a versão e os demais critérios antes de encerrar.",
                            [ref("task", t), proof],
                        )

    for group in sequences.values():
        observed.add("skill")
        if len(group) >= 3:
            ids = sorted(group)[:3]
            emit(
                "skill",
                48,
                "Avaliar uma nova skill",
                "A mesma sequência consta como aprovada em três sessões deste projeto.",
                "Comparar os exemplos antes de preparar uma skill local.",
                [ref("session", sessions[s]) for s in ids] + [group[s] for s in ids],
            )

    for _, problem, src in records["problem"]:
        for _, solution, other in records["solution"]:
            if other["projectId"] == pid:
                continue
            observed.add("reuse")
            if (
                nonempty(problem.get("constraint"))
                and problem["constraint"] == solution.get("constraint")
                and solution.get("stage") == "approved"
                and nonempty(solution.get("revision"))
            ):
                emit(
                    "reuse",
                    50,
                    "Comparar uma solução existente",
                    "Outro projeto tem uma solução marcada como aprovada para a mesma restrição.",
                    "Conferir versão, pré-requisitos e licença.",
                    [src, other],
                )

    for start, decision, source in records["decision"]:
        for at, package, change in records["dependency"]:
            observed.add("architecture")
            if (
                nonempty(package.get("component"))
                and nonempty(package.get("version"))
                and at > start
                and package["component"] == decision.get("forbiddenDependency")
            ):
                emit(
                    "architecture",
                    86,
                    "Revisar uma decisão de arquitetura",
                    "Uma dependência registrada depois da decisão aparece na restrição vigente.",
                    "Conferir se há uma exceção aprovada.",
                    [source, change],
                )

    for edge in data.get("memoryEdges", []):
        if (
            edge.get("origin") != "declared"
            or edge.get("state", "declared") != "declared"
        ):
            continue
        a, b = edge.get("source"), edge.get("target")
        if a not in eligible or b not in eligible or a == b:
            continue
        if not timestamp(edge.get("createdAt")) or timestamp(edge["createdAt"]) > clock:
            continue
        label = (
            edge.get("label") if edge.get("type") == "relates_to" else edge.get("type")
        )
        customer = (
            a
            if b == pid and label in ("uses", "depends_on")
            else b
            if a == pid and label == "blocks"
            else None
        )
        if not customer:
            continue
        links = [ref("edge", edge), ref("project", eligible[customer], customer)]
        upcoming = next(((t, due) for t, due in tasks if due and due >= today), None)
        if label == "blocks" and upcoming:
            observed.add("priority")
            days = (upcoming[1] - today).days
            if 0 <= days <= 7:
                emit(
                    "priority",
                    100 - days,
                    "Desbloquear a próxima entrega",
                    f"Prazo em {upcoming[1].strftime('%d/%m/%Y')}. Este projeto tem um bloqueio declarado sobre outro.",
                    "Rever o prazo e combinar a liberação com o projeto afetado.",
                    [ref("task", upcoming[0]), *links],
                )
        if label in ("uses", "depends_on"):
            for at, contract, change in records["contract"]:
                observed.add("dependency")
                if (
                    contract.get("breaking") is True
                    and nonempty(contract.get("name"))
                    and nonempty(contract.get("revision"))
                    and timestamp(edge["createdAt"]) <= at
                    and contract["name"] in (edge.get("evidence") or [])
                ):
                    emit(
                        "dependency",
                        87,
                        "Conferir impacto de mudança incompatível",
                        "O contrato alterado é citado por uma relação de consumo declarada.",
                        "Abrir o consumidor e conferir seus testes.",
                        [change, *links],
                    )

    for proc in data.get("environment", {}).get("processes", []):
        at = timestamp(proc.get("observedAt"))
        if (
            proc.get("projectId") != pid
            or proc.get("attribution") != "exact"
            or not proc.get("pid")
            or not proc.get("ports")
            or not at
            or at > clock
            or clock - at > timedelta(minutes=15)
        ):
            continue
        # The collector also emits (0, 0) when ps cannot read a process.
        # Avoid reporting a missing sample, a lightweight daemon or a stale PID as waste.
        cpu, rss = proc.get("cpuPercent"), proc.get("rssMiB")
        if (
            not isinstance(cpu, (int, float))
            or not isinstance(rss, (int, float))
            or not nonempty(proc.get("cwd"))
            or not 0 < rss
            or not 0 <= cpu
        ):
            continue
        observed.add("idle")
        if proc.get("state") == "idle" and cpu < 0.5 and rss >= 64:
            reading = f"{rss:g} MiB de memória e {cpu:g}% de CPU".replace(".", ",")
            emit(
                "idle",
                20,
                "Conferir servidor com pouca atividade",
                f"{reading} em uma amostra do índice. Pode haver clientes conectados.",
                "Verificar consumidores e uso de memória no Ambiente.",
                [ref("process", proc)],
                [proc.get("name"), proc.get("ports"), proc.get("startedAt")],
            )

    ranked = sorted(candidates.values(), key=lambda item: (-item[0], item[1]["rule"]))
    return dict(
        projectId=pid,
        asOf=data["generatedAt"],
        signals=[s for _, s in ranked[:3]],
        evaluated=sorted(observed),
        missing=sorted(set(RULES) - observed),
    )
