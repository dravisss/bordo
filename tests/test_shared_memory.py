import sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/runtime"))
import shared_memory as m


class Shared(unittest.TestCase):
    def test_scope(self):
        d = {
            "projects": [
                dict(id="one", name="A", private=False, status="active"),
                dict(id="two", name="B", private=True, status="active"),
            ]
        }
        for bad in [[], ["one", "two"], ["bad"], ["one", "one"]]:
            with self.assertRaises(PermissionError):
                m.scope(d, bad)
        self.assertEqual(list(m.scope(d, [], True)), ["one"])
        self.assertFalse(m.clean("password=not-for-a-prompt"))

    def test_event(self):
        with tempfile.TemporaryDirectory() as t, m.closing(
            m.Journal(Path(t), ["one"])
        ) as j:
            req = dict(
                operation="record_decision",
                agent="Codex",
                key="v1",
                text="Decisão de teste local isolado",
            )
            e = m.write_event(req, "one", j, {})
            self.assertEqual(e, m.write_event(req, "one", j, {}))
            self.assertEqual(len(j.events(["one"])), 1)
            with self.assertRaises(ValueError):
                m.write_event(dict(req, text="alterado"), "one", j, {})
            with self.assertRaises(PermissionError):
                m.write_event(dict(req, session_id="other"), "one", j, {})
            self.assertEqual(
                m.write_event(
                    dict(req, operation="record_outcome", key="v2"), "one", j, {}
                )["kind"],
                "outcome",
            )

    def test_confirmed_only(self):
        self.assertEqual(
            m.connections([{}], {}, {}, set(), dict(include_inferred=False)), []
        )

    def test_review(self):
        with tempfile.TemporaryDirectory() as t, patch.object(m, "STATE", Path(t)):
            link = dict(
                left=dict(project="one"), right=dict(project="two"), label="teste"
            )
            eid = m.link_id(link)
            r = dict(agent="Claude", key="test", evidence_id=eid, decision="confirm")
            with self.assertRaises(PermissionError):
                m.review(r, [link], ["one"])
            m.review(r, [link], ["one", "two"])
            self.assertEqual(m.reviews()[eid], "confirm")
            m.review(dict(r, key="test2", decision="reject"), [link], ["one", "two"])
            self.assertEqual(m.reviews()[eid], "reject")


if __name__ == "__main__":
    unittest.main()
