"""Live Hermes conversation -> React -> PostgreSQL. Disposable index and web bridge."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json,sys,shutil,subprocess,os

runtime=Path('/Applications/Bordo.app/Contents/Resources/runtime')
if os.getenv('BORDO_SOURCE')=='1':runtime=Path(__file__).resolve().parents[1]/'packages/runtime'
desktop=Path(__file__).resolve().parents[1]/'apps/desktop'
adapter="""
import secrets,json
from pathlib import Path
def load_dataset():
    root=Path(__file__).parent
    control=root/'control'
    if not control.exists():control.write_text(json.dumps([secrets.token_hex(5),secrets.token_hex(8)]))
    marker,private=json.loads(control.read_text())
    return dict(generatedAt='2026-12-27T09:00:00Z',apiOnline=True,
        projects=[dict(id=i,name=n,private=i=='p',root=str(root/n)) for i,n in [('orgmap','OrgMap'),('cardus','Cardus'),('p','Privado')]],
        tasks=[dict(id='t1',projectId='orgmap',title='Revisar fluxo',status='open',dueDate='2027-02-10'),
               dict(id='t2',projectId='p',title=private,status='open',dueDate='2020-01-01')],
        attention=[dict(id='pendencia',projectId='cardus',title='Revisar fluxo',reason='Apenas Ravi pode aprovar hoje, bloqueia duas entregas. Referência '+marker,evidence='Revisão do percurso no Claude')],environment={},
        memoryFacts=[dict(id='old',projectId='cardus',title='Usar amarelo',kind='decision',source='sessão antiga',validFrom='2026-03-01',validTo='2026-04-11',supersededBy='azul'),dict(id='azul',projectId='cardus',title='Usar o percurso azul',kind='decision',source='claude:verde',validFrom='2026-04-11')],
        sessions=[dict(uid='claude:verde',id='verde',projectId='cardus',tool='Claude',title='Revisão do percurso',updatedAt='2026-04-11')],
        memoryEdges=[],deliverables=[])
"""
questions=[
    'Estou com o OrgMap na tela. Tenho 40 minutos. O que está parado esperando por mim em todos os projetos? Inclua a referência da pendência.',
    'Qual foi a última decisão sobre isso? Abre a conversa certa.',
    'Transforma essa pendência em tarefa, se ainda não existir. Usa o título da pendência, liga à decisão e à conversa original e inclui um critério de conclusão.'
]
with TemporaryDirectory(prefix='bordo-conversa-') as tmp:
    folder=Path(tmp)
    for name in ('assistant_tools.py','hermes_local.py','observations.py','scoped_files.py','local_skills.py'):
        shutil.copy(runtime/name,folder/name)
    (folder/'bordo_adapter.py').write_text(adapter)
    (folder/'bridge.py').write_text('print(\'[["user","Em abril decidimos usar o percurso azul. A revisão do fluxo aguarda a aprovação de Ravi."]]\')')
    sid=None
    turns=[]
    for i,q in enumerate(questions):
        payload=dict(text=q,model='deepseek-v4.1-flash',projectIds=[],stream=True,access='context',key=sid)
        proc=subprocess.run([str(Path.home()/'.hermes/hermes-agent/venv/bin/python'),'-I','-B',str(folder/'hermes_local.py')],cwd=folder,input=json.dumps(payload),capture_output=True,text=True,timeout=150)
        packets=[json.loads(s) for s in proc.stdout.splitlines() if s.startswith('{')]
        if proc.returncode or not packets or 'text' not in packets[-1]:
            raise RuntimeError([s[:150] for s in proc.stderr.splitlines() if 'Error:' in s][-2:])
        marker,private=json.loads((folder/'control').read_text())
        assert private not in proc.stdout and private not in proc.stderr
        last=packets[-1]
        assert not sid or last['id']==sid
        sid=last['id']
        actions=last['proposals']
        print(i+1,[p['called'] for p in packets if 'called' in p],last['usage'],sum('delta' in p for p in packets),last['text'][:320],actions,flush=True)
        turns.append(last)
    assert marker in turns[0]['text'] and 'cardus' in turns[0]['text'].lower()
    assert 'azul' in turns[1]['text'].lower() and any(p['op']=='openSession' and p['args'].get('sessionUid')=='claude:verde' for p in turns[1]['proposals'])
    assert len(actions)==1 and actions[0]['op']=='createTask'
    path=folder/'live.json'
    path.write_text(json.dumps(turns))
    subprocess.run(['./node_modules/.bin/vitest','run','tests/integrated-api.test.jsx','--maxWorkers=1'],cwd=desktop,env=dict(os.environ,BORDO_TEST_DB='1',BORDO_CONVERSATION=str(path)),check=True)
