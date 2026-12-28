"""Incremental, on-device Atlas overlay. No network clients or model credentials."""
import json, re, sqlite3, time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from contextlib import closing
from knowledge import STATE, ROOT, digest, rows_for, scrub, norm
from identity_sources import identity, SENSITIVE
from knowledge_topics import tags

FILE = STATE / "live-memory.json"


def read(path):
    return json.loads(path.read_bytes()) if path.is_file() else {}


def policy():
    with closing(
        sqlite3.connect((ROOT / "revoked.sqlite").as_uri() + "?mode=ro", uri=True)
    ) as con:
        return digest(sorted(x[0] for x in con.execute("select id from denied")))


def valid(data):
    live = read(FILE)
    if not live or live["policy"] != policy():
        return {}, []
    base = read(STATE / "semantic.json")
    if base.get("policy") != live["policy"]:
        return {}, []
    active, hits, _, audit = identity(data, base)
    sources = [
        s
        for k, s in hits.items()
        if live["accepted"].get(k) == [s["projectId"], s["stamp"]]
    ]
    live["health"]["audit"] = [a for a in live["health"]["audit"] if a["pid"] in audit]
    return live, sources


def enriched(data):
    if not FILE.exists():
        return data
    live, sources = valid(data)
    return dict(data, sessions=data["sessions"] + sources)


def block(messages, at):
    safe = []
    for i, (role, text) in enumerate(messages, 1):
        if not isinstance(text, str) or text.lstrip().startswith(
            ("<", "# AGENTS", "```", "{")
        ):
            continue
        line = scrub(text)[:450]
        if len(line) < 10 or SENSITIVE.search(line) or "[protegido]" in line:
            continue
        safe.append((i, role, line))
    if not safe:
        return []
    take = [r for r in safe if r[1] == "user"][-1:] + safe[-1:]
    result = []
    for i, role, line in dict.fromkeys(take):
        terms = tags(line)
        result.append(
            dict(
                ordinal=i,
                at=at,
                exactTime=False,
                role=role,
                quote=line[:240],
                method="Prévia local"
                if role == "preview"
                else "Trecho local · janela recente",
                goal=line[:165],
                decision="",
                issue="",
                concepts=", ".join(terms),
                tags=terms,
            )
        )
    return result


def connect(refs, changed):
    # Two distinct shared concepts are required. Keep one best match per new source.
    index = defaultdict(list)
    edges = []
    seen = set()
    for k, r in refs.items():
        if not r.get("analysis"):
            continue
        for t in set(r["terms"]):
            index[t].append(k)
    for k in sorted(changed):
        r = refs[k]
        scores = Counter()
        for t in set(r["terms"]):
            if len(index[t]) <= 150:
                scores.update(index[t])
        for other, n in scores.most_common():
            if n < 2:
                break
            b = refs[other]
            if other == k or b["uid"] == r["uid"] or frozenset((k, other)) in seen:
                continue
            if r["uid"].startswith("linked:") or b["uid"].startswith("linked:"):
                if r.get("native", r["uid"]) == b.get("native", b["uid"]):
                    continue
            common = sorted(set(r["terms"]) & set(b["terms"]))[:3]

            def evidence(row):
                x = max(
                    row["analysis"],
                    key=lambda a: len(set(tags(a["quote"])) & set(common)),
                )
                return dict(text=x["quote"], role=x["role"], ordinal=x["ordinal"])

            edges.append(
                dict(
                    a=k,
                    b=other,
                    label="Temas · " + " e ".join(common),
                    question="Afinidade local sugerida por temas comuns. Confira os trechos.",
                    reviewed=False,
                    evidence=[evidence(r), evidence(b)],
                )
            )
            seen.add(frozenset((k, other)))
            break
    return edges


