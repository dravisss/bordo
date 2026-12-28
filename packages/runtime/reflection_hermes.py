"""Single Hermes auxiliary inference. No agent tools, user prompt, fallback or provider retries."""
import sys, contextlib, json, os, uuid
from pathlib import Path

sys.path.insert(0, str(Path.home() / ".hermes/hermes-agent"))


def failure(kind, error, tb):
    print(
        json.dumps(
            {"error": kind.__name__ + "-" + str(getattr(error, "status_code", 0))}
        ),
        file=sys.__stdout__,
    )


sys.excepthook = failure
with contextlib.redirect_stdout(sys.stderr):
    from hermes_cli.runtime_provider import resolve_runtime_provider
    from agent.auxiliary_client import _create_openai_client
    import httpx

    model = "deepseek-v4.1-flash"
    d = resolve_runtime_provider(requested="opencode-go", target_model=model)
    if d["provider"] != "opencode-go" or d["base_url"].rstrip("/") not in (
        "https://opencode.ai/zen/go/v1",
        "https://opencode.ai/inference/go/v1",
    ):
        raise RuntimeError()
    url = "https://opencode.ai/inference/go/"
    http = httpx.Client(timeout=10, trust_env=False, follow_redirects=False)
    response = http.get(
        url + "v1/usage", headers={"Authorization": "Bearer " + d["api_key"]}
    )
    response.raise_for_status()
    quota = response.json()["usage"]
    if not all(
        quota[k]["status"] == "ok" and 0 <= quota[k]["percent"] < 95
        for k in ("rolling", "weekly", "monthly")
    ):
        print("quota", file=sys.__stdout__, flush=True)
        sys.exit(0)
    client = _create_openai_client(
        api_key=d["api_key"],
        base_url=url + "openai/v1",
        max_retries=0,
        timeout=35,
        http_client=http,
    )
    print("ready", file=sys.__stdout__, flush=True)
    raw_input = sys.stdin.read()
    if not raw_input:
        sys.exit(0)
    data = json.loads(raw_input)
    headers = {
        "User-Agent": "Bordo/53 agent-project-memory",
        "x-opencode-session": str(
            uuid.uuid5(uuid.NAMESPACE_URL, "bordo-analysis-" + data["key"])
        ),
    }
    raw = client.chat.completions.with_raw_response.create(
        model=model,
        temperature=0,
        max_tokens=min(800, data["cap"]),
        extra_headers=headers,
        messages=[
            dict(role="system", content=data["prompt"]),
            dict(role="user", content=data["text"]),
        ],
        response_format={"type": "json_object"},
        extra_body={"thinking": {"type": "disabled"}},
    )
    body = raw.http_response.json()
    usage = body["usage"]
    op = usage["opencode"]
    result = dict(
        allowance=op["allowance"],
        source=op["billing_source"],
        extra=usage["cost"],
        content=body["choices"][0]["message"]["content"],
    )
    print(json.dumps(result), file=sys.__stdout__)
