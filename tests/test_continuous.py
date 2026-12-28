import json, os, sys, tempfile, unittest, sqlite3
from pathlib import Path
from contextlib import closing
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/runtime"))
import continuous as c, reflection as r
from knowledge_journal import Journal


class Memory(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.path = self.root / "thread.jsonl"

    def line(self, i, tool="Claude"):
        msg = dict(
            role="user",
            content=[dict(type="text", text=f"Intervenção no mapa {i}")],
            type="message",
        )
        return (
            json.dumps(
                dict(
                    timestamp=c.iso(1700000000 + i),
                    type="user" if tool == "Claude" else "response_item",
                    message=msg,
                    payload=msg,
                )
            )
            + "\n"
        )

    def test_cursor(self):
        for tool in ["Codex", "Claude"]:
            self.path.write_text("".join(self.line(i, tool) for i in range(202)))
            first, cur, more, _ = c.from_file(self.path, tool, {}, 1700000001)
            self.assertTrue(more)
            second, cur, more, _ = c.from_file(self.path, tool, cur, 1700000001)
            self.assertEqual(len(first + second), 201)
            self.assertEqual(first[89][-1], "Intervenção no mapa 90")
            self.assertFalse(more)
            with self.path.open("a") as f:
                f.write(self.line(202, tool)[:-1])
            self.assertEqual(c.from_file(self.path, tool, cur, 0)[:3], ([], cur, True))
            with self.path.open("a") as f:
                f.write("\n")
            items, cur, _, _ = c.from_file(self.path, tool, cur, 0)
            self.assertEqual(len(items), 1)
            self.assertFalse(c.from_file(self.path, tool, cur, 0)[0])
            self.path.write_text(self.line(1, tool))
            self.assertTrue(c.from_file(self.path, tool, cur, 0)[3])

    def test_current_thread_append_and_redaction(self):
        self.path.write_text(self.line(1))
        row = dict(
            projectId="p",
            source="Claude",
            native="abc",
            sessionId="claude:abc",
            at=c.iso(1700000002),
            revision="new",
        )
        with patch.object(c, "history_path", return_value=self.path):
            blocks, cursor, _ = c.extend(
                "claude:abc", "Claude", "abc", row["at"], {}, 1700000000
            )
            entry = dict(
                pid="p", native="claude:abc", analysis=blocks, cursor=cursor, read=True
            )
            self.path.write_text(self.line(1) + self.line(2))
            self.assertTrue(c.revalidate(entry, row))
            self.assertFalse(c.revalidate(entry, dict(row, projectId="other")))
            self.path.write_text(self.line(2))
            self.assertFalse(c.revalidate(entry, row))

    def test_hermes(self):
        db = self.root / ".hermes/state.db"
        db.parent.mkdir()
        with closing(sqlite3.connect(db)) as conn, conn:
            conn.execute(
                "create table messages(id integer primary key,session_id,role,content,timestamp)"
            )
            conn.executemany(
                "insert into messages values(?,'a','user','decisão local',?)",
                [(i, 100 + i) for i in range(1, 193)],
            )
        with patch.object(c, "HOME", self.root):
            a, cursor, more, _ = c.delta("Hermes", ".hermes/a", None, {}, 120)
            b, cursor, _, _ = c.delta("Hermes", ".hermes/a", None, cursor, 120)
            self.assertTrue(more)
            self.assertEqual(len(a + b), 173)
            self.assertFalse(c.delta("Hermes", ".hermes/a", None, cursor, 120)[0])

    def test_preview(self):
        with patch(
            "local_messages.messages", return_value=[("preview", "Apenas uma prévia")]
        ):
            a, cur, _, _ = c.delta("Antigravity", "a", c.iso(4), {}, 1)
            self.assertFalse(c.passages("a", a, 0)[0]["exactTime"])
            self.assertFalse(c.delta("Antigravity", "a", c.iso(5), cur, 1)[0])

    def test_sensitive(self):
        for x in [
            "senha: exemplo",
            "enviar contato para a pessoa em mail@example.test",
            "Abrir o arquivo privado em /Users/teste/projeto",
            "O cliente pediu a revisão do mapa",
        ]:
            self.assertFalse(r.safe_excerpt(x))
        self.assertFalse(c.passages("a", [(1, 100, "user", "password=12345")], 0))
        with self.assertRaises(ValueError):
            r.parse('{"items":[]}', 1)

    def test_budget(self):
        with closing(r.ledger(self.root)) as db:
            self.assertEqual(r.reserve(db, r.LIMIT - 12, "a", 13), "budget")
            self.assertEqual(r.reserve(db, r.LIMIT - 12, "a", 12), "ok")
            self.assertEqual(r.total(db, r.LIMIT - 12), r.LIMIT)
            self.assertEqual(r.reserve(db, 0, "b", 1), "review")
            self.assertEqual(r.reserve(db, 0, "a", 1), "review")

    def test_missing_ledger_and_pause(self):
        cfg = self.root / "continuous.json"
        cfg.write_text(json.dumps(dict(enabled=True, since=1, ledgerRequired=True)))
        cfg.chmod(0o600)
        with patch.object(r, "ROOT", self.root), patch(
            "reflection.subprocess.Popen"
        ) as spawn:
            with self.assertRaises(PermissionError):
                r.run(self.root)
            cfg.write_text(
                json.dumps(dict(enabled=False, since=1, ledgerRequired=True))
            )
            self.assertEqual(r.run(self.root), "off")
            spawn.assert_not_called()

    def test_scoped_selection_and_deduplication(self):
        text = "Conservar o mapa existente e melhorar a leitura das relações entre projetos"
        block = dict(quote=text, role="user", mid="m")
        cache = dict(thread=dict(analysis=[block], pid="one", at="2026-01-01"))
        self.assertFalse(r.select(cache, {"two"}, set()))
        self.assertFalse(r.select(cache, {"one"}, {"m"}))
        selected = r.select(cache, {"one"}, set())
        self.assertEqual(len(selected), 1)
        self.assertNotIn(text, str(selected))
        block["noExport"] = True
        self.assertFalse(r.select(cache, {"one"}, set()))

    def test_journal(self):
        blocks = c.passages(
            "s",
            [
                (i, 1700000000 + i, "user", "Intervenção no mapa " + str(i))
                for i in range(5)
            ],
            0,
        )
        blocks[2].update(reflection="Manter o mapa original", reflectionKind="decisao")
        data = dict(
            projects=[dict(id="p", private=False, status="active")],
            sessions=[
                dict(
                    uid="s",
                    id="abc",
                    tool="Claude",
                    projectId="p",
                    updatedAt=c.iso(1700000005),
                )
            ],
            tasks=[],
            memoryEdges=[],
            memoryFacts=[],
            deliverables=[],
            environment=dict(worktrees=[]),
            skills=[],
            continuous=dict(s=dict(pid="p", read=True, analysis=blocks)),
        )
        with closing(Journal(self.root, ["p"])) as j:
            j.ingest(data, ["p"])
            self.assertEqual(j.ingest(data, ["p"]), 0)
            stored = j.project(["p"])
            self.assertEqual(len(stored), 7)
            self.assertTrue(
                any(
                    x["kind"] == "reflection" and x["id"] in stored
                    for x in j.events(["p"])
                )
            )
            data.update(sessions=[], continuous={})
            j.ingest(data, ["p"])
            self.assertEqual(j.events(["p"]), [])


if __name__ == "__main__":
    unittest.main()
