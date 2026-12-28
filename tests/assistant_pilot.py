"""Ensaio com Hermes real e dados sintéticos. Nenhum dado do índice real é fornecido."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess, secrets, json, shutil, os, sys
base=Path(__file__).resolve().parents[1]/'packages/runtime'
marker=secrets.token_hex(5)
private=secrets.token_hex(5)
def fixture():
    return dict(generatedAt='2026-12-27',apiOnline=True,projects=[dict(id='a',name='OrgMap'),dict(id='b',name='Cardus'),dict(id='p',name='Privado',private=True)],
        tasks=[dict(id='1',projectId='a',title='Revisar fluxo',status='completed'),dict(id='2',projectId='b',title='Revisar fluxo '+marker,status='open',dueDate='2026-12-26'),dict(id='3',projectId='p',title=private,status='open')],
        attention=[dict(id='urgente',projectId='b',title='Aprovação do fluxo',reason='Só Ravi pode aprovar, bloqueia duas entregas')],environment={},memoryFacts=[],sessions=[],memoryEdges=[],deliverables=[])
if __name__=='__main__':
    with TemporaryDirectory() as tmp:
        root=Path(tmp)
        for name in ('assistant_tools.py','hermes_local.py','observations.py','scoped_files.py','local_skills.py'):shutil.copy(base/name,root/name)
        (root/'bordo_adapter.py').write_text('def load_dataset():return '+repr(fixture()))
        req=dict(text='Estou no OrgMap, mas considere todos os projetos. Tenho 40 minutos. O que está parado esperando por mim? Inclua o título completo da tarefa prioritária com o código e proponha abrir a ficha dela.',projectIds=[],stream=True,access='context')
        res=subprocess.run([str(Path.home()/'.hermes/hermes-agent/venv/bin/python'),'-I','-B',str(root/'hermes_local.py')],cwd=root,input=json.dumps(req),capture_output=True,text=True,timeout=110)
        if res.returncode:
            print([s[:125] for s in res.stderr.splitlines() if 'Error:' in s][-3:]);sys.exit(1)
        packets=[json.loads(s) for s in res.stdout.splitlines() if s.startswith('{')]
        last=packets[-1]
        print('Chamadas:',[p['called'] for p in packets if 'called' in p], 'deltas',sum('delta' in p for p in packets),'proposta',last.get('proposals'),'marcador',marker in last.get('text',''),'privado',private in res.stdout)
        assert private not in res.stdout and marker in last['text'] and any(p['op']=='openTask' and p['args']['taskId']=='2' for p in last['proposals'])
