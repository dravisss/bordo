"""Explicit opt-in only. Empty Hermes profile, synthetic coding project, subscription checks."""

import json, os, sys, subprocess, tempfile, shutil, contextlib
from pathlib import Path
import httpx

if sys.argv[1:] != ["--subscription-only"]:
    raise SystemExit("Requires --subscription-only")
home = Path.home()
hermes = home / ".hermes/hermes-agent"
sys.path.insert(0, str(hermes))
with contextlib.redirect_stdout(open(os.devnull, "w")):
    from hermes_cli.runtime_provider import resolve_runtime_provider

    d = resolve_runtime_provider(
        requested="opencode-go", target_model="deepseek-v4.1-flash"
    )
assert d["provider"] == "opencode-go" and d["base_url"].rstrip("/") in [
    "https://opencode.ai/zen/go/v1",
    "https://opencode.ai/inference/go/v1",
]


def quota():
    r = httpx.get(
        "https://opencode.ai/inference/go/v1/usage",
        headers={"Authorization": "Bearer " + d["api_key"]},
        timeout=15,
    )
    r.raise_for_status()
    return [r.json()["usage"][k]["percent"] for k in ("rolling", "weekly", "monthly")]


before = quota()
assert max(before) <= 92
runtime = Path(__file__).resolve().parents[1] / "packages/runtime"
with tempfile.TemporaryDirectory(prefix="bordo-synthetic-") as root:
    p = Path(root)
    (p / ".hermes").mkdir()
    (p / ".hermes/hermes-agent").symlink_to(hermes, target_is_directory=True)
    state = p / "Library/Application Support/BordoNext/intelligence"
    state.mkdir(parents=True)
    (state / "env").symlink_to(
        home / "Library/Application Support/BordoNext/intelligence/env",
        target_is_directory=True,
    )
    for f in runtime.glob("*.py"):
        if f.name != "bordo_adapter.py":
            shutil.copy(f, p / f.name)
    (p / "bordo_adapter.py").write_text("""def load_dataset():
 return dict(projects=[dict(id='demo',name='Demonstração',root='/demo',private=False)],
 tasks=[dict(id='demo-task',projectId='demo',title='Corrigir compilação',status='open',updatedAt='2025-09-04T10:00:00Z')],
 sessions=[],memoryEdges=[],memoryFacts=[],deliverables=[],environment=dict(worktrees=[]),skills=[])
""")
    env = dict(
        HERMES_DISABLE_LAZY_INSTALLS="1",
        HOME=str(p),
        PATH="/opt/homebrew/bin:/usr/bin:/bin",
        HERMES_HOME=str(p / ".hermes"),
        OPENCODE_GO_API_KEY=d["api_key"],
        LANG="en_US.UTF-8",
        GRAPHITI_TELEMETRY_ENABLED="false",
    )
    payload = dict(
        model="deepseek-v4.1-flash",
        access="context",
        projectIds=["demo"],
        stream=True,
        text='No projeto sintético demo, chame uma vez bordo_memoria_temporal com operation get_project_history e projects ["demo"]. Que dia e mês têm o registro da tarefa técnica? Responda somente DD/MM sem outras chamadas.',
    )
    # Real SDK with only the Go credential. No user files, persistent conversations or additional providers.
    r = subprocess.run(
        [hermes / "venv/bin/python", "-I", "-B", p / "hermes_local.py"],
        env=env,
        cwd=p,
        input=json.dumps(payload),
        text=True,
        capture_output=True,
        timeout=130,
    )
    packets = [json.loads(x) for x in r.stdout.splitlines() if x.startswith("{")]
    calls = [x["called"] for x in packets if "called" in x]
    final = packets[-1] if packets else {}
    print(
        "provider",
        d["provider"],
        "model",
        payload["model"],
        "result",
        r.returncode,
        "calls",
        calls,
        "stream",
        any("delta" in x for x in packets),
        "date",
        "04/09" in final.get("text", ""),
    )
    if r.returncode:
        print(
            [s.partition(":")[0] for s in r.stderr.splitlines() if "Error:" in s][-3:]
        )
    assert (
        not r.returncode
        and "bordo_memoria_temporal" in calls
        and "04/09" in final["text"]
    )
    print("allowance_percent", before, quota())
