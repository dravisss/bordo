"""The assistant can inspect IDs, but it cannot publish excerpts or mutate memory."""
from pathlib import Path
import json, sys, unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from assistant_tools import Desk
from assistant_pilot import fixture


class Registry:
    def register(self, name, handler, schema, **kwargs):
        if name == 'bordo_memoria_temporal':
            self.handler = handler
            self.operations = schema['parameters']['properties']['operation']['enum']


class AssistantSharedMemory(unittest.TestCase):
    def setUp(self):
        self.reg = Registry()
        Desk(fixture(), ['a', 'b']).register(self.reg)

    @patch('knowledge.invoke')
    def test_scoped_id_only(self, invoke):
        row = dict(projectId='a', source='Secret alias', sessionId='claude:1',
                   targetProjectId='b', targetSessionId='codex:2',
                   title='Secret title', excerpt='Secret text', kind='connection')
        invoke.return_value = dict(answer='Secret summary',
            records=[row, dict(row, targetProjectId='p',targetSessionId='codex:3')])
        result = self.reg.handler(dict(operation='get_connections', projects=['a','b']))
        self.assertNotIn('Secret', result)
        self.assertNotIn('codex:3', result)
        self.assertEqual(json.loads(result)['referencias'][0]['targetSessionId'], 'codex:2')
        result = self.reg.handler(dict(operation='get_connections', projects=['a']))
        self.assertEqual(json.loads(result)['referencias'], [])

    @patch('knowledge.invoke')
    def test_no_remote_write(self, invoke):
        for op in ['record_outcome','record_decision','confirm_connection','get_thread']:
            self.assertNotIn(op, self.reg.operations)
            self.assertIn('erro', self.reg.handler(dict(operation=op,projects=['a'])))
        for ids in [[], ['a', 'a'], ['a', 'p']]:
            self.assertIn('erro', self.reg.handler(dict(operation='get_briefing',projects=ids)))
        invoke.assert_not_called()

    @patch('knowledge.invoke')
    def test_summary(self, invoke):
        invoke.return_value = {'records': []}
        self.reg.handler(dict(operation='get_thread_summary',projects=['a'],session_id='linked:abc',text='never'))
        invoke.assert_called_once_with(dict(operation='get_thread_summary',projects=['a'],session_id='linked:abc',
                                           limit=5,op='queryMemory',action='knowledge.v1'))


if __name__=='__main__': unittest.main()
