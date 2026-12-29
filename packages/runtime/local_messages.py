"""Read a bounded window after the caller has verified the source."""
from fontes import H, P, clean, re, json
from catalogo_sql import query as read


def messages(tool, uid, s=None, local_history=True):
    s = s or {}
    msgs = []

    def append(role, body):
        if (
            role not in ("assistant", "user")
            or not isinstance(body, str)
            or not body.strip()
        ):
            return
        if body.startswith(
            (
                "<environment_context>",
                "<external_codex_apps_open",
                "<hook_prompt",
                "<subagent_notification",
                "<openbot-dev",
                "<turn_aborted>",
                "# AGENTS.md",
                "<permissions instructions>",
                "<skill>",
                "<system-reminder>",
                "<local-command",
                "<command-name>",
                "<task-notification>",
            )
        ):
            return
        msgs.append([role, clean(body.split("<oai-mem")[0])[:6500]])

    if tool == "Pi":
        from pi_sessions import history
        for _,_,role,text in history(uid)[-64:]:
            append(role,text)
        return msgs
    if tool in ("Codex", "Claude"):
        if tool == "Codex":
            f = P(
                read(
                    H / ".codex/state_5.sqlite",
                    "select rollout_path from threads where id=?",
                    (uid,),
                )[0][0]
            )
            assert str(f.resolve()).startswith(str(H / ".codex/sessions") + "/")
        else:
            if not re.fullmatch("[a-fA-F0-9-]+", uid):
                return []
            base = H / ".claude/projects"
            folder = s.get("logFolder", "")
            f = (
                base / folder / (uid + ".jsonl")
                if folder and P(folder).name == folder
                else None
            )
            if not f or not f.is_file():
                f = next(base.glob("*/" + uid + ".jsonl"), None)
            if not f or not str(f.resolve()).startswith(str(base) + "/"):
                return []
        from knowledge_lines import open_history

        with open_history(f, tool) as z:
            z.seek(max(0, z.seek(0, 2) - 5000000))
            from knowledge_lines import backwards

            for l in backwards(z) if local_history else z:
                if local_history and len(msgs) >= 64:
                    break
                try:
                    x = json.loads(l)
                    if tool == "Codex":
                        if x.get("type") != "response_item":
                            continue
                        r = x["payload"]
                        if r.get("type") != "message" or r.get("phase") == "commentary":
                            continue
                    else:
                        if x.get("isMeta") or x.get("type") not in (
                            "user",
                            "assistant",
                        ):
                            continue
                        r = x.get("message", {})
                    c = r.get("content", "")
                    append(
                        r.get("role"),
                        c
                        if isinstance(c, str)
                        else "\n".join(
                            t.get("text", "")
                            for t in c
                            if t.get("type") in ("input_text", "output_text", "text")
                        ),
                    )
                except (ValueError, KeyError, TypeError):
                    pass
    elif tool == "Hermes":
        profile, sid = uid.split("/", 1)
        f = (
            H / ".hermes" if profile == ".hermes" else H / ".hermes/profiles" / profile
        ) / "state.db"
        for role, content in reversed(
            read(
                f,
                "select role,content from messages where session_id=? and role in ('user','assistant') order by id desc limit 42",
                (sid,),
            )
        ):
            append(role, content)
    elif tool == "Antigravity":
        for f in H.glob(".gemini/antigravity*/conversation_summaries.db"):
            r = read(
                f,
                "select preview from conversation_summaries where conversation_id=?",
                (uid,),
            )
            if r and r[0][0]:
                msgs.append(["preview", clean(r[0][0])[:3000]])
                break
    return list(reversed(msgs)) if local_history else msgs[-32:]
