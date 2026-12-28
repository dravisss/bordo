"""Descoberta local de skills autorizadas (Codex, Claude, Hermes, Antigravity).
Indexa apenas metadados (nome, origem, escopo, descrição curta, compatibilidade).
Instruções completas são lidas sob demanda e nunca expandidas em outro provedor sem compatibilidade.
"""
import hashlib
import json
import os
import re
import sys
from pathlib import Path

HOME = Path.home()
CATALOGS = [
    ("Codex", "local", HOME / ".codex/skills"),
    ("Claude", "local", HOME / ".claude/skills"),
    ("Hermes", "local", HOME / ".hermes/skills"),
    ("Compartilhada", "shared", HOME / ".agents/skills"),
    ("Antigravity", "local", HOME / ".gemini/skills"),
    ("Antigravity", "local", HOME / ".gemini/antigravity/skills"),
    ("Antigravity", "builtin", HOME / ".gemini/antigravity-cli/builtin/skills"),
]


def _parse_frontmatter(path: Path):
    name = path.parent.name
    desc = ""
    try:
        with path.open("r", encoding="utf-8", errors="replace") as fp:
            head = fp.read(2400)
        m = re.match(r"^---\s*\n([\s\S]*?)\n---", head)
        if m:
            block = m.group(1)
            nm = re.search(r"(?m)^name:\s*(.+?)\s*$", block)
            dm = re.search(r"(?m)^description:[ \t]*(.+?)[ \t]*$", block)
            if nm:
                name = nm.group(1).strip().strip("\"'")
            if dm:
                desc = dm.group(1).strip().strip("\"'")
                if re.fullmatch(r"[>|][+-]?", desc):
                    lines = []
                    for line in block[dm.end():].splitlines():
                        if line.strip() and not line[0].isspace():
                            break
                        if line.strip():
                            lines.append(line.strip())
                    desc = " ".join(lines)
        if not desc:
            for line in head.splitlines():
                s = line.strip()
                if s and not s.startswith(("#", "---")):
                    desc = s[:180]
                    break
    except OSError:
        pass
    return name[:80], desc[:220]


def sources(roots):
    for origin,scope,folder in CATALOGS:
        yield origin,scope,folder,""
    for root in roots:
        base=Path(root)
        if not base.is_absolute() or base == HOME or not base.is_relative_to(HOME) or not base.is_dir() or base.is_symlink():
            continue
        for tool,sub in (("Codex",".codex/skills"),("Claude",".claude/skills"),("Hermes",".hermes/skills"),("Antigravity",".agent/skills"),("Antigravity",".antigravity/skills"),("Antigravity",".gemini/skills"),("Compartilhada",".agents/skills"),("Compartilhada","skills")):
            folder=base/sub
            if folder.is_dir() and folder.resolve().is_relative_to(base.resolve()):
                yield tool,"project",folder,root


def discover(roots=(), *, include_global=True):
    items = []
    seen = set()
    for origin, scope, root, project_root in sources(roots):
        if (not include_global and not project_root) or not root.is_dir():
            continue
        try:
            root_real = root.resolve()
        except OSError:
            continue
        for skill_md in sorted(root.glob("**/SKILL.md")):
            try:
                real = skill_md.resolve()
                if not str(real).startswith(str(root_real) + "/"):
                    continue
                if len(real.relative_to(root_real).parts) > 4:
                    continue
            except (OSError, ValueError):
                continue
            key = str(real)
            if key in seen:
                continue
            seen.add(key)
            name, desc = _parse_frontmatter(real)
            ao_only = name.lower().startswith("ao-")
            harnesses = ["Codex", "Claude", "Hermes", "Antigravity"] if origin == "Compartilhada" else [origin]
            sid = origin.lower() + ":" + name + ":" + hashlib.sha256(key.encode()).hexdigest()[:8]
            items.append(
                dict(
                    id=sid,
                    name=name,
                    origin=origin,
                    scope=scope,
                    projectRoot=project_root,
                    description=desc or "Skill local autorizada.",
                    path=key,
                    harnesses=harnesses,
                    aoExclusive=ao_only,
                )
            )
    return items


def read_skill(req):
    path_str = req.get("path", "")
    target = req.get("targetClient", "")
    if not path_str:
        return dict(error="Caminho da skill ausente.")
    p = Path(path_str)
    try:
        real = p.resolve()
    except OSError:
        return dict(error="Arquivo de skill indisponível.")
    matched_origin = None
    roots=[]
    if req.get('projectRoot'):
        index=json.loads((HOME/"Library/Application Support/BordoEstudo3/acervo.json").read_text())
        roots=[p["root"] for p in index["projects"] if p["root"]==req["projectRoot"]]
    for origin, _scope, root, _project in sources(roots):
        try:
            rreal = root.resolve()
            if str(real).startswith(str(rreal) + "/") and real.name == "SKILL.md":
                matched_origin = origin
                break
        except OSError:
            continue
    if not matched_origin or not real.is_file():
        return dict(error="Skill fora dos catálogos autorizados.")
    if target:
        name, _ = _parse_frontmatter(real)
        if real != p or name.lower().startswith("ao-") or any(part.lower().startswith("ao-") for part in real.parts):
            return dict(error="Caminho alterado ou skill reservada.", incompatible=True)
        if req.get("projectRoot"):
            if _project != req['projectRoot']:
                return dict(error="A skill não pertence ao projeto indicado.", incompatible=True)
            from bordo_adapter import load_dataset
            active=next((project for project in load_dataset()['projects'] if project['root']==_project),None)
            if not active or active.get('private'):
                return dict(error="Projeto indisponível ou privado.", incompatible=True)
    if target and matched_origin != "Compartilhada" and target != matched_origin:
        return dict(
            error=f"Instruções de {matched_origin} não são expandidas automaticamente em {target}.",
            origin=matched_origin,
            incompatible=True,
        )
    text = real.read_text(encoding="utf-8", errors="replace")
    return dict(path=str(real), origin=matched_origin, content=text[:14000], truncated=len(text) > 14000)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        req = json.load(sys.stdin)
        if req.get("op") == "skillRead":
            print(json.dumps(read_skill(req), ensure_ascii=False))
        else:
            print(json.dumps(dict(skills=discover()), ensure_ascii=False))
    except Exception as exc:
        print(json.dumps(dict(error="Falha ao ler catálogo de skills · " + type(exc).__name__), ensure_ascii=False))