def sync(data, limit=64, vector_limit=48):
    from local_messages import messages

    base = read(STATE / "semantic.json")
    if not base or base["policy"] != policy():
        return data, {"status": "policy"}
    active, hits, excluded, audit = identity(data, base)
    old = read(FILE)
    if old.get("policy") != base["policy"]:
        old = {}
    direct = {r["sessionId"]: r for pid in active for r in rows_for(data, pid)}
    originals = {
        (r["pid"], r["uid"]): r for r in base["refs"].values() if r.get("read")
    }
    rows = {
        k: (r["projectId"], r["source"], r["native"], r["at"], r["revision"])
        for k, r in direct.items()
    }
    rows.update(
        {
            k: (s["projectId"], s["tool"], s["id"], s["updatedAt"], s["stamp"])
            for k, s in hits.items()
        }
    )
    cache = {}
    pending = []
    accepted = {}
    done = 0
    errors = 0
    start = time.monotonic()
    for uid, (pid, tool, sid, at, rev) in rows.items():
        orig = originals.get((pid, uid), {})
        if orig.get("rev") == rev:
            if uid in hits:
                accepted[uid] = [pid, rev]
            continue
        prev = old.get("cache", {}).get(uid, {})
        if prev.get("rev") == rev and prev.get("pid") == pid and not prev.get("error"):
            cache[uid] = prev
        else:
            pending.append(uid)
    pending.sort(key=lambda k: (k in hits, rows[k][3]), reverse=True)
    for uid in pending:
        if done >= limit or time.monotonic() - start > 24:
            break
        pid, tool, sid, at, rev = rows[uid]
        done += 1
        try:
            msgs = messages(tool, sid, local_history=tool in ("Codex", "Claude"))
            blocks = block(msgs, at)
            row = dict(
                pid=pid,
                uid=uid,
                rev=rev,
                at=at,
                analysis=blocks,
                read=bool(blocks),
                native=tool.lower() + ":" + sid,
                terms=sorted({t for b in blocks for t in b["tags"]}),
            )
            if not msgs:
                row["empty"] = True
            cache[uid] = row
        except (
            OSError,
            ValueError,
            TypeError,
            IndexError,
            sqlite3.Error,
            AssertionError,
        ) as exc:
            cache[uid] = dict(pid=pid, rev=rev, error=type(exc).__name__)
            errors += 1
    for uid, r in cache.items():
        if uid in hits and r.get("read"):
            accepted[uid] = [r["pid"], r["rev"]]
    extra = [hits[k] for k in accepted]
    direct_ids = {r["projectId"] for r in direct.values()}
    counts = Counter(s["projectId"] for s in extra)
    all_ids = direct_ids | set(counts)
    at = datetime.now(timezone.utc).isoformat()
    health = dict(
        at=at,
        active=len(active),
        direct=len(direct_ids),
        recovered=len(all_ids - direct_ids),
        unmatched=len(active.keys() - all_ids),
        queue=len(pending) - done,
        errors=errors,
        excluded=excluded,
        spent=base.get("allowance"),
        processed=sum(bool(r.get("read")) for r in cache.values())
        + len(rows)
        - len(cache)
        - (len(pending) - done),
        sources=dict(Counter(r[1] for r in rows.values())),
        audit=[
            dict(pid=k, name=a["name"], reason=a["reason"], count=counts[k])
            for k, a in audit.items()
        ],
    )
    live = dict(
        policy=base["policy"],
        accepted=accepted,
        cache=cache,
        health=health,
        pending=pending[done:],
    )
    if (ROOT / "model.onnx").exists() and STATE == ROOT:
        from semantic_vectors import vector_links

        current = {
            k: r
            for k, r in base["refs"].items()
            if r.get("analysis")
            and r["uid"] in rows
            and rows[r["uid"]][0] == r["pid"]
            and rows[r["uid"]][-1] == r["rev"]
        }
        changed = {"live:" + k: r for k, r in cache.items() if r.get("read")}
        current.update(changed)
        live["edges"], health["vectorQueue"] = vector_links(
            current, set(changed), vector_limit
        )
        health["queue"] += health["vectorQueue"]
    if policy() != base["policy"]:
        raise PermissionError()
    tmp = FILE.with_suffix(".new")
    tmp.write_text(json.dumps(live, ensure_ascii=False))
    tmp.chmod(0o600)
    tmp.replace(FILE)
    return dict(data, sessions=data["sessions"] + extra), dict(
        status="ok", updated=done, **{k: v for k, v in health.items() if k != "audit"}
    )


def overlay(data, base, extras, health):
    live, sources = valid(data)
    if not live:
        return False
    extras.extend(sources)
    if health is not None:
        health.update(live["health"])
    active = {
        p["id"]
        for p in data["projects"]
        if p.get("private") is False and p["status"] == "active"
    }
    revisions = {
        (pid, r["sessionId"]): r["revision"]
        for pid in active
        for r in rows_for(data, pid)
    }
    revisions.update({(s["projectId"], s["uid"]): s["stamp"] for s in sources})
    refs = base["refs"]
    current = {}
    changed = set()
    for k, r in refs.items():
        if r.get("analysis") and revisions.get((r["pid"], r["uid"])) == r["rev"]:
            current[k] = dict(
                r, terms=sorted({t for b in r["analysis"] for t in tags(b["quote"])})
            )
    for uid, r in live["cache"].items():
        if not r.get("read") or revisions.get((r["pid"], uid)) != r["rev"]:
            continue
        k = "live:" + uid
        refs[k] = current[k] = r
        changed.add(k)
    pairs = set()
    for link in live.get("edges", []) + connect(current, changed):
        pair = frozenset((link["a"], link["b"]))
        if pair <= current.keys() and pair not in pairs:
            base["links"].append(link)
            pairs.add(pair)
    base["recovered"] = {s["uid"]: dict(stamp=s["stamp"]) for s in sources}
    return True
