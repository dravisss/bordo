"""Read only visible external messages from a linked Codex rollout."""
import json
from pathlib import Path
from catalogo_sql import query
from fontes import clean

def events(stream, since):
    external = False
    for line in stream:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        p = row.get('payload') or {}
        if row.get('type') == 'event_msg' and p.get('type') == 'task_started':
            external = False
        if row.get('type') != 'response_item' or p.get('type') != 'message':
            continue
        role = p.get('role')
        if role not in ('user','assistant') or p.get('phase') == 'commentary':
            continue
        body = '\n'.join(t.get('text','') for t in p.get('content',[])
                         if t.get('type') in ('input_text','output_text')).strip()
        if not body:
            continue
        if role == 'user':
            if body.startswith(('# AGENTS.md','<environment_context>','<permissions instructions>',
                                '<turn_aborted>','<skill>','<system-reminder>','<task-notification>')):
                continue
            external = not (body.startswith(('O Bordo medeia consultas','Resultado local de bordo_'))
                            or ('Referências locais e respostas anteriores' in body and 'Pedido atual:' in body))
        stamp = row.get('timestamp','')
        if not external or stamp <= since:
            continue
        if role == 'assistant' and body.startswith('BORDO_TOOL '):
            body = 'O Codex pediu uma consulta ao Bordo fora do aplicativo. A consulta não foi executada. Retome o pedido pelo Bordo quando a sessão estiver livre.'
        yield dict(role=role, text=clean(body.split('<oai-mem')[0]), createdAt=stamp)

def owner(uid):
    import subprocess, uuid
    if str(uuid.UUID(uid)) != uid:
        return False
    lock = Path.home()/'.codex/thread-writer-locks'/(uid+'.lock')
    if not lock.is_file():
        return False
    result = subprocess.run(['/usr/sbin/lsof','-t',str(lock)],capture_output=True,timeout=3)
    return bool(result.stdout.strip())

def waiting(uid):
    rows = query(Path.home()/'.codex/queue_1.sqlite',
                 'select count(*) from queued_items where thread_id=?',(uid,))
    return rows[0][0] if rows else 0

def submit(uid, text):
    if not owner(uid) or waiting(uid):
        return dict(ok=False)
    result = enqueue(uid, text)
    return dict(ok=bool(result.get('queuedSubmission',{}).get('id')))

def snapshot(uid, since, revision):
    home = Path.home()/'.codex'
    rows = query(home/'state_5.sqlite','select rollout_path from threads where id=?',(uid,))
    if not rows:
        return None
    path = Path(rows[0][0]).resolve()
    if home/'sessions' not in path.parents or not path.is_file():
        return None
    stat = path.stat()
    shared, queued = owner(uid), waiting(uid)
    version = f'{stat.st_ino}-{stat.st_size}-{stat.st_mtime_ns}-{shared}-{queued}'
    if version == revision:
        return None
    with path.open('rb') as stream:
        stream.seek(max(0,stat.st_size-5000000))
        return dict(revision=version, shared=shared, queued=queued, messages=list(events(stream,since)))

def enqueue(uid, text):
    import uuid
    from turn import client, bin
    if not isinstance(text,str) or not 0 < len(text.strip()) <= 50000:
        raise ValueError('invalid message')
    with client([str(bin/'codex'),'app-server'],str(Path.home())) as proc:
        def send(method, params, serial=None):
            msg = dict(method=method,params=params)
            if serial is not None:
                msg['id'] = serial
            print(json.dumps(msg),file=proc.stdin,flush=True)
        send('initialize',dict(clientInfo=dict(name='bordo',version='3'),
                               capabilities=dict(experimentalApi=True)),1)
        for line in proc.stdout:
            event = json.loads(line)
            if event.get('error'):
                raise RuntimeError('queue rejected')
            if event.get('id') == 1:
                send('initialized',{})
                send('thread/queue/add',dict(threadId=uid,clientUserMessageId=str(uuid.uuid4()),
                     input=[dict(type='text',text=text)]),2)
            elif event.get('id') == 2:
                return event['result']
    raise RuntimeError('queue unavailable')

