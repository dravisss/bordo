"""One-file rehearsal. Project code, shell commands and hooks are never run."""
from __future__ import annotations

import ast
import hashlib
import json
import os
import re
import stat
import sys
import tempfile
from contextlib import ExitStack, contextmanager
from pathlib import Path

MAX_BYTES = 256 * 1024
EXTENSIONS = set(".json .md .txt .ts .tsx .js .jsx .mjs .py .css .html .swift .go .rs".split())
PROTECTED = re.compile(r"(?i)(?:secret|credential|passw(?:or)?d|senha|api[-_]?key|token|bearer\s+|private key|ghp_|sk-[a-zA-Z0-9]{15})")


class Refusal(Exception):
    pass


def require(ok, message="Confira o arquivo relativo e o critério de teste."):
    if not ok:
        raise Refusal(message)


def read_source(data, args):
    pid = args.get("projectId")
    projects = [p for p in data["projects"] if p["id"] == pid]
    require(len(projects) == 1)
    project = projects[0]
    require(not project.get("private") and project.get("status") != "archived" and project["root"].startswith("/"),
            "Projeto indisponível ou protegido.")
    if args.get("taskId") is not None:
        require(any(t["id"] == args["taskId"] and t.get("projectId") == pid for t in data["tasks"]),
                "A tarefa não pertence ao projeto.")
    root = Path(project["root"]).resolve(strict=True)
    name = args.get("path")
    require(root not in (Path.home(), Path("/")) and isinstance(name, str) and 0 < len(name) <= 450)
    parts = name.split("/")
    require(all(re.fullmatch(r"[\w -][\w. -]*", part) and part.lower() not in {"node_modules", "vendor"}
                for part in parts) and Path(name).suffix.lower() in EXTENSIONS and not PROTECTED.search(name))
    target = root.joinpath(*parts)
    for p in data["projects"]:
        if p["id"] == pid:
            continue
        for folder in [p["root"], *p.get("roots", [])]:
            if not folder.startswith("/"):
                continue
            other = Path(folder).resolve()
            if (root in other.parents or p.get("private")) and other in target.parents:
                raise Refusal("Há outro projeto neste caminho.")
    # Walk by descriptor. Neither a symlink swap nor a hardlink can redirect this read.
    with ExitStack() as stack:
        def opened(path, flags, parent=None):
            fd = os.open(path, flags | os.O_NOFOLLOW | os.O_RDONLY | os.O_NONBLOCK, dir_fd=parent)
            stack.callback(os.close, fd)
            return fd

        folder = opened(root, os.O_DIRECTORY)
        for part in parts[:-1]:
            folder = opened(part, os.O_DIRECTORY, folder)
        fd = opened(parts[-1], 0, folder)
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= MAX_BYTES)
        raw = os.read(fd, MAX_BYTES + 1)
        require(len(raw) == info.st_size and b"\0" not in raw)
        text = raw.decode("utf8")
        require(not PROTECTED.search(text), "Conteúdo potencialmente sensível. Inspeção interrompida.")
        return text


def criterion(args):
    check = args.get("check")
    require(type(check) is dict and set(check) <= {"kind", "pointer", "expected"})
    kind, expected = check.get("kind"), check.get("expected")
    if kind == "pythonSyntax":
        require(args["path"].endswith(".py") and len(check) == 1)
    else:
        require(kind in ("contains", "excludes", "jsonEquals") and isinstance(expected, str)
                and 0 < len(expected) <= 1000 and not PROTECTED.search(expected))
        if kind == "jsonEquals":
            pointer = check.get("pointer")
            require(args["path"].endswith(".json") and isinstance(pointer, str) and pointer.startswith("/")
                    and len(pointer) <= 256 and not re.search(r"~(?![01])", pointer))
        else:
            require("pointer" not in check)
    return check


def passed(text, check, path):
    kind = check["kind"]
    try:
        if path.endswith(".json"):
            value = json.loads(text)
        if path.endswith(".py"):
            ast.parse(text)
        if kind == "pythonSyntax":
            return True
        if kind == "jsonEquals":
            for token in check["pointer"][1:].split("/"):
                key = token.replace("~1", "/").replace("~0", "~")
                if isinstance(value, list) and re.fullmatch(r"0|[1-9][0-9]*", key):
                    value = value[int(key)]
                elif isinstance(value, dict):
                    value = value[key]
                else:
                    return False
            return (value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)) == check["expected"]
        return (check["expected"] in text) == (kind == "contains")
    except (ValueError, SyntaxError, KeyError, IndexError, RecursionError):
        return False


def git(root, *args):
    import subprocess
    try:
        return subprocess.run(['/usr/bin/git','--no-optional-locks','-c','core.hooksPath=/dev/null',
            '-c','core.fsmonitor=false','-c','core.untrackedCache=false','-c','gc.auto=0','-C',str(root),*args],
            env={'PATH':'/usr/bin:/bin','GIT_TERMINAL_PROMPT':'0','GIT_CONFIG_NOSYSTEM':'1',
                 'GIT_CONFIG_GLOBAL':'/dev/null','GIT_NO_LAZY_FETCH':'1'},
            timeout=3,capture_output=True,check=True,text=True).stdout.strip()
    except (OSError,subprocess.SubprocessError):
        raise Refusal('O Git não confirmou a operação. Confira a pasta e as worktrees no Ambiente.')


