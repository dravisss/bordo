"""Check the lightweight session policy without contacting any harness or model."""
import os
import unittest
from unittest.mock import patch

import briefing
import install


class Context(unittest.TestCase):
    def test_no_unrelated_edits(self):
        for current in ("", install.MARKER + "\n\n" + install.LEGACY + "\n"):
            old = "# User\n\n" + current
            new = install.update_policy(old)
            self.assertEqual(install.update_policy(new), new)
            self.assertEqual(new.count(install.POLICY), 1)
            self.assertTrue(new.startswith("# User\n"))
        suffix = "\n\n## Later\nKeep me.\n"
        self.assertEqual(install.update_policy(old + suffix), new + suffix)
        with self.assertRaises(ValueError):
            install.update_policy(install.MARKER + "\n\nUser edits")

    @patch.dict(os.environ, {"BORDO_SKIP_BRIEFING": "0", "BORDO_KNOWLEDGE_PROJECTS": "p"})
    @patch("briefing.Path.read_text", return_value='["p"]')
    @patch("briefing.call")
    def test_one_local_lookup(self, call, read):
        event = dict(cwd="/tmp", invocationNum=0, extra=dict(platform="cli", is_first_turn=True))
        for agent in ("codex", "claude", "hermes", "antigravity"):
            call.reset_mock()
            call.return_value = [{"projectId": "p", "title": "private title"}]
            result = str(briefing.context(agent, event))
            self.assertIn("projeto p", result)
            self.assertNotIn("private title", result)
            self.assertNotIn("knowledge_", result)
            self.assertEqual(call.call_count, 1)
            self.assertEqual(call.call_args.args[1], "resolve")
            for records in ([], [{}, {}], [{"projectId": "other"}]):
                call.return_value = records
                self.assertEqual(briefing.context(agent, event), {})
        call.reset_mock()
        with patch.dict(os.environ, {"BORDO_SKIP_BRIEFING": "1"}):
            self.assertEqual(briefing.context("codex", event), {})
        call.assert_not_called()


if __name__ == "__main__":
    unittest.main()
