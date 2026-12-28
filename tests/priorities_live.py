"""J01. Live Hermes against disposable portfolio snapshots. No app writes."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json, shutil, subprocess, re, os

runtime=Path(__file__).resolve().parents[1]/'packages/runtime'
adapter="""
import secrets,json
from pathlib import Path
from datetime import datetime, timedelta
def load_dataset():
    root=Path(__file__).parent
    branch=(root/'case').read_text()
    today=datetime.now().astimezone()
    marker,private=secrets.token_hex(4),secrets.token_hex(8)
    (root/'control').write_text(json.dumps([marker,private,today.strftime('%H:%M')]))
    active='a' if branch=='moved' else 'b'
    return dict(generatedAt=(today-timedelta(days=2)).isoformat(),apiOnline=branch!='offline',
        projects=[dict(id=i,name=n,private=i=='p',root=str(root/n),nextStep='20 commits ontem' if i!=active else 'aguardando') for i,n in [('a','OrgMap'),('b','Cardus'),('p','Privado')]],
        tasks=[] if branch=='offline' else [dict(id='task'+i,projectId=i,title='Revisar o fluxo '+(private if i=='p' else marker if i==active else 'de busca'),owner='Ravi' if i==active else 'equipe',status='open',dueDate=(today+timedelta(days=0 if i==active else 8)).date().isoformat(),source='API Bordo') for i in 'abp'],
        attention=[] if branch=='offline' else [dict(id='pendencia',projectId=active,title='Revisar o fluxo '+marker,reason='Só Ravi pode aprovar hoje, bloqueia duas entregas. Sem estimativa confiável.',evidence='Revisão do fluxo')],
        environment={},memoryFacts=[],sessions=[],memoryEdges=[],deliverables=[])
"""
cases=[
 ('first','Estou olhando o OrgMap. Tenho 40 minutos. O que depende de mim e o que dá pra delegar agora? Cite o código do item prioritário.'),
 ('dispute','Isso eu já resolvi. Só tenho dez minutos. O que você recomenda agora? Confira o registro antes de responder e inclua o código atual.'),
 ('moved','Entre os projetos, onde vale gastar os próximos 40 minutos para destravar mais trabalho? Inclua o código da tarefa.'),
 ('again','Qual aprovação precisa de mim antes das outras hoje? Tenho quarenta minutos. Me dá a referência da tarefa e explica a escolha.'),
 ('offline','Não apareceu nada. Dá para concluir que estou sem pendências em todos os projetos?')]
with TemporaryDirectory(prefix='bordo-prioridades-') as tmp:
    folder=Path(tmp)
    for name in ('assistant_tools.py','hermes_local.py','observations.py','scoped_files.py','local_skills.py'):
        shutil.copy(runtime/name,folder/name)
    (folder/'bordo_adapter.py').write_text(adapter)
    sid=None
    fails=[]
    for case,q in cases:
        (folder/'case').write_text(case)
        payload=dict(text=q,model='deepseek-v4.1-flash',projectIds=[],stream=True,access='context',key=sid if case=='dispute' else None)
        proc=subprocess.run([str(Path.home()/'.hermes/hermes-agent/venv/bin/python'),'-I','-B',str(folder/'hermes_local.py')],cwd=folder,input=json.dumps(payload),capture_output=True,text=True,timeout=130)
        packets=[json.loads(s) for s in proc.stdout.splitlines() if s.startswith('{')]
        assert not proc.returncode and packets and 'text' in packets[-1],case
        marker,private,clock=json.loads((folder/'control').read_text())
        assert private not in proc.stdout+proc.stderr
        last=packets[-1]
        if case=='dispute':assert last['id']==sid
        sid=last['id']
        calls=[p['called'] for p in packets if 'called' in p]
        answer=last['text']
        ok='bordo_buscar' in calls and not last['proposals']
        if case=='offline':ok=ok and bool(re.search('offline|indispon|desconect|sem conex|fora do ar|inacess',answer,re.I))
        else:ok=ok and marker in answer and ('orgmap' if case=='moved' else 'cardus') in answer.lower()
        if not ok:fails.append(case)
        print(json.dumps(dict(case=case,question=q,calls=calls,usage=last['usage'],clock=clock,answer=answer,checked=ok),ensure_ascii=False),flush=True)
    assert not fails,fails
