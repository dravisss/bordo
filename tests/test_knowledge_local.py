"""No model calls or user data. Run with the intelligence environment."""

from pathlib import Path
import asyncio
import tempfile
import unittest
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/runtime"))
import knowledge as k


class Scope(unittest.TestCase):
    def setUp(self):
        self.s = dict(
            uid="codex:abc",
            id="abc",
            tool="Codex",
            updatedAt="2026-01-02T00:00:00Z",
            title="Retomada",
            projectId="x",
            cwd="/example/root",
        )
        self.d = dict(
            projects=[
                dict(id="x", private=False),
                dict(id="y", private=True, root="/example/private"),
            ],
            sessions=[self.s],
        )

    def test_private(self):
        for pid in ["unknown", "y"]:
            with self.assertRaises(PermissionError):
                k.rows_for(self.d, pid)
        self.s["cwd"] = "/example/private/child"
        self.assertFalse(k.rows_for(self.d, "x"))

    def test_ambiguous(self):
        self.d["sessions"].append(dict(self.s, projectId="y"))
        self.assertFalse(k.rows_for(self.d, "x"))

    def test_relate(self):
        rows = k.rows_for(self.d, "x")
        with tempfile.TemporaryDirectory() as d:
            from knowledge_graph import project

            path = Path(d) / "g"
            for pid, source in [
                ("x", rows),
                ("y", []),
                ("x", rows),
                ("x", []),
                ("x", []),
            ]:
                self.assertEqual(asyncio.run(project(path, pid, source)), source)

    def test_scrub(self):
        for source in [
            "senha=SecretExample",
            "Bearer SecretExample",
            "/Users/SecretExample/x",
            "SecretExample@example.org",
            "https://example.invalid/SecretExample",
        ]:
            self.assertNotIn("SecretExample", k.scrub(source))


if __name__ == "__main__":
    unittest.main()
