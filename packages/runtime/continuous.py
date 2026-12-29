"""Local checkpoints. Persist only scrubbed passages, never provider payloads or tool results."""
import json, re, sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from knowledge import digest, scrub
from knowledge_topics import tags
from identity_sources import SENSITIVE
from catalogo_sql import query
from shared_memory import SECRET

HOME = Path.home()


def iso(stamp):
    return datetime.fromtimestamp(stamp, timezone.utc).isoformat()


def timestamp(value):
    if isinstance(value, (float, int)):
        return float(value)
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def decode(line, tool):
    x = json.loads(line)
    if tool == "Codex":
        if x.get("type") != "response_item":
            return
        r = x["payload"]
        if r.get("type") != "message" or r.get("phase") in ("analysis", "commentary"):
            return
    else:
        if x.get("isMeta") or x.get("type") not in ("user", "assistant"):
            return
        r = x["message"]
    if r.get("role") not in ("user", "assistant"):
        return
    content = r.get("content", "")
    if isinstance(content, list):
        content = "\n".join(
            t["text"]
            for t in content
            if isinstance(t, dict)
            and t.get("type") in ("text", "input_text", "output_text")
            and isinstance(t.get("text"), str)
        )
    if not isinstance(content, str) or not content.strip():
        return
    return timestamp(x["timestamp"]), r["role"], content


def history_path(tool, sid):
    if tool == "Codex":
        rows = query(
            HOME / ".codex/state_5.sqlite",
            "select rollout_path from threads where id=? and archived=0",
            (sid,),
        )
        if not rows or not rows[0][0]:
            return
        root = HOME / ".codex/sessions"
        p = Path(rows[0][0])
    else:
        if not re.fullmatch("[a-fA-F0-9-]+", sid):
            return
        root = HOME / ".claude/projects"
        paths = list(root.glob("*/" + sid + ".jsonl"))
        if len(paths) != 1:
            return
        p = paths[0]
    if p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root):
        return p


def start_offset(f, since):
    # Locate the first recent record even if a long turn produced >64 messages.
    end = f.seek(0, 2)
    while end:
        pos = max(0, end - 262144)
        f.seek(pos)
        lines = f.read(end - pos).splitlines(keepends=True)
        for line in reversed(lines[1:]):
            end -= len(line)
            match = re.search(rb'"timestamp"\s*:\s*"([^"]+)"', line[:150])
            if match:
                try:
                    if timestamp(match[1].decode()) < since:
                        return end + len(line)
                except ValueError:
                    pass
        end = pos + len(lines[0]) if len(lines) > 1 and pos else pos
    return 0


def from_file(path, tool, cursor, since, limit=160):
    items = []
    with path.open("rb") as f:
        stat = path.stat()
        offset = cursor.get("offset", 0)
        reset = cursor.get("inode") != stat.st_ino or offset > stat.st_size
        if not reset:
            f.seek(max(0, offset - 128))
            reset = digest(f.read(min(offset, 128)).hex()) != cursor.get("tail")
        if reset:
            offset = start_offset(f, since)
        f.seek(offset)
        stop = offset + 16 * 1024 * 1024
        more = False
        while f.tell() < stat.st_size:
            line = f.readline()
            if not line.endswith(b"\n"):
                more = True
                break
            offset = f.tell()
            if b'"message"' in line:
                try:
                    item = decode(line, tool)
                except (KeyError, ValueError, TypeError, AttributeError):
                    item = None
                if item and item[0] >= since:
                    items.append((offset, *item))
            if len(items) >= limit or offset >= stop:
                more = offset < stat.st_size
                break
        f.seek(max(0, offset - 128))
        return (
            items,
            dict(
                inode=stat.st_ino,
                offset=offset,
                tail=digest(f.read(min(offset, 128)).hex()),
            ),
            more,
            reset,
        )


