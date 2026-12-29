"""O que cada agente está fazendo agora, para o Atlas.

Lê somente o TIPO e a HORA do último evento nos registros locais. Nunca devolve texto de conversa.
"""
import glob
import json
import os
import sqlite3
import time

HOME = os.path.expanduser('~')
DAY = 86400
TAIL = 400_000


def _tail(path, size=TAIL):
    """Eventos do arquivo, do mais novo para o mais antigo."""
    with open(path, 'rb') as f:
        total = os.path.getsize(path)
        f.seek(max(0, total - size))
        rows = f.read().split(b'\n')
    for row in reversed(rows[1:] if total > size else rows):
        try:
            event = json.loads(row)
        except ValueError:
            continue
        if isinstance(event, dict):
            yield event


def codex(event):
    payload = event.get('payload') if isinstance(event.get('payload'), dict) else {}
    kind = payload.get('type')
    if event.get('type') == 'event_msg':
        return {'task_complete': 'espera', 'turn_aborted': 'parou', 'task_started': 'pensa'}.get(kind)
    if event.get('type') != 'response_item' or not kind:
        return None
    if kind == 'reasoning' or kind.endswith('_output'):
        return 'pensa'
    if kind.endswith('_call'):
        return 'executa'
    return 'escreve' if kind == 'message' else None


def claude(event):
    message = event.get('message') if isinstance(event.get('message'), dict) else {}
    if event.get('type') == 'user':
        return 'pensa'
    if event.get('type') != 'assistant':
        return None
    content = message.get('content')
    tools = isinstance(content, list) and any(
        isinstance(part, dict) and part.get('type') == 'tool_use' for part in content)
    if message.get('stop_reason') == 'tool_use' or tools:
        return 'executa'
    return 'espera' if message.get('stop_reason') in ('end_turn', 'stop_sequence') else 'escreve'


def pi(event):
    message = event.get('message') if isinstance(event.get('message'), dict) else {}
    if event.get('type') != 'message':
        return None
    if message.get('role') != 'assistant':
        return 'pensa'
    return {'toolUse': 'executa', 'stop': 'espera'}.get(message.get('stopReason'), 'parou')


def _origin(path, tool):
    """Pasta de trabalho e se a sessão é de um subagente."""
    try:
        if tool == 'claude':
            return next((e['cwd'] for e in _tail(path) if e.get('cwd')), None), False
        with open(path, 'rb') as f:
            head = json.loads(f.readline())
        data = head.get('payload') if tool == 'codex' else head
        return data.get('cwd'), isinstance(data.get('source'), dict) and 'subagent' in data['source']
    except (OSError, ValueError, AttributeError):
        return None, False


def settle(state, idle):
    """Um turno sem sinal há tempo demais parou no meio; parado há horas, descansa."""
    if state in ('executa', 'pensa', 'escreve') and idle > (1200 if state == 'executa' else 360):
        state = 'parou'
    if not state or (state == 'parou' and idle > 3 * 3600):
        return 'descansa'
    return state


def agents(now=None, home=HOME):
    now = now or time.time()
    out = []

    def add(tool, uid, cwd, child, state, at):
        out.append(dict(tool=tool, id=uid, cwd=cwd, child=bool(child),
                        state=settle(state, now - at), at=int(at)))

    sources = (('codex', '/.codex/sessions/*/*/*/*.jsonl', codex),
               ('claude', '/.claude/projects/*/*.jsonl', claude),
               ('pi', '/.pi/agent/sessions/*/*.jsonl', pi))
    for tool, pattern, read in sources:
        for path in glob.iglob(home + pattern):
            try:
                at = os.path.getmtime(path)
                if now - at > DAY:
                    continue
                state = next((s for s in map(read, _tail(path)) if s), None)
            except OSError:
                continue
            cwd, child = _origin(path, tool)
            add(tool, os.path.basename(path)[:-6][-36:], cwd, child, state, at)
    try:
        db = sqlite3.connect(f'file:{home}/.hermes/state.db?mode=ro', uri=True, timeout=0.3)
        try:
            rows = db.execute(
                'select id, cwd, parent_session_id from sessions '
                'where coalesce(last_activity_at, started_at) > ? and not coalesce(hidden, 0)',
                (now - DAY,)).fetchall()
            for uid, cwd, parent in rows:
                last = db.execute(
                    'select role, finish_reason, tool_calls is not null and length(tool_calls) > 2, timestamp '
                    'from messages where session_id = ? order by id desc limit 1', (uid,)).fetchone()
                if not last:
                    continue
                role, finish, tools, at = last
                state = 'pensa' if role != 'assistant' else (
                    'executa' if tools or finish == 'tool_calls' else 'espera')
                add('hermes', uid, cwd, parent, state, at)
        finally:
            db.close()
    except sqlite3.Error:
        pass
    # No Antigravity só dá para saber se o arquivo da conversa mexeu.
    for path in glob.iglob(home + '/.gemini/antigravity*/conversations/*.db*'):
        try:
            at = os.path.getmtime(path)
        except OSError:
            continue
        if now - at < DAY:
            add('antigravity', os.path.basename(path).split('.')[0], None, False,
                'executa' if now - at < 120 else 'descansa', at)
    return dict(now=int(now), agents=out)
