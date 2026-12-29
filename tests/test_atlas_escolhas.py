"""Escolhas do Atlas (tema e território) e estado dos agentes, em pasta temporária."""
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

RUNTIME = Path(__file__).resolve().parents[1] / 'packages/runtime'
sys.path.insert(0, str(RUNTIME))
import atlas_agents  # noqa: E402


class Escolhas(unittest.TestCase):
    def test_junta_escolhas_e_null_volta_ao_automatico(self):
        with tempfile.TemporaryDirectory() as home:
            data = Path(home) / 'Library/Application Support/BordoEstudo3'
            data.mkdir(parents=True)
            state = data / 'bordo_next_state.json'
            state.write_text(json.dumps({'density': 'compact'}))

            def save(patch):
                out = subprocess.run(
                    [sys.executable, '-B', str(RUNTIME / 'bordo_adapter.py')],
                    input=json.dumps({'op': 'saveState', 'patch': patch}),
                    capture_output=True, text=True, env={**os.environ, 'HOME': home}, check=True)
                self.assertTrue(json.loads(out.stdout)['ok'])
                return json.loads(state.read_text())

            save({'atlasTerritories': {'a': 'jogos'}, 'atlasThemes': {'jogos': 'neve'}})
            saved = save({'atlasTerritories': {'b': 'clube'}})
            self.assertEqual(saved['atlasTerritories'], {'a': 'jogos', 'b': 'clube'})
            saved = save({'atlasTerritories': {'a': None}})
            self.assertEqual(saved['atlasTerritories'], {'b': 'clube'})
            self.assertEqual(saved['atlasThemes'], {'jogos': 'neve'})
            self.assertEqual(saved['density'], 'compact')


class Agentes(unittest.TestCase):
    def test_le_so_tipo_e_hora(self):
        with tempfile.TemporaryDirectory() as home:
            folder = Path(home) / '.claude/projects/x'
            folder.mkdir(parents=True)
            uid = '0' * 8 + '-0000-0000-0000-' + '0' * 12
            rows = [
                {'type': 'user', 'cwd': '/tmp/p', 'message': {'content': 'SEGREDO'}},
                {'type': 'assistant', 'cwd': '/tmp/p',
                 'message': {'stop_reason': 'tool_use', 'content': [{'type': 'tool_use', 'input': 'SEGREDO'}]}},
            ]
            (folder / f'{uid}.jsonl').write_text('\n'.join(map(json.dumps, rows)))
            result = atlas_agents.agents(home=home)
            self.assertNotIn('SEGREDO', json.dumps(result))
            [agent] = result['agents']
            self.assertEqual((agent['tool'], agent['id'], agent['cwd'], agent['state']),
                             ('claude', uid, '/tmp/p', 'executa'))
            later = atlas_agents.agents(now=time.time() + 1300, home=home)['agents'][0]
            self.assertEqual(later['state'], 'parou')


class Conversa(unittest.TestCase):
    def setUp(self):
        from assistant_tools import Desk
        self.data = dict(
            generatedAt='2026-12-28', apiOnline=True, environment={}, sessions=[], memoryFacts=[], attention=[],
            deliverables=[],
            projects=[dict(id=i, name=f'Projeto {i}', status='active') for i in 'abc'] + [dict(id='x', name='Oculto', private=True)],
            tasks=[dict(id=f'api-task-{i}', projectId=i, title=f'Tarefa {i}', status='open') for i in 'abcx'],
            memoryEdges=[dict(id='r', source='api-task-a', target='api-task-b', type='blocks', origin='declared', label='blocks', evidence=['prova'])])
        self.desk = Desk(self.data, [])
        self.desk.search(dict(collection='projects'))

    def pede(self, op, **args):
        return json.loads(self.desk.propose(dict(operation=op, arguments=json.dumps(args))))

    def test_temas_iguais_aos_do_mapa(self):
        import re
        from assistant_tools import ATLAS_THEMES
        ts = (RUNTIME.parent / 'atlas/src/vilas/geografia.ts').read_text()
        corpo = ts.split('export const TEMAS = {')[1].split('}')[0]
        self.assertEqual(ATLAS_THEMES, dict(re.findall(r"(\w+): '([^']+)'", corpo)))

    def test_grupo_abre_uma_vez_e_respeita_o_escopo(self):
        for ruim in (['a'], ['a', 'a'], ['a', 'x'], 'a', [{}, 'a']):
            self.assertIn('erro', self.pede('focusAtlas', projectIds=ruim))
        self.assertIn('erro', self.pede('focusAtlas', projectIds=['a', 'b'], at='today'))
        self.assertIn('estado', self.pede('focusAtlas', projectId='a'))
        self.assertIn('estado', self.pede('focusAtlas', projectIds=['a', 'b']))
        self.assertEqual(self.desk.proposals, [dict(op='focusAtlas', args=dict(projectIds=['a', 'b']), direct=True)])

    def test_tema_so_propoe_e_aceita_o_nome(self):
        self.assertIn('temas', self.pede('atlasTheme', territory='Pesquisa', theme='roxo'))
        self.assertIn('erro', self.pede('atlasTheme', theme='neve'))
        self.assertIn('erro', self.pede('atlasTheme', projectId='x', theme='neve'))
        self.assertIn('erro', self.pede('atlasTheme', territory='Pesquisa', theme='neve', expected='selva'))
        self.assertIn('aguardando revisão', self.pede('atlasTheme', territory='Pesquisa', theme='Ilha Pirata')['estado'])
        self.assertEqual(self.desk.proposals, [dict(op='atlasTheme', args=dict(territory='Pesquisa', theme='pirata'))])

    def test_impacto_do_projeto_inclui_as_tarefas(self):
        chains = json.loads(self.desk.impact(dict(id='a')))['declaredChains']
        self.assertEqual([c['ids'] for c in chains], [['api-task-a', 'api-task-b']])


if __name__ == '__main__':
    unittest.main()
