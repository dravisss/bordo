"""Verify an existing handoff against each configured client. Never dump credentials or content."""
import json, sys, subprocess, select, hashlib
from check import configs, HOME


def request(agent, name, args):
    server = configs()[agent]
    env = dict(server["env"], HOME=str(HOME), PATH="/usr/bin:/bin:/opt/homebrew/bin")
    messages = [
        dict(
            jsonrpc="2.0",
            method="initialize",
            id=1,
            params=dict(
                protocolVersion="2025-03-26",
                capabilities={},
                clientInfo=dict(name=agent, version="1"),
            ),
        ),
        dict(jsonrpc="2.0", method="notifications/initialized", params={}),
        dict(
            jsonrpc="2.0",
            method="tools/call",
            id=2,
            params=dict(name="knowledge_" + name, arguments=args),
        ),
    ]
    with subprocess.Popen(
        [server["command"], *server["args"]],
        cwd=server.get("cwd", str(HOME)),
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    ) as p:
        try:
            for message in messages:
                p.stdin.write(json.dumps(message) + "\n")
                p.stdin.flush()
                if "id" not in message:
                    continue
                if not select.select([p.stdout], [], [], 95)[0]:
                    raise TimeoutError()
                data = json.loads(p.stdout.readline())
                if "error" in data or data["result"].get("isError"):
                    raise RuntimeError("Operação recusada ou indisponível.")
            return data["result"]["structuredContent"]["data"]
        finally:
            p.stdin.close()
            try:
                p.wait(timeout=4)
            except subprocess.TimeoutExpired:
                p.terminate()


if __name__ == "__main__":
    pid, key = sys.argv[1:]
    expected = None
    for agent in configs():
        r = request(agent, "handoff", dict(projects=[pid], key=key))
        assert len(r["records"]) == 1
        item = r["records"][0]
        assert item["projectId"] == pid and item["snippet"]
        proof = hashlib.sha256(item["snippet"].encode()).hexdigest()
        assert not expected or expected == (item["revision"], proof)
        expected = item["revision"], proof
        print(agent, item["kind"], item["revision"][:12], proof[:12], flush=True)
