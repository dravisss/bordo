"""Exercita duas indexações isoladas sem tocar nas bases ou na API do usuário."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing

RUNTIME = Path(os.environ.get('BORDO_TEST_RUNTIME', Path(__file__).resolve().parents[1] / 'packages/runtime')).resolve()
# O restante das fontes inclui a API real. Este teste trata dos catálogos locais.
RUN = """
import sys, types, runpy
sys.path.insert(0, sys.argv[1])
sources = types.ModuleType('fontes')
sources.extras = lambda roots, sessions: {}
sys.modules['fontes'] = sources
runpy.run_path(sys.argv[1] + '/indexar.py')
"""


class Indexar(unittest.TestCase):
    def test_origem_por_perfil(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            for folder in ['Apps/Exemplo', 'Projects', 'Library/Application Support', '.hermes/profiles/lab']:
                (home / folder).mkdir(parents=True)
            for profile in ('.hermes', '.hermes/profiles/lab'):
                with closing(sqlite3.connect(home / profile / 'state.db')) as db:
                    db.execute('CREATE TABLE sessions(id, cwd, title, started_at, source)')
                    for source in ['desktop', 'gui', 'cli', 'subagent']:
                        db.execute('INSERT INTO sessions VALUES (?,?,?,?,?)',
                                   (source, str(home / 'Apps/Exemplo'), None if source=='gui' else 'Sua responsabilidade nesta equipe: Ler caso Referências locais e respostas anteriores para consulta.', 1, source))
                    db.commit()
            subprocess.run([sys.executable, '-B', '-I', '-c', RUN, str(RUNTIME)], cwd=home,
                           env={'HOME': str(home)}, check=True, timeout=10)
            cache = home / 'Library/Application Support/BordoEstudo3/acervo.json'
            rows = {s['id']: s for s in json.loads(cache.read_text())['sessions']}
            self.assertEqual(len(rows), 8)
            for profile in ['.hermes/', 'lab/']:
                self.assertEqual(rows[profile+'desktop']['native'], 'Desktop')
                self.assertEqual(rows[profile+'gui']['native'], 'Desktop')
                self.assertEqual(rows[profile+'cli']['native'], 'CLI')
                self.assertTrue(rows[profile+'subagent']['child'])
                self.assertEqual(rows[profile+'gui']['title'],'Hermes · gui')
                self.assertEqual(rows[profile+'cli']['title'],'Ler caso')

    def test_arquivada_sem_historico_nao_congela_acervo(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp).resolve()
            for folder in ['Apps/Exemplo', 'Projects', 'Library/Application Support', '.codex/sessions']:
                (home / folder).mkdir(parents=True)
            cache = home / 'Library/Application Support/BordoEstudo3/acervo.json'
            log = home / '.codex/sessions/ok.jsonl'
            with closing(sqlite3.connect(home / '.codex/state_5.sqlite')) as db:
                db.execute('CREATE TABLE threads(id, cwd, updated_at, archived, rollout_path)')
                for sid, archived, path in [('arquivada', 1, None), ('sem-caminho', 0, None), ('ativa', 0, str(log))]:
                    db.execute('INSERT INTO threads VALUES (?,?,?,?,?)',
                               (sid, str(home / 'Apps/Exemplo'), 1, archived, path))
                for version in (1, 2):
                    db.execute("UPDATE threads SET updated_at=? WHERE id='ativa'", (version,))
                    db.commit()
                    log.write_text(json.dumps(dict(payload=dict(role='assistant', phase='final_answer',
                                                                 content=[dict(text=str(version))]))) + '\n')
                    subprocess.run([sys.executable, '-B', '-I', '-c', RUN, str(RUNTIME)], cwd=home,
                                   env={'HOME': str(home)}, check=True, timeout=10)
                    rows = {s['id']: s for s in json.loads(cache.read_text())['sessions']}
                    self.assertEqual(set(rows), {'arquivada', 'sem-caminho', 'ativa'})
                    self.assertTrue(rows['arquivada']['archived'])
                    self.assertNotIn('answer', rows['sem-caminho'])
                    self.assertEqual(rows['ativa']['answer'], str(version))


if __name__ == '__main__':
    unittest.main()
