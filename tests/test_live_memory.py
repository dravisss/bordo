import json, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/runtime"))
import live_memory as lm
import identity_sources as src


class Incremental(unittest.TestCase):
    def test_refresh(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "semantic.json").write_text(
                json.dumps(dict(policy="ok", refs={}, links=[], allowance=1.89))
            )
            a = dict(id="p", private=False, status="active", name="Example")
            b = dict(id="q", private=False, status="paused", name="Folder")
            s = dict(
                uid="claude:abc",
                tool="Claude",
                id="abc",
                projectId="q",
                title="Mapa",
                updatedAt="2026-01-01T12:00:00Z",
            )
            data = dict(projects=[a, b], sessions=[s])
            (root / "identity-audit.json").write_text(
                json.dumps(
                    {"p": dict(name="Example", uids=["claude:abc"], reason="ok")}
                )
            )
            with patch.multiple(
                lm, STATE=root, FILE=root / "live-memory.json", policy=lambda: "ok"
            ), patch.multiple(src, STATE=root, inventory=lambda: []), patch(
                "local_messages.messages",
                return_value=[("user", "Testar Graphiti e Supabase")],
            ) as reader:
                self.assertEqual(lm.sync(data, 0)[1]["queue"], 1)
                d, h = lm.sync(data)
                self.assertEqual(h["recovered"], 1)
                self.assertEqual(len(d["sessions"]), 2)
                self.assertEqual(lm.sync(data)[1]["updated"], 0)
                self.assertEqual(reader.call_count, 1)
                s["updatedAt"] = "2026-01-02T12:00:00Z"
                self.assertFalse(lm.valid(data)[1])
                self.assertEqual(lm.sync(data)[1]["updated"], 1)
                b["private"] = True
                self.assertFalse(lm.valid(data)[1])
                self.assertFalse(lm.sync(data)[1]["recovered"])
                self.assertFalse(lm.read(lm.FILE)["cache"])

    def test_weak(self):
        self.assertEqual(lm.block([("user", "senha: example")], "today"), [])
        self.assertEqual(
            lm.connect({"a": dict(analysis=[{}], terms=["React"])}, {"a"}), []
        )


if __name__ == "__main__":
    unittest.main()
