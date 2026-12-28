"""Read local client catalogs without starting a conversation."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys

HOME = Path.home()
AGENT = HOME / ".hermes/hermes-agent"


def run(args, payload="", cwd=HOME):
    env = dict(os.environ, PATH=f"{HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")
    return subprocess.run(args, input=payload, cwd=cwd, text=True, env=env, timeout=15,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True).stdout


def read(agent):
    if agent == "Codex":
        data = json.loads((HOME / ".codex/models_cache.json").read_text())
        return [(m["slug"], m.get("display_name")) for m in data["models"]
                if m.get("visibility") == "list"]
    if agent == "Antigravity":
        lines = run(["agy", "models"]).splitlines()
        return [line.split("\t", 1) for line in lines if "\t" in line]
    if agent == "Hermes":
        code = ("import json,sys;sys.path.insert(0,'.');from hermes_cli.models import provider_model_ids;"
                "print(json.dumps(provider_model_ids('opencode-go')))")
        ids = json.loads(run([AGENT / "venv/bin/python", "-I", "-B", "-c", code], cwd=AGENT))
        return [(i, i) for i in ids if "embedding" not in i]
    if agent == "Claude":
        req = dict(type="control_request", request_id="catalog", request=dict(subtype="initialize"))
        lines = run(["claude", "-p", "--input-format", "stream-json", "--output-format",
                     "stream-json", "--verbose", "--no-session-persistence"], json.dumps(req)+"\n")
        for line in lines.splitlines():
            event = json.loads(line)
            if event.get("type") == "control_response" and event["response"]["request_id"] == "catalog":
                return [(m["value"], m["displayName"]) for m in event["response"]["response"]["models"]
                        if m["value"] != "default"]
    return []


def catalog(agent):
    rows = {}
    for key, label in read(agent):
        if re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}", key):
            rows[key] = dict(id=key, label=label or key)
    return list(rows.values())


if __name__ == "__main__":
    try:
        print(json.dumps(catalog(json.load(sys.stdin)["agent"])))
    except Exception:
        print("[]")
