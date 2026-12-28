"""Local multilingual E5 on redacted snippets. Persist only embeddings and hashes."""
from contextlib import closing
import sqlite3, time
from knowledge import STATE, digest, norm, tokens
from collections import Counter


def vector_links(refs, changed, limit=48):
    import numpy as np
    from knowledge_vec import encode
    from knowledge_topics import tags

    quotes = {
        k: max(v["analysis"], key=lambda b: len(b["quote"]))
        for k, v in refs.items()
        if v.get("analysis")
    }
    # Preserve the representative vector and index each new passage for search.
    for k in changed:
        if k in refs:
            for b in refs[k].get("analysis",[]):
                if b.get("mid"):
                    quotes[(k,b["mid"],b["part"])]=b
    keys = {k: digest(b["quote"]) for k, b in quotes.items() if len(b["quote"]) > 45 or b.get("mid")}
    byhash = {v: k for k, v in keys.items()}
    with closing(sqlite3.connect(STATE / "semantic-e5.sqlite")) as db:
        db.execute("pragma secure_delete=on")
        db.execute("create table if not exists embeddings(id text primary key,v blob)")
        stored = {
            k: np.frombuffer(v, dtype="float32")
            for k, v in db.execute("select id,v from embeddings")
        }
        pending = sorted(
            byhash.keys() - stored.keys(), key=lambda h: (not isinstance(byhash[h], tuple) and byhash[h] not in changed, h)
        )
        with db:
            for k in stored.keys() - byhash.keys():
                db.execute("delete from embeddings where id=?", (k,))
            added = 0
            start = time.monotonic()
            for h, v in zip(
                pending,
                encode(
                    [
                        "passage: " + quotes[byhash[h]]["quote"][:380]
                        for h in pending[:limit]
                    ]
                ),
            ):
                db.execute(
                    "insert or replace into embeddings values (?,?)", (h, v.tobytes())
                )
                stored[h] = v
                added += 1
                if time.monotonic() - start > 15:
                    break
    ids = [k for k in keys if k in refs and keys[k] in stored]
    if not ids:
        return [], len(pending) - added
    matrix = np.stack([stored[keys[k]] for k in ids])
    vocab = {
        k: {w for w in tokens(quotes[k]["quote"]) if len(w) >= 5 and w.isalpha()}
        for k in ids
    }
    freq = Counter(t for ws in vocab.values() for t in ws)
    seen = set()
    out = []
    for k in sorted(changed & set(ids)):
        sims = matrix @ stored[keys[k]]
        for i in np.argsort(-sims)[:12]:
            b = ids[i]
            if sims[i] < 0.86:
                break
            if keys[k] == keys[b] or frozenset((k, b)) in seen:
                continue
            if refs[k].get("native", refs[k]["uid"]) == refs[b].get(
                "native", refs[b]["uid"]
            ):
                continue
            words = sorted(
                (w for w in vocab[k] & vocab[b] if freq[w] <= max(5, len(ids) * 0.035)),
                key=lambda w: (freq[w], w),
            )
            words = [
                w
                for w in words
                if w
                not in set(
                    "omitido protegido otimo nessa antes depois ainda entao continuar pronto revisei segunda rodada forma agora ponta versao arquivo pasta mesmo quero sobre resultado acertos analise fizemos todos itens demais primeiro revisar preciso vamos outra entre apenas pelos dessa dados fazer novo proposta".split()
                )
            ]
            concepts = sorted(
                set(tags(quotes[k]["quote"])) & set(tags(quotes[b]["quote"]))
            )
            if concepts:
                words = concepts
            elif len(words) < 2 and not set(words).intersection(
                {
                    "orgmap",
                    "circle",
                    "graphiti",
                    "supabase",
                    "hermes",
                    "kalimba",
                    "cardus",
                    "worktree",
                    "github",
                    "postgresql",
                    "opencode",
                    "shadcn",
                    "codex",
                }
            ):
                continue
            if sims[i] < 0.88:
                continue
            out.append(
                dict(
                    a=k,
                    b=b,
                    label="Afinidade · " + " e ".join(words[:2]),
                    question="Semelhança sugerida pelo modelo local E5. Compare as duas mensagens.",
                    reviewed=False,
                    evidence=[
                        dict(
                            text=quotes[j]["quote"],
                            role=quotes[j]["role"],
                            ordinal=quotes[j]["ordinal"],
                        )
                        for j in (k, b)
                    ],
                )
            )
            seen.add(frozenset((k, b)))
            break
    return out, len(pending) - added
