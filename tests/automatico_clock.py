"""Persiste em diretório descartável, usa dados sintéticos e avança o relógio sem alterar o Mac."""
import json,sys,tempfile,time
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(sys.argv[1]).resolve()))
import automatico as a
with tempfile.TemporaryDirectory(prefix='bordo-qa-') as tmp,patch('paridade.legacy',return_value={}),patch('bordo_adapter.read_json',return_value={}),patch.object(a.time,'time') as clock:
    a.STORE=Path(tmp)
    now=int(time.time_ns()/1_000_000_000)
    clock.return_value=now
    roots=[f'/local/qa{i}' for i in range(8)]
    def index(rev):
        (a.STORE/'acervo.json').write_text(json.dumps(dict(projects=[dict(root=r) for r in roots],
            sessions=[dict(tool='Codex',id=str(i),root=r,t=now,title='Analisar tempos de espera '+str(rev)) for i,r in enumerate(roots)])))
    calls=[]
    def run(n,mode='run',paused=False,private=False):
        root=roots[n]
        req=dict(action=mode,project=root,roots=[root],saved=json.dumps(dict(mode='real',automatico=dict(allowed={root:[root]},paused=paused),privateProjects={root:private})))
        def invoke(rows):
            calls.append(n)
            return dict(sinal='Teste',passo='Medir',medida='Duração',recs=[])
        return a.handle(req,invoke)
    index(1)
    assert run(0,paused=True).get('error') and run(0,private=True).get('blocked') and not calls
    assert run(0)['fresh']
    index(2)
    clock.return_value=now+21599
    assert not run(0)['fresh'] and len(calls)==1
    clock.return_value=now+21600
    assert run(0)['fresh'] and len(calls)==2
    for i in range(1,5):assert run(i)['fresh']
    assert run(5)['used']==6 and len(calls)==6
    assert run(5,'manual')['manualUsed']==1 and run(5,'check')['used']==6
    clock.return_value=now+86401
    assert run(6)['fresh'] and len(calls)==8
    assert run(0)['fresh'] and len(calls)==8
    print('OK pausa, privacidade, intervalo de 6h, cota móvel de 24h, análise manual, renovação e deduplicação')
