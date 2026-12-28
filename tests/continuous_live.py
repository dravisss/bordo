"""Read-only receipt check for Bordo after an automatic cycle. No model calls."""
import json, sqlite3
from pathlib import Path
from contextlib import closing

ROOT = Path.home() / "Library/Application Support/BordoNext/intelligence"


def read_db(name):
    return closing(sqlite3.connect((ROOT / name).as_uri() + "?mode=ro", uri=True))


def check():
    report = json.loads((ROOT / "last-refresh.json").read_text())
    live = json.loads((ROOT / "live-memory.json").read_text())
    assert (
        report["status"] == "ready"
        and report["incremental"]["at"] == live["health"]["at"]
    )
    passages = {
        b["mid"]
        for row in live["cache"].values()
        if row.get("read")
        for b in row["analysis"]
        if b.get("mid")
    }
    with read_db("reflection.sqlite") as db:
        notes = {mid for mid, in db.execute("select mid from notes where summary!=''")}
        outstanding = db.execute(
            "select count(*) from calls where state in ('paid','reserved')"
        ).fetchone()[0]
        assert outstanding == 0, "Análise em curso ou aguardando conferência."
        assert db.execute("select count(*) from calls where state='ok'").fetchone()[0]
    with read_db("journal.sqlite") as db:
        for kind, expected in (("passage", passages), ("reflection", notes)):
            receipts = db.execute(
                "select json_extract(body,'$.data.mid'),receipt from events where json_extract(body,'$.kind')=?",
                (kind,),
            ).fetchall()
            assert expected and len(receipts) == len(expected)
            assert {mid for mid, receipt in receipts if receipt in (1,-1)} == expected
            hidden={sid for sid, in db.execute("select json_extract(body,'$.session_id') from events where receipt=-1 and json_extract(body,'$.kind')='session'")}
            for sid,receipt in db.execute("select json_extract(body,'$.session_id'),receipt from events where json_extract(body,'$.kind')=?",(kind,)):
                assert receipt == (-1 if sid in hidden else 1)
            print(kind, sum(r==1 for _,r in receipts), "projected,",sum(r==-1 for _,r in receipts),"retained outside graph")
    assert not report["pending"] and not report["incremental"]["errors"]
    print(
        "local queue",
        report["incremental"]["queue"],
        "last refresh",
        report["incremental"]["at"],
    )


if __name__ == "__main__":
    check()
