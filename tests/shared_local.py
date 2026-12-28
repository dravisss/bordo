"""Read-only Mac checks. No prompt or transcript logging."""
import sys, os
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/runtime"))
from shared_memory import answer

project = "bordo-next-63a3b0"


def call(op, **params):
    r = answer(dict({"projects": [project], "operation": op}, **params))
    assert r["schema"] == "result.v1"
    print(op, len(r["records"]), r["gaps"], flush=True)
    return r["records"]


if __name__ == "__main__":
    assert call("resolve_project", path=str(Path.cwd()))[0]["projectId"] == project
    assert call("get_briefing")
    call("memory_health")
    call("get_handoff")
    for op in ["semantic_search", "find_previous_attempts", "find_similar_work"]:
        found = call(
            op, query="orquestração" if op == "find_previous_attempts" else "Graphiti"
        )
        assert found
        if op == "semantic_search":
            sid = found[0]["sessionId"]
            assert call("get_thread", session_id=sid)
            assert call("get_thread_summary", session_id=sid)
    for op in ("get_connections", "get_impact"):
        links = call(op, projects=[project, "orgmap-3b2595"])
        assert links
        assert all(r.get("targetProjectId") in (project, "orgmap-3b2595") for r in links)
