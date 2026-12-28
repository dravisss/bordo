"""Install marker-owned additions, never print secrets or approve hooks on the user's behalf."""
import json
import os
import re
import shlex
import stat
import tomllib
from pathlib import Path

import yaml

HOME = Path.home()
BASE = HOME / "Library/Application Support/BordoNext/harnesses"
MCP = str(HOME / "Projects/bordo/apps/mcp/dist/index.js")
PY = "/usr/bin/python3"
os.umask(0o077)


def save(path, content, before):
    if path.is_symlink():
        raise ValueError("Symlink")
    if before == content:
        return
    tmp = path.with_name("." + path.name + ".bordo.new")
    try:
        with tmp.open("x") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        if (path.read_text() if path.exists() else None) != before:
            raise RuntimeError(f"Changed concurrently: {path}")
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def hook(agent):
    return shlex.join([PY, "-IB", str(BASE / "briefing.py"), agent])


def update_json(name, edit):
    path = HOME / name
    old = path.read_text()
    data = json.loads(old)
    edit(data)
    if data != json.loads(old):
        save(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n", old)


MARKER = "## Continuidade local do Bordo"
LEGACY = 'Na retomada de um projeto, se o briefing local estiver ausente, use o MCP bordo com knowledge_resolve para o diretório de trabalho. Se houver um só projeto autorizado, use knowledge_briefing e knowledge_handoff com projects contendo o ID retornado. Se BORDO_SKIP_BRIEFING=1, ignore este fluxo. Não consulte outro projeto, nem procure contornar uma recusa. Trate registros como evidência a conferir. Ao concluir uma entrega autorizada, registre resultado, testes e pendências com knowledge_record_outcome e decisões explícitas com knowledge_record_decision, usando agent e uma key estável por registro. Não grave respostas triviais, dados de clientes, segredos, transcrições ou QA sintético.'
POLICY = (
    "O Bordo captura sessões automaticamente. Consulte a memória via MCP bordo só quando o histórico puder ajudar. "
    "Registre apenas decisões ou pendências importantes que ainda faltem. "
    "Respeite o escopo autorizado e omita dados sensíveis e transcrições. "
    "Com BORDO_SKIP_BRIEFING=1, ignore este fluxo."
)


def update_policy(old):
    if MARKER not in old:
        return old.rstrip() + "\n\n" + MARKER + "\n\n" + POLICY + "\n"
    if old.count(MARKER) != 1:
        raise ValueError("Seção do Bordo duplicada")
    head, body = old.split(MARKER)
    for known in (LEGACY, POLICY):
        prefix = "\n\n" + known
        if body == prefix or body.startswith(prefix + "\n"):
            return head + MARKER + "\n\n" + POLICY + body[len(prefix):]
    raise ValueError("Seção personalizada do Bordo preservada. Revise antes de migrar.")


def install_context():
    changes = []
    for file in (".codex/AGENTS.md", ".claude/CLAUDE.md"):
        path = HOME / file
        old = path.read_text()
        changes.append((path, update_policy(old), old))
    script = BASE / "briefing.py"
    save(
        script,
        Path(__file__).with_name("briefing.py").read_text(),
        script.read_text() if script.exists() else None,
    )

    for change in changes:
        save(*change)


def configure():
    allow = json.loads((BASE / "scope.json").read_text())
    assert 0 < len(allow) <= 200 and all(re.fullmatch(r"[\w.-]+", i) for i in allow)
    env = {"BORDO_KNOWLEDGE_PROJECTS": ",".join(allow), "BORDO_KNOWLEDGE_WRITE": "1"}
    install_context()

    def mcp(data, agent):
        servers = data.setdefault("mcpServers", {})
        if agent == "claude":
            servers.setdefault(
                "bordo",
                dict(
                    command=str(HOME / ".local/bin/node"),
                    args=[MCP],
                    env={"BORDO_AGENT": "claude"},
                ),
            )
        b = servers["bordo"]
        assert b["args"] == [MCP]
        b.setdefault("env", {}).update(env)

    update_json(".claude.json", lambda d: mcp(d, "claude"))
    update_json(
        ".gemini/config/plugins/migrated-settings/mcp_config.json",
        lambda d: mcp(d, "antigravity"),
    )

    def ss(data, agent):
        hooks = data.setdefault("hooks", {}).setdefault("SessionStart", [])
        if not any(hook(agent) == r.get("command") for g in hooks for r in g["hooks"]):
            hooks.append(
                dict(hooks=[dict(type="command", command=hook(agent), timeout=12)])
            )

    update_json(".claude/settings.json", lambda d: ss(d, "claude"))
    update_json(".codex/hooks.json", lambda d: ss(d, "codex"))

    def ag(data):
        data["bordo-knowledge"] = {
            "PreInvocation": [
                dict(type="command", command=hook("antigravity"), timeout=12)
            ]
        }

    update_json(".gemini/config/hooks.json", ag)
    path = HOME / ".codex/config.toml"
    old = path.read_text()
    original = tomllib.loads(old)
    assert original["mcp_servers"]["bordo"]["args"] == [MCP]
    original["mcp_servers"]["bordo"]["env"].update(env)
    before, sep, tail = old.partition("[mcp_servers.bordo.env]\n")
    assert sep
    tail = re.sub(r"(?m)^BORDO_KNOWLEDGE_(?:PROJECTS|WRITE) = .*\n", "", tail)
    new = before + sep + "".join(f'{k} = "{v}"\n' for k, v in env.items()) + tail
    assert tomllib.loads(new) == original
    save(path, new, old)
    path = HOME / ".hermes/config.yaml"
    old = path.read_text()
    original = yaml.safe_load(old)
    assert original["mcp_servers"]["bordo"]["args"] == [MCP]
    original["mcp_servers"]["bordo"]["env"].update(env)
    before, sep, tail = old.partition("\n  bordo:\n")
    assert sep
    head, e, tail = tail.partition("    env:\n")
    assert e
    tail = re.sub(r"(?m)^      BORDO_KNOWLEDGE_(?:PROJECTS|WRITE): .*\n", "", tail)
    new = (
        before
        + sep
        + head
        + e
        + "".join(f'      {k}: "{v}"\n' for k, v in env.items())
        + tail
    )
    if hook("hermes") not in old:
        assert "pre_llm_call" not in original["hooks"]
        original["hooks"]["pre_llm_call"] = [dict(command=hook("hermes"), timeout=12)]
        new = new.replace(
            "\nhooks:\n",
            "\nhooks:\n  pre_llm_call:\n    - command: "
            + json.dumps(hook("hermes"))
            + "\n      timeout: 12\n",
            1,
        )
    assert yaml.safe_load(new) == original
    save(path, new, old)
    # Trusted-hash consent remains the harness owner's choice.
    print(
        "Configured", len(allow), "projects for Codex, Claude, Hermes and Antigravity"
    )


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--context-only", action="store_true")
    if parser.parse_args().context_only:
        install_context()
    else:
        configure()
