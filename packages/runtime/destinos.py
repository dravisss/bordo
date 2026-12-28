"""Resolve a conversa sem enviar mensagens e sem registrar os dados do terminal."""
from pathlib import Path
import json
import errno
import os
import pty
import re
import select
import subprocess
import sys
import time

HOME = Path.home()
STORE = HOME / 'Library/Application Support/Claude/claude-code-sessions'
INDEX = HOME / 'Library/Application Support/BordoEstudo3/acervo.json'
CLI = HOME / '.local/bin/claude'
UUID = re.compile(r'[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}')
LOCAL = re.compile(r'local_[a-zA-Z0-9-]{1,64}')


def record(file):
    try:
        item = json.loads(file.read_bytes())
        return item if isinstance(item, dict) else {}
    except (ValueError, OSError):
        return {}


def mapped(sid, desktop='', since=0):
    """O índice pode estar desatualizado após importar uma sessão da CLI."""
    pattern = desktop if LOCAL.fullmatch(desktop) else 'local_*'
    found = []
    for f in STORE.glob('*/*/' + pattern + '.json'):
        try:
            if not LOCAL.fullmatch(f.stem) or f.stat().st_mtime < since or STORE not in f.resolve().parents:
                continue
            item = record(f)
            if item.get('sessionId') != f.stem or sid not in (item.get('cliSessionId'), f.stem):
                continue
            found.append((not bool(item.get('isArchived')), f.stat().st_mtime, f.stem))
        except OSError:
            continue
    if found:
        active, _, local = max(found)
        return {'desktop': local} if active else {'error': 'Desarquive esta conversa no Claude para abri-la. O histórico continua disponível no Bordo.'}


def directory(sid):
    base = HOME / '.claude/projects'
    for file in base.glob('*/' + sid + '.jsonl'):
        if base not in file.resolve().parents:
            continue
        with file.open('rb') as log:
            for _ in range(80):
                line = log.readline(250000)
                if not line:
                    break
                try:
                    entry = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(entry, dict) or entry.get('sessionId') != sid:
                    continue
                cwd = entry.get('cwd')
                if isinstance(cwd, str) and cwd.startswith('/'):
                    folder = Path(cwd)
                    if folder.is_dir() and folder.resolve() == folder and HOME in folder.parents:
                        return folder
    return None


def handoff(sid, cwd):
    """--desktop exige terminal. Nenhuma tecla, prompt, resposta ou autorização é enviada."""
    master, slave = pty.openpty()
    output = bytearray()
    try:
        with subprocess.Popen([str(CLI), '--desktop', '--resume', sid], cwd=cwd,
                              stdin=slave, stdout=slave, stderr=slave,
                              close_fds=True, start_new_session=True) as p:
            deadline = time.monotonic() + 30
            while p.poll() is None or select.select([master], [], [], 0)[0]:
                if time.monotonic() >= deadline:
                    if p.poll() is None:
                        p.terminate()
                        try:
                            p.wait(timeout=2)
                        except subprocess.TimeoutExpired:
                            p.kill()
                    return {'error': 'O Claude não respondeu à retomada. Confira se há uma solicitação no aplicativo.'}
                if select.select([master], [], [], .12)[0]:
                    try:
                        chunk = os.read(master, 4096)
                    except OSError as e:
                        if e.errno != errno.EIO:
                            raise
                        chunk = b''
                    if not chunk:
                        if p.poll() is not None:
                            break
                        time.sleep(.05)
                        continue
                    output.extend(chunk)
                    del output[:-8192]
            if p.returncode == 0:
                return {'handoff': True}
    finally:
        os.close(slave)
        os.close(master)
    message = output.lower()
    if b'another terminal' in message or b'in use' in message:
        return {'error': 'A conversa ainda está em uso no Claude Code. Use /desktop nessa sessão ou aguarde seu encerramento.'}
    if b'sign in' in message or b'auth login' in message:
        return {'error': 'O Claude Code requer login. Verifique a conexão nas Preferências.'}
    if b'no session' in message:
        return {'error': 'O Claude não encontrou a conversa na pasta original. Atualize o índice do Mac.'}
    return {'error': 'O Claude Code recusou a retomada. Confira a sessão, o login e a versão do cliente.'}


def origin(req):
    sid = req.get('id', '')
    if not isinstance(sid, str) or not (UUID.fullmatch(sid) or LOCAL.fullmatch(sid)):
        return {'error': 'Identificador de conversa inválido.'}
    tool = req.get('tool')
    row = next((s for s in record(INDEX).get('sessions', []) if s.get('tool') == tool and s.get('id') == sid), {})
    if tool == 'Antigravity':
        if not row.get('agDesktop'):
            return {'error': 'A busca do Antigravity Desktop não inclui esta sessão. Continue no Bordo ou atualize o índice do Mac.'}
        return {'desktop': sid}
    if tool != 'Claude':
        return {'error': 'Cliente desconhecido.'}
    local = row.get('desktop') or req.get('desktopId') or ''
    existing = mapped(sid, local)
    if existing:
        return existing
    if local or LOCAL.fullmatch(sid):
        return {'error': 'Esta conversa não está mais no catálogo do Claude. Atualize o índice do Mac.'}
    cwd = directory(sid)
    if not cwd:
        return {'error': 'A pasta original desta conversa não está disponível. Consulte o histórico no Bordo.'}
    started = time.time()
    result = handoff(sid, cwd)
    if result.get('handoff'):
        # Um mapeamento novo comprova a importação, mas não a janela em foco.
        for _ in range(10):
            new = mapped(sid, since=started - 1)
            if new:
                return {**new, **result}
            time.sleep(.45)
    return result


if __name__ == '__main__':
    try:
        print(json.dumps(origin(json.load(sys.stdin))))
    except (OSError, ValueError, TypeError, subprocess.SubprocessError):
        print(json.dumps({'error': 'Não foi possível consultar o cliente local. Confira a instalação e o índice.'}))
