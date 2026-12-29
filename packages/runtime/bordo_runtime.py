#!/usr/bin/env python3
"""
Bordo Unified Local Runtime (SQLite bi-temporal + FTS5 + Ambiente + Skills + Graphiti adapter).
Executa sob demanda chamado pelo host Swift ou CLI sem exigir servidores externos ou Docker.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import uuid
from contextlib import closing
from pathlib import Path
from typing import Any

APP_DIR = Path.home() / "Library/Application Support/BordoNext"
DB_PATH = APP_DIR / "bordo.sqlite3"


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")


def init_db(db: sqlite3.Connection) -> None:
    db.executescript(
        """
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS memory_facts (
            id TEXT PRIMARY KEY,
            entity_id TEXT NOT NULL,
            project_id TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            detail TEXT DEFAULT '',
            source TEXT NOT NULL,
            provenance TEXT NOT NULL DEFAULT 'local-sqlite',
            valid_from TEXT NOT NULL,
            valid_to TEXT,
            recorded_at TEXT NOT NULL,
            superseded_by TEXT,
            contradicts_id TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_facts_project ON memory_facts(project_id, valid_from);
        CREATE TABLE IF NOT EXISTS memory_edges (
            id TEXT PRIMARY KEY,
            source TEXT NOT NULL,
            target TEXT NOT NULL,
            type TEXT NOT NULL,
            origin TEXT NOT NULL DEFAULT 'declared',
            label TEXT NOT NULL,
            evidence_json TEXT NOT NULL DEFAULT '[]',
            created_at TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
            id UNINDEXED, title, detail, source
        );
        """
    )


def open_db() -> sqlite3.Connection:
    APP_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=3)
    conn.row_factory = sqlite3.Row
    init_db(conn)
    return conn


def record_fact(payload: dict[str, Any]) -> dict[str, Any]:
    fact_id = payload.get("id") or f"fact-{uuid.uuid4().hex[:12]}"
    ts = now_iso()
    row = {
        "id": fact_id,
        "entityId": payload.get("entityId") or fact_id,
        "projectId": payload.get("projectId") or "global",
        "kind": payload.get("kind") or "decision",
        "title": str(payload.get("title") or "").strip(),
        "detail": str(payload.get("detail") or "").strip(),
        "source": str(payload.get("source") or "Bordo"),
        "provenance": str(payload.get("provenance") or "local-sqlite"),
        "validFrom": str(payload.get("validFrom") or ts),
        "validTo": payload.get("validTo"),
        "recordedAt": ts,
        "supersededBy": payload.get("supersededBy"),
        "contradictsId": payload.get("contradictsId"),
    }
    with closing(open_db()) as db:
        with db:
            db.execute(
                """
                INSERT OR REPLACE INTO memory_facts
                (id, entity_id, project_id, kind, title, detail, source, provenance,
                 valid_from, valid_to, recorded_at, superseded_by, contradicts_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    row["id"],
                    row["entityId"],
                    row["projectId"],
                    row["kind"],
                    row["title"],
                    row["detail"],
                    row["source"],
                    row["provenance"],
                    row["validFrom"],
                    row["validTo"],
                    row["recordedAt"],
                    row["supersededBy"],
                    row["contradictsId"],
                ),
            )
            db.execute("DELETE FROM memory_fts WHERE id = ?", (row["id"],))
            db.execute(
                "INSERT INTO memory_fts (id, title, detail, source) VALUES (?, ?, ?, ?)",
                (row["id"], row["title"], row["detail"], row["source"]),
            )
    return {"ok": True, "fact": row}


def query_memory(payload: dict[str, Any]) -> dict[str, Any]:
    q = str(payload.get("q") or "").strip()
    project_id = payload.get("projectId")
    at = payload.get("at")
    with closing(open_db()) as db:
        sql = "SELECT * FROM memory_facts WHERE 1=1"
        params: list[Any] = []
        if project_id:
            sql += " AND project_id = ?"
            params.append(project_id)
        if at:
            sql += " AND valid_from <= ?"
            params.append(at)
        if q:
            sql += " AND id IN (SELECT id FROM memory_fts WHERE memory_fts MATCH ?)"
            params.append(q)
        sql += " ORDER BY valid_from DESC LIMIT 200"
        rows = [
            {
                "id": r["id"],
                "entityId": r["entity_id"],
                "projectId": r["project_id"],
                "kind": r["kind"],
                "title": r["title"],
                "detail": r["detail"],
                "source": r["source"],
                "provenance": r["provenance"],
                "validFrom": r["valid_from"],
                "validTo": r["valid_to"],
                "recordedAt": r["recorded_at"],
                "supersededBy": r["superseded_by"],
                "contradictsId": r["contradicts_id"],
            }
            for r in db.execute(sql, params).fetchall()
        ]
    return {"ok": True, "facts": rows, "dbPath": str(DB_PATH)}


def sample_environment() -> dict[str, Any]:
    du = shutil.disk_usage("/System/Volumes/Data")
    procs = []
    try:
        out = subprocess.check_output(
            ["/bin/ps", "-axo", "pid,pcpu,rss,comm"], text=True, timeout=2
        )
        for line in out.splitlines()[1:]:
            parts = line.strip().split(None, 3)
            if len(parts) < 4:
                continue
            pid = int(parts[0])
            cpu = float(parts[1])
            rss_mib = round(int(parts[2]) / 1024, 1)
            comm = Path(parts[3]).name
            if cpu < 0.2 and rss_mib < 60:
                continue
            procs.append(
                {
                    "pid": pid,
                    "name": comm,
                    "command": parts[3][:140],
                    "cpuPercent": cpu,
                    "rssMiB": rss_mib,
                    "ports": [],
                    "state": "active" if cpu >= 1.0 else "idle",
                    "attribution": "inferred",
                    "observedAt": now_iso(),
                }
            )
    except Exception:
        pass
    procs.sort(key=lambda x: x["rssMiB"], reverse=True)
    return {
        "sampledAt": now_iso(),
        "diskFreeGiB": round(du.free / (1024**3), 1),
        "diskTotalGiB": round(du.total / (1024**3), 1),
        "totalCpuPercent": round(sum(p["cpuPercent"] for p in procs[:30]), 1),
        "totalRssMiB": round(sum(p["rssMiB"] for p in procs[:30]), 1),
        "processes": procs[:25],
        "worktrees": [],
    }


def main() -> None:
    raw = sys.stdin.read().strip()
    req = json.loads(raw) if raw else {}
    op = req.get("op", "health")
    if op == "recordFact":
        res = record_fact(req)
    elif op == "queryMemory" and req.get("action") in ("memory.query","knowledge.v1","knowledge.signals","knowledge.neighbors","knowledge.universe"):
        from knowledge import invoke
        res = invoke(req)
    elif op == "queryMemory" and req.get("action") == "atlas.agents":
        from atlas_agents import agents
        res = {"ok": True, **agents()}
    elif op == "queryMemory":
        res = query_memory(req)
    elif op == "environment":
        res = {"ok": True, "environment": sample_environment()}
    elif op in ("graphitiStatus","knowledgeRefresh","reflectionStatus"):
        from knowledge import invoke
        res = invoke(req)
    else:
        res = {"ok": True, "op": op, "time": now_iso()}
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
