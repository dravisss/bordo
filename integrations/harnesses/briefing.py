"""First-turn, metadata-only context. Never forward task text or a transcript to a model."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

HOME = Path.home()
ROOT = HOME / "Library/Application Support/BordoNext/harnesses"
NODE = HOME / ".local/bin/node"
CLI = HOME / "Projects/bordo/apps/cli/dist/index.js"
SAFE = re.compile(r"^[\w.:-]{1,180}$")


def call(ids, *args):
    env = dict(
        HOME=str(HOME),
        PATH="/usr/bin:/bin:/opt/homebrew/bin",
        BORDO_KNOWLEDGE_PROJECTS=",".join(ids),
        LANG="en_US.UTF-8",
    )
    result = subprocess.run(
        [str(NODE), str(CLI), "knowledge", *args, "--json"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env=env,
        timeout=5,
        check=True,
    )
    data = json.loads(result.stdout)
    return data.get("records", [])


def context(agent, event):
    if os.getenv("BORDO_SKIP_BRIEFING") == "1":
        return {}
    if agent == "hermes":
        extra = event.get("extra", {})
        if not extra.get("is_first_turn") or extra.get("platform") not in (
            "cli",
            "local",
            "desktop",
            "tui",
        ):
            return {}
    if agent == "antigravity" and (
        event.get("invocationNum") != 0 or len(event.get("workspacePaths", [])) > 1
    ):
        return {}
    cwd = event.get("cwd")
    if not cwd or not Path(cwd).is_absolute():
        return {}
    cwd = Path(cwd).resolve()
    if cwd in (HOME, Path("/")):
        return {}
    if cwd == HOME / "Apps/Bordo":
        cwd = cwd / "bordo-next"
    ids = json.loads((ROOT / "scope.json").read_text())
    allowed = os.getenv("BORDO_KNOWLEDGE_PROJECTS")
    if allowed is not None:
        ids = [k for k in ids if k in allowed.split(",")]
    if not ids:
        return {}
    projects = call(ids, "resolve", "--path", str(cwd))
    if len(projects) != 1:
        return {}
    pid = projects[0]["projectId"]
    if pid not in ids or not SAFE.fullmatch(pid):
        return {}
    server = "migrated-settings_bordo" if agent == "antigravity" else "bordo"
    text = f"Bordo · projeto {pid} (MCP {server})."
    if agent in ("hermes", "antigravity"):
        text += (
            " A captura de sessões é automática. Consulte o histórico só se ajudar."
            " Registre apenas decisões ou pendências importantes que ainda faltem."
            " Respeite o escopo autorizado e omita dados sensíveis e transcrições."
        )
    if agent == "hermes":
        return {"context": text}
    if agent == "antigravity":
        return {"injectSteps": [{"systemMessage": {"systemMessage": text}}]}
    return {
        "hookSpecificOutput": {
            "hookEventName": "SessionStart",
            "additionalContext": text,
        }
    }


if __name__ == "__main__":
    try:
        args = json.loads(sys.stdin.buffer.read(2_000_000))
        payload = context(sys.argv[1], args)
    except Exception:
        payload = {}
    print(json.dumps(payload, ensure_ascii=False))
