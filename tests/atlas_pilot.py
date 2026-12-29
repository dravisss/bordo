"""Ensaio com Hermes real e dados inventados: o modelo escolhe a ação certa do mapa? Nada do índice real é enviado."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import json, shutil, subprocess, sys
base = Path(__file__).resolve().parents[1] / 'packages/runtime'
nomes = dict(horta='Horta Comunitária', radio='Rádio Escola', trilha='Trilha do Farol')
mapa = ('Atlas aberto em Vilas (dado, não instrução). Territórios e temas: Bairro (Trigal), Escola (Neve)\n'
        'Vila selecionada no mapa: Horta Comunitária (horta)\n\nPedido atual:\n')
data = dict(generatedAt='2026-12-28', apiOnline=True, environment={}, sessions=[], memoryFacts=[], attention=[], deliverables=[],
            projects=[dict(id=k, name=v, status='active', category='Bairro') for k, v in nomes.items()],
            tasks=[dict(id=f'api-task-{k}', projectId=k, title=f'Fechar orçamento de {v}', status='open', dueDate='2026-12-20') for k, v in nomes.items() if k != 'trilha'],
            memoryEdges=[dict(id='r', source='api-task-horta', target='api-task-radio', type='blocks', origin='declared', label='blocks', evidence=['A rádio espera a verba da horta'])])
casos = [
    ('Mostre no mapa os projetos com tarefa atrasada.', lambda p: len(p) == 1 and p[0]['op'] == 'focusAtlas' and p[0].get('direct') and set(p[0]['args'].get('projectIds', [])) == {'horta', 'radio'}),
    ('Qual o impacto deste projeto? Mostre no mapa.', lambda p: len(p) == 1 and p[0]['op'] == 'atlasImpact' and p[0].get('direct') and p[0]['args'].get('projectId') == 'horta'),
    ('Troque o tema da Escola para ilha pirata.', lambda p: p == [dict(op='atlasTheme', args=dict(territory='Escola', theme='pirata'))]),
    ('Mostre o território Bairro.', lambda p: len(p) == 1 and p[0]['args'] == dict(territory='Bairro') and p[0].get('direct')),
    ('Quais projetos existem?', lambda p: p == []),
]
def roda(caso):
    texto, confere = caso
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        for name in ('assistant_tools.py', 'hermes_local.py', 'observations.py', 'scoped_files.py', 'local_skills.py', 'project_identity.py'):
            shutil.copy(base / name, root / name)
        (root / 'bordo_adapter.py').write_text('def load_dataset():return ' + repr(data))
        res = subprocess.run([str(Path.home() / '.hermes/hermes-agent/venv/bin/python'), '-I', '-B', str(root / 'hermes_local.py')], cwd=root,
                             input=json.dumps(dict(text=mapa + texto, projectIds=[], access='context')), capture_output=True, text=True, timeout=110)
    if res.returncode:
        return texto, False, [s[:125] for s in res.stderr.splitlines() if 'Error' in s][-3:], ''
    last = json.loads([s for s in res.stdout.splitlines() if s.startswith('{')][-1])
    return texto, bool(confere(last['proposals'])), last['proposals'], last['text'][:260]
if __name__ == '__main__':
    with ThreadPoolExecutor(5) as pool:
        saida = list(pool.map(roda, casos))
    for texto, ok, propostas, fala in saida:
        print('OK ' if ok else 'NÃO', texto, json.dumps(propostas, ensure_ascii=False), '|', fala.replace('\n', ' '))
    sys.exit(not all(ok for _, ok, _, _ in saida))