def delta(tool, sid, at, cursor, since):
    if tool in ("Codex", "Claude"):
        path = history_path(tool, sid)
        if not path:
            return [], cursor, False, False
        return from_file(path, tool, cursor, since)
    if tool == "Pi":
        from pi_sessions import delta as pi_delta
        return pi_delta(sid,cursor,since)
    if tool == "Hermes":
        profile, key = sid.split("/", 1)
        if not re.fullmatch(r"(?:\.hermes|[\w-]+)", profile):
            raise ValueError()
        root = HOME / ".hermes"
        db = (
            root if profile == ".hermes" else root / "profiles" / profile
        ) / "state.db"
        if not db.resolve().is_relative_to(root):
            raise ValueError()
        with closing(
            sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=1)
        ) as con:
            items = con.execute(
                "select id,timestamp,role,content from messages where session_id=? and id>? and timestamp>=? and role in ('user','assistant') order by id limit 161",
                (key, cursor.get("id", 0), since),
            ).fetchall()
        return (
            items[:160],
            dict(id=items[:160][-1][0]) if items else cursor,
            len(items) > 160,
            False,
        )
    from local_messages import messages

    preview = messages(tool, sid, local_history=False)
    h = digest(preview)
    if not preview or cursor.get("preview") == h:
        return [], cursor, False, False
    return [(h, timestamp(at), "preview", preview[0][1])], dict(preview=h), False, False


def passages(uid, items, ordinal):
    result = []
    for position, ts, role, body in items:
        if not isinstance(body, str) or body.lstrip().startswith(
            ("<", "# AGENTS", "{", "\x60\x60\x60")
        ):
            continue
        if SECRET.search(body) or SENSITIVE.search(body):
            continue
        text = scrub(body)
        if not text or "[protegido]" in text:
            continue
        from reflection_filters import private, bad, ban

        no_export = uid.startswith("pi:") or any(rx.search(body) for rx in (private, bad, ban))
        mid = digest(uid, position, role, ts, text)
        for i in range(0, len(text), 340):
            quote = text[i : i + 340]
            terms = tags(quote)
            result.append(
                dict(
                    mid=mid,
                    origin=position,
                    noExport=no_export,
                    part=i // 340,
                    ordinal=ordinal + 1,
                    at=iso(ts),
                    exactTime=role != "preview",
                    role=role,
                    quote=quote,
                    method="Prévia local" if role == "preview" else "Trecho local",
                    goal=quote[:165],
                    decision="",
                    issue="",
                    concepts=", ".join(terms),
                    tags=terms,
                )
            )
        ordinal += 1
    return result


def extend(uid, tool, sid, at, previous, since):
    items, cursor, more, reset = delta(tool, sid, at, previous.get("cursor", {}), since)
    prior = previous.get("analysis", [])
    if reset:
        prior = [b for b in prior if not b.get("mid")]
    new = passages(uid, items, max((b["ordinal"] for b in prior), default=0))
    if tool=="Pi":
        for b in new:b["noExport"]=True
    seen = {(b.get("mid"), b.get("part")) for b in prior}
    return prior + [b for b in new if (b["mid"], b["part"]) not in seen], cursor, more


def revalidate(entry, row):
    """Keep an earlier observation visible only if its source messages still match."""
    if entry.get("pid") != row["projectId"] or not entry.get("read"):
        return False
    tool, sid = row["source"], row["native"]
    if entry.get("native") != tool.lower() + ":" + sid or not entry.get("cursor"):
        return False
    blocks = [b for b in entry.get("analysis", []) if b.get("mid")]
    if not blocks:
        return False
    try:
        if tool == "Antigravity":
            from local_messages import messages

            if digest(messages(tool, sid, local_history=False)) != entry["cursor"].get(
                "preview"
            ):
                return False
            blocks = [
                b for b in blocks if b.get("origin") == entry["cursor"]["preview"]
            ]
        else:
            # Recheck the IDs against current source content. No new passages are
            # persisted or transmitted by a read. Bound work for long active sessions.
            since = min(timestamp(b["at"]) for b in blocks) - 1
            required = {b["mid"] for b in blocks}
            cursor = {}
            for _ in range(8):
                items, cursor, more, _ = delta(tool, sid, row["at"], cursor, since)
                required.difference_update(
                    b["mid"] for b in passages(row["sessionId"], items, 0)
                )
                if not required or not more:
                    break
            if required:
                return False
        if not blocks:
            return False
        entry.update(
            analysis=blocks,
            rev=row["revision"],
            terms=sorted({term for b in blocks for term in b["tags"]}),
            verifiedPrior=True,
        )
        return True
    except (ValueError, TypeError, OSError, sqlite3.Error, KeyError, IndexError):
        return False
