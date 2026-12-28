"""Exercise each configured stdio transport without contacting an inference provider."""
import json, os, subprocess, sys, tomllib
from pathlib import Path
import yaml

HOME = Path.home()
DIR = HOME / "Library/Application Support/BordoNext/harnesses"


def get(name):
    return json.loads((HOME / name).read_text())


def configs():
    return {
        "codex": tomllib.loads((HOME / ".codex/config.toml").read_text())[
            "mcp_servers"
        ]["bordo"],
        "claude": get(".claude.json")["mcpServers"]["bordo"],
        "hermes": yaml.safe_load((HOME / ".hermes/config.yaml").read_text())[
            "mcp_servers"
        ]["bordo"],
        "antigravity": get(".gemini/config/plugins/migrated-settings/mcp_config.json")[
            "mcpServers"
        ]["bordo"],
    }


def probe(agent, server, live=False):
    env = dict(server["env"], HOME=str(HOME), PATH="/usr/bin:/bin:/opt/homebrew/bin")
    scope = json.loads((DIR / "scope.json").read_text())
    assert env["BORDO_KNOWLEDGE_PROJECTS"].split(",") == scope
    assert env["BORDO_KNOWLEDGE_WRITE"] == "1"
    p = subprocess.Popen(
        [server["command"], *server["args"]],
        cwd=server.get("cwd", str(HOME)),
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    try:

        def call(method, params=None, seq=None):
            req = dict(jsonrpc="2.0", method=method, params=params or {})
            if seq:
                req["id"] = seq
            p.stdin.write(json.dumps(req) + "\n")
            p.stdin.flush()
            if seq:
                while True:
                    r = json.loads(p.stdout.readline())
                    if r.get("id") == seq:
                        return r

        r = call(
            "initialize",
            dict(
                protocolVersion="2025-03-26",
                capabilities={},
                clientInfo=dict(name="local-bordo-check", version="1"),
            ),
            1,
        )
        assert "result" in r
        call("notifications/initialized")
        tools = {t["name"] for t in call("tools/list", {}, 2)["result"]["tools"]}
        required = {
            "knowledge_" + n
            for n in "briefing resolve handoff connections semantic thread health record_decision record_outcome".split()
        }
        assert required <= tools
        denied = call(
            "tools/call",
            dict(name="knowledge_briefing", arguments={"projects": ["outside-denied"]}),
            3,
        )
        assert "error" in denied or denied.get("result", {}).get("isError")
        print(
            agent,
            sum(t.startswith("knowledge_") for t in tools),
            "knowledge tools",
            len(tools),
            "total. Scoped denial OK",
            flush=True,
        )
        if live:
            ok = call(
                "tools/call",
                dict(
                    name="knowledge_briefing",
                    arguments={"projects": ["bordo-next-63a3b0"], "limit": 3},
                ),
                4,
            )
            assert not ok.get("error") and not ok["result"].get("isError")
            data = ok["result"]["structuredContent"]["data"]
            assert data.get("records")
            print(agent, "briefing", len(data["records"]), "records", flush=True)
    finally:
        p.stdin.close()
        try:
            p.wait(timeout=5)
        except subprocess.TimeoutExpired:
            p.terminate()
            p.wait(timeout=3)


def hooks(live):
    for agent in configs():
        event = dict(
            cwd=str(HOME / "Apps/Bordo/bordo-next"),
            invocationNum=0,
            extra=dict(platform="cli", is_first_turn=True),
        )
        for run in [False, True] if live else [False]:
            env = dict(
                HOME=str(HOME),
                PATH="/usr/bin:/bin:/opt/homebrew/bin",
                BORDO_SKIP_BRIEFING="0" if run else "1",
            )
            p = subprocess.run(
                ["/usr/bin/python3", "-IB", str(DIR / "briefing.py"), agent],
                env=env,
                input=json.dumps(event),
                capture_output=True,
                text=True,
                check=True,
                timeout=12,
            )
            data = json.loads(p.stdout)
            if not run:
                assert data == {}
            else:
                assert "bordo-next-63a3b0" in p.stdout
                assert "knowledge_" not in p.stdout
                assert "Ao concluir" not in p.stdout
                assert ("captura de sessões" in json.dumps(data, ensure_ascii=False)) == (agent in ("hermes", "antigravity"))
            print(agent, "hook", "injected" if run else "skipped", flush=True)


if __name__ == "__main__":
    live = "--live" in sys.argv
    for agent, server in configs().items():
        probe(agent, server, live)
    hooks(live)
