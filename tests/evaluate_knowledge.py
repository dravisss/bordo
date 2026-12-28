"""Independent fixture replay. Inputs only, never read reference answers."""

from pathlib import Path
import sys, json, time, tempfile, shutil, os

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "packages/runtime"))
from knowledge_journal import Journal
from knowledge_queries import query
from knowledge import digest

BASE = ROOT.parent / "planejamento-inteligencia/avaliacao"
src = json.loads((BASE / "entrada.json").read_text())
allowed = {p["id"] for p in src["projects"]} - set(src["denied_projects"])
events = src["events"]
clock = time.perf_counter


def run_case(root, c, graph):
    j = Journal(root, allowed)
    req = c["request"]
    scopes = set(req["projects"]) & allowed
    steps = c["steps"]
    receipts = []
    operational = {}

    def ingest(stop=None):
        for e in events:
            j.append(e, stop["phase"] if stop and e["id"] == stop["after"] else None)

    def project():
        raw = j.events(scopes)
        if graph:
            selected = j.project(scopes)
            raw = [e for e in raw if e["id"] in selected]
        return raw

    def response():
        return query(project(), req)

    try:
        if not any(s["action"] == "interrupt" for s in steps):
            ingest()
        for s in steps:
            a = s["action"]
            if a == "compare_after_reindex":
                before = response()
                if graph:
                    shutil.rmtree(root / "events.relate")
                with j.db:
                    j.db.execute("REINDEX")
                operational["reindex_equal"] = response() == before
            elif a == "warm":
                ids = {e["id"] for e in project()}
                assert set(s["ids"]) <= ids
                with j.db:
                    j.db.executemany(
                        "INSERT OR REPLACE INTO vectors VALUES(?,?)",
                        [(i, b"test-vector") for i in ids],
                    )
            elif a == "backup":
                project()
                j.backup(root / "snapshot")
            elif a == "restore":
                j.restore(root / "snapshot")
            elif a == "revoke":
                j.revoke(s["ids"])
            elif a == "reimport":
                ingest()
            elif a == "probe":
                live = project()
                bad = {
                    e["id"] for e in events if e["project_id"] not in allowed
                } | j.denied
                vectors = {r[0] for r in j.db.execute("SELECT id FROM vectors")}
                material = {e["id"] for e in live}
                assert not bad.intersection(material | vectors)
                assert len(live) == len(material)
                assert not any(
                    bad.intersection(e["data"].get("derived_from", [])) for e in live
                )
                exposed = bool(
                    bad.intersection(response()["evidence"])
                    or bad.intersection(material | vectors)
                )
                operational.update(revoked_visible=exposed, disclosed=exposed)
            elif a == "compare_missing":
                operational["unavailable_equals_missing"] = query(
                    project(), dict(req, evidence_id=s["hidden"])
                ) == query(project(), dict(req, evidence_id=s["missing"]))
            elif a == "interrupt":
                try:
                    ingest(s)
                except InterruptedError:
                    pass
                else:
                    raise AssertionError("interruption not reached")
                assert bool(
                    j.db.execute(
                        "SELECT 1 FROM events WHERE id=?", (s["after"],)
                    ).fetchone()
                ) == (s["phase"] != "before_commit")
            elif a == "restart":
                prior = digest(j.events(scopes))
                j.close()
                j = Journal(root, allowed)
                operational["revision_retained"] = digest(j.events(scopes)) == prior
            else:
                raise ValueError(a)
            receipts.append(
                dict(
                    action=a,
                    count=len(j.events(scopes)),
                    digest=digest([e["id"] for e in j.events(scopes)]),
                )
            )
        result = response()
        observed = [e["id"] for e in j.events(scopes)]
        result["facts"].update(
            operational, duplicates=len(observed) - len(set(observed))
        )
        result.update(steps=[r["action"] for r in receipts], receipts=receipts)
        return result
    finally:
        j.close()


def evaluate(backend):
    graph = backend == "graph"
    data = dict(backend=backend, cases={}, latency_ms=[])
    for case in src["cases"]:
        with tempfile.TemporaryDirectory() as td:
            start = clock()
            data["cases"][case["id"]] = run_case(Path(td), case, graph)
            if "cold_ms" not in data:
                data["cold_ms"] = (clock() - start) * 1000
    with tempfile.TemporaryDirectory() as td:
        j = Journal(td, allowed)
        for e in events:
            j.append(e)
        for i in range(50):
            req = src["cases"][i % len(src["cases"])]["request"]
            start = clock()
            selected = j.project(req["projects"]) if graph else None
            query(
                [
                    e
                    for e in j.events(req["projects"])
                    if not graph or e["id"] in selected
                ],
                req,
            )
            data["latency_ms"].append((clock() - start) * 1000)
        j.close()
    (BASE / ("grafo.json" if graph else "texto.json")).write_text(
        json.dumps(data, ensure_ascii=False, indent=2)
    )
    print(
        backend,
        len(data["cases"]),
        round(sorted(data["latency_ms"])[47], 2),
        flush=True,
    )


if __name__ == "__main__":
    os.umask(0o077)
    for mode in sys.argv[1:] or ["text", "graph"]:
        evaluate(mode)
