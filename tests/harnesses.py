"""Teste real opcional. Somente marcadores artificiais, modelos econômicos e pasta isolada."""
import json,subprocess,sys,secrets,signal,os
from pathlib import Path
runtime=Path(sys.argv[1]).resolve()
folder=Path.home()/'Apps/Bordo/Prototipo3/Teste'
sys.path.insert(0,str(runtime))
from bordo_adapter import slug_id
models={'Hermes':'deepseek-v4.1-flash','Codex':'gpt-6-luna','Claude':'haiku','Antigravity':'gemini-helium-low'}
def turn(tool,prompt,mode='context',sid=''):
    p=subprocess.Popen(['/usr/bin/python3','-B',str(runtime/'turn.py')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    try:
        out=p.communicate(json.dumps(dict(tool=tool,text=prompt,cwd=str(folder),projectIds=[slug_id(str(folder))],delegated=True,model=models[tool],effort='low',access=mode,stream=True,id=sid)),timeout=90)[0]
    except subprocess.TimeoutExpired:
        p.terminate();p.wait(timeout=10);return dict(error='timeout')
    rows=[json.loads(line) for line in out.splitlines() if line.strip()]
    result=rows[-1] if rows else {'error':'sem resposta'}
    print(tool,models[tool],'deltas',sum(bool(r.get('delta')) for r in rows),'tools',len(result.get('toolsUsed',[])),'id',bool(result.get('id')),'erro',str(result.get('error',''))[:100],flush=True)
    return result
errors=[]
for tool in sys.argv[2:] or models:
    marker=secrets.token_hex(4)
    fn=folder/'bordo-paridade-leitura.txt'
    try:
        with fn.open('x') as f:f.write(marker)
    except FileExistsError:raise SystemExit('Teste já em andamento')
    try:
        r=turn(tool,'Use a ferramenta de leitura para ler somente bordo-paridade-leitura.txt na pasta atual. Responda somente com o conteúdo e os números de 1 a 8. Não altere nada.','inspect')
        ok=marker in r.get('text','') and bool(r.get('id'))
        print(tool,'leitura',ok,flush=True)
        if not ok:errors.append(tool)
    finally:fn.unlink(missing_ok=True)
    if ok and tool=='Hermes':
        r2=turn(tool,'Sem usar ferramentas, qual era o código da mensagem anterior? Responda só o código.',sid=r['id'])
        same=r2.get('id')==r['id'] and marker in r2.get('text','')
        print('Retomada Hermes',same,flush=True)
        if not same:errors.append('retomada')
        if same and 'Codex' in (sys.argv[2:] or models):
            response=turn('Codex','Resposta anterior do Hermes: '+marker+'. Inverta a ordem dos caracteres do código. Responda só o código invertido.')
            review=marker[::-1] in response.get('text','')
            print('Hermes → Codex',review,flush=True)
            if not review:errors.append('handoff')
sys.exit(bool(errors))
