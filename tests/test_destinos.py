"""Contratos locais da retomada. Nenhum aplicativo instalado é acionado."""
import json
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'packages/runtime'))
import destinos as d


class TestDestinos(unittest.TestCase):
    sid = '11111111-1111-4444-8888-111111111111'

    def setUp(self):
        private = tempfile.TemporaryDirectory()
        self.addCleanup(private.cleanup)
        root = Path(private.name).resolve()
        scope = patch.multiple(d, HOME=root, STORE=root/'Claude', INDEX=root/'acervo.json', CLI=root/'local-cli')
        scope.start()
        self.addCleanup(scope.stop)
        d.INDEX.write_text('{}')
        self.cli = {'tool':'Claude', 'id':self.sid}
        self.desktop = d.STORE/'user'/'profile'/'local_test.json'
        self.desktop.parent.mkdir(parents=True)
        self.cwd = root/'pasta original'
        self.cwd.mkdir()

    def test_validar_sem_abrir_dialogo(self):
        for sid in ('', '../privado', 'local_../../', 'x', self.sid + '?next=outro'):
            self.assertIn('error', d.origin(dict(self.cli,id=sid)))
        self.assertIn('error', d.origin(self.cli))

    def test_nao_mistura_sessoes(self):
        self.desktop.write_text(json.dumps(dict(sessionId='local_test', cliSessionId=self.sid)))
        self.assertEqual(d.origin(self.cli), {'desktop':'local_test'})
        self.assertEqual(d.origin(dict(self.cli,id='local_test')), {'desktop':'local_test'})
        self.assertIn('error',d.origin(dict(self.cli,id=self.sid[::-1],desktopId='local_test')))
        self.desktop.write_text(json.dumps(dict(sessionId='local_test', cliSessionId=self.sid,isArchived=True)))
        self.assertIn('Desarquive',d.origin(self.cli)['error'])

    def test_antigravity_separa_catalogos(self):
        record = dict(self.cli,tool='Antigravity')
        for available in (False,True):
            d.INDEX.write_text(json.dumps(dict(sessions=[dict(record, agDesktop=available)])))
            self.assertEqual(d.origin(record).get('desktop'),self.sid if available else None)

    def test_retomada_sem_teclas(self):
        log = d.HOME/'.claude'/'projects'/'test'/(self.sid+'.jsonl')
        log.parent.mkdir(parents=True)
        log.write_text(json.dumps(dict(sessionId=self.sid,cwd=str(self.cwd))))
        self.assertEqual(d.directory(self.sid),self.cwd)
        d.CLI.write_text('#!/bin/sh\n[ -t 0 ] && [ -t 1 ] && [ -t 2 ] && [ "$1" = --desktop ] && [ "$2" = --resume ] && [ "$3" = "' + self.sid + '" ] && [ "$PWD" = "' + str(self.cwd) + '" ]\n')
        d.CLI.chmod(0o700)
        self.assertEqual(d.handoff(self.sid,self.cwd),{'handoff':True})
        d.CLI.write_text('#!/bin/sh\necho "already open in another terminal" >&2\nexit 1\n')
        self.assertIn('em uso',d.handoff(self.sid,self.cwd)['error'])


if __name__ == '__main__':
    unittest.main()
