"""Real economical clients, local tool loop, synthetic catalogue."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json,subprocess,shutil,secrets,sys
base=Path(__file__).resolve().parents[1]/'packages/runtime'
models=dict(Claude='haiku',Codex='gpt-6-luna',Antigravity='gemini-helium-low')
errors=[]
with TemporaryDirectory() as temp:
 path=Path(temp)
 for name in ('turn.py','agent_exchange.py','assistant_tools.py','observations.py'):shutil.copy(base/name,path/name)
 for client in sys.argv[1:] or models:
    marker=secrets.token_hex(5)
    (path/'bordo_adapter.py').write_text('def load_dataset():return '+repr(dict(projects=[dict(id='p1',name='Violeta',nextStep=marker)],tasks=[],generatedAt='2026-12-27')))
    payload=dict(tool=client,model=models[client],id='',effort='low',stream=True,access='context',cwd=str(Path.home()/'Apps/Bordo/Prototipo3/Teste'),projectIds=[],text='Consulte pelo Bordo o projeto Violeta. Responda só com o código do próximo passo, sem executar ações ou abrir arquivos.')
    p=subprocess.Popen(['/usr/bin/python3','-B',str(path/'turn.py')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    try:out=p.communicate(json.dumps(payload),timeout=110)[0]
    except subprocess.TimeoutExpired:p.terminate();p.wait(timeout=10);errors.append(client);print('timeout',client,flush=True);continue
    rows=[json.loads(line) for line in out.splitlines() if line]
    last=rows[-1] if rows else {}
    ok=marker in last.get('text','') and 'bordo_buscar' in last.get('toolsUsed',[])
    print(client,ok,last.get('toolsUsed'),last.get('error'),sum(bool(x.get('delta')) for x in rows),flush=True)
    if not ok:errors.append(client)
sys.exit(bool(errors))