def git_base(root):
    require(root.is_absolute() and root.resolve()==root and (root/'.git').is_dir()
            and not (root/'.git').is_symlink() and (root/'.git').stat().st_uid==os.getuid(),
            'Selecione a pasta principal de um repositório Git local.')
    require(git(root,'rev-parse','--show-toplevel')==str(root))
    trees=git(root,'worktree','list','--porcelain','-z').split('\0')
    require([t for t in trees if t.startswith('worktree ')]==['worktree '+str(root)],
            'Já existe outra worktree. Preserve-a e use o teste em cópia.')
    head=git(root,'rev-parse','--verify','HEAD^{commit}')
    require(re.fullmatch('[0-9a-f]{40,64}',head),'Commit de origem indisponível.')
    return head


@contextmanager
def isolated_folder(root, head):
    # No checkout, filters, dependency installation, repository hooks or branch.
    # Only materialize the one authorized path, including its uncommitted bytes.
    import fcntl
    with tempfile.TemporaryDirectory(prefix="bordo-verificacao-") as temp, ExitStack() as stack:
        base=Path(temp).resolve()
        if not head:
            yield base
            return
        lock=os.open(root/'.git',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        stack.callback(os.close,lock)
        try:fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError:raise Refusal('Já há uma verificação nesta pasta.')
        require(git_base(root)==head,'O commit mudou. Reproduza novamente.')
        area=base/'trabalho'
        try:
            git(root,'worktree','add','--no-checkout','--detach',str(area),head)
            require(git(area,'rev-parse','--show-toplevel')==str(area)
                    and git(area,'rev-parse','HEAD')==head,'A worktree temporária não foi confirmada.')
            yield area
        finally:
            # The parent is private and generated inside this call. Never remove a pre-existing tree.
            if 'worktree '+str(area) in git(root,'worktree','list','--porcelain','-z').split('\0'):
                git(root,'worktree','remove','--force',str(area))
            require(not area.exists() and git_base(root)==head,'O Git mudou durante a verificação. Confira o Ambiente.')


def rehearse(action, args, data):
    require(action in ("reproduce", "verifyChange") and type(args) is dict)
    keys = {"projectId", "taskId", "path", "check", "worktree"}
    require(type(args.get("worktree",False)) is bool)
    require(set(args) <= (keys if action == "reproduce" else keys | {"before", "after", "baseHash"}))
    original = read_source(data, args)
    check = criterion(args)
    root=Path(next(p["root"] for p in data["projects"] if p["id"]==args["projectId"]))
    head=git_base(root) if args.get('worktree') else None
    evidence = json.dumps([str(root),head,args["projectId"], args.get("taskId"), args["path"], check, original], sort_keys=True)
    base = hashlib.sha256(evidence.encode()).hexdigest()
    result = dict(path=args["path"], baseHash=base, beforePassed=passed(original, check, args["path"]))
    if head:result.update(commit=head,isolation="worktree")
    if action == "reproduce":
        return result
    require(base == args.get("baseHash"), "O arquivo, o projeto ou o teste mudou. Reproduza novamente.")
    require(not result["beforePassed"], "O caso já passa no original. A mudança não foi ensaiada.")
    before, after = args.get("before"), args.get("after")
    require(all(isinstance(s, str) and len(s) <= 3000 and "\0" not in s and not PROTECTED.search(s)
                for s in (before, after)))
    require(before and before != after and original.find(before) >= 0 and original.find(before) == original.rfind(before),
            "O trecho deve identificar uma única ocorrência. Revise a proposta.")
    proposed = original.replace(before, after, 1)
    require(not PROTECTED.search(proposed))
    with isolated_folder(root,head) as tmp:
        copy = tmp / args["path"]
        copy.parent.mkdir(parents=True,exist_ok=True)
        require(copy.resolve()==copy and not copy.exists())
        copy.write_bytes(original.encode())
        require(copy.read_bytes() == original.encode())
        copy.write_bytes(proposed.encode())
        actual = copy.read_bytes().decode()
        require(actual == proposed)
        result["afterPassed"] = passed(actual, check, args["path"])
        result["candidateHash"] = hashlib.sha256(actual.encode()).hexdigest()
        result["line"] = original.count("\n", 0, original.index(before)) + 1
        require(read_source(data, args) == original, "O original mudou durante o teste. Reproduza novamente.")
    if head:result.update(cleaned=True,files=[args["path"]])
    return result


if __name__ == "__main__":
    try:
        from bordo_adapter import load_dataset
        request = json.load(sys.stdin)
        print(json.dumps(rehearse(request["action"], request["input"], load_dataset())))
    except Refusal as exc:
        print(json.dumps({"error": str(exc)}))
    except Exception:
        print(json.dumps({"error": "Não foi possível validar o arquivo ou o escopo. Confira o índice."}))
