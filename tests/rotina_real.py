"""One real Hermes call through the installed runtime. Only invented titles, no production index or schedule."""
import json,sys,time,tempfile
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,"/Applications/Bordo.app/Contents/Resources/runtime")
import automatico as a

assert a.MODEL == 'deepseek-v4.1-flash'
now=int(time.time())
clock=datetime.fromtimestamp(now).strftime("%H:%M")
roots=["/sandbox/qa"]
settings=dict(mode="real",automatico=dict(dailyAt=clock,since=now-90,allowed={"QA":roots}))
req=dict(action="run",project="QA",roots=roots,saved=json.dumps(settings))
with tempfile.TemporaryDirectory(prefix='bordo-rotina-') as tmp,patch('paridade.legacy',return_value={}),patch('bordo_adapter.read_json',return_value={}),patch.object(a,'STORE',Path(tmp)):
    (a.STORE/'acervo.json').write_text(json.dumps(dict(projects=[dict(name='QA',root=roots[0])],
        sessions=[dict(tool='Claude',id='qa',t=now,root=roots[0],title='Entrega bloqueada até aprovação do roteiro. Prazo termina hoje.')])))
    first=a.handle(req)
    assert first.get('fresh'),first.get('failure') or first.get('error')
    assert first['result']['sources']==['Claudeqa']
    print(a.MODEL,first['routineId'],first['used'],first.get('notice'),first['result']['usage'],flush=True)
    assert first.get('notice',{}).get('source')=='Claudeqa'
    assert 'claude' not in first['notice']['action'].lower()
    second=a.handle(req,lambda _:sys.exit('Segunda invocação inesperada'))
    assert second['used']==1 and second['fresh'] and 'notice' not in second
    assert second['history'][0]['status']=='concluída'
    print('OK ciclo repetido silencioso, histórico e fonte confirmados')
