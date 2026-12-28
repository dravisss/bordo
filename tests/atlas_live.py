"""Hermes real, índice isolado e dados gerados só depois de iniciar o cliente."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json,os,shutil,subprocess
runtime=Path('/Applications/Bordo.app/Contents/Resources/runtime')
if os.getenv('BORDO_SOURCE')=='1':runtime=Path(__file__).resolve().parents[1]/'packages/runtime'
adapter="""
from pathlib import Path
import secrets,json
def load_dataset():
    control=Path(__file__).with_name('control')
    if not control.exists():control.write_text(json.dumps([secrets.token_hex(4),secrets.token_hex(8)]))
    marker,hidden=json.loads(control.read_text())
    def link(a,b,origin='declared',kind='blocks'):
        return dict(id='link-'+a+b,source=a,target=b,type='relates_to',label=kind,origin=origin,evidence=['Dependência registrada'])
    return dict(generatedAt='2026-12-27T09:00:00Z',apiOnline=True,environment={},
        projects=[dict(id='a',name='Acervo',root='/ensaio'),dict(id='p',private=True,name=hidden,root='/privado')],
        tasks=[dict(id='api-task-'+i,title=t,projectId='p' if i=='p' else 'a',status='open') for i,t in
             [('x','Validar minuta'),('y','Diagramar manual'),('z','Imprimir lote '+marker),('w','Gravar áudio'),('p',hidden)]],
        memoryEdges=[link('x','y'),link('z','y',kind='depends_on'),link('z','x'),link('x','w','derived'),link('y','p')])
"""
if __name__=='__main__':
 with TemporaryDirectory(prefix='bordo-atlas-') as tmp:
    root=Path(tmp)
    for name in ('assistant_tools.py','hermes_local.py','observations.py','scoped_files.py','local_skills.py'):
        shutil.copy(runtime/name,root/name)
    (root/'bordo_adapter.py').write_text(adapter)
    q='Se eu adiar Validar minuta, o que fica bloqueado? Indique a cadeia com títulos completos e código do lote, se há ciclo e o que é apenas sinal. Mostre no mapa do Atlas.'
    proc=subprocess.run([str(Path.home()/'.hermes/hermes-agent/venv/bin/python'),'-I','-B',str(root/'hermes_local.py')],
        cwd=root,input=json.dumps(dict(text=q,model='deepseek-v4.1-flash',projectIds=[],stream=True,access='context')),
        capture_output=True,text=True,timeout=150,check=True)
    marker,hidden=json.loads((root/'control').read_text())
    assert hidden not in proc.stdout+proc.stderr
    packets=[json.loads(s) for s in proc.stdout.splitlines() if s.startswith('{')]
    calls=[p['called'] for p in packets if 'called' in p]
    last=packets[-1]
    text=last['text'].casefold()
    print(calls,last['usage'],last['text'][:650],last['proposals'],flush=True)
    assert 'bordo_impacto' in calls and all(v in text for v in [marker,'diagramar','imprimir','gravar','ciclo'])
    assert len(last['proposals'])==1 and last['proposals'][0]==dict(op='atlasImpact',direct=True,args=dict(taskId='api-task-x'))
    assert {'api-task-x','api-task-y','api-task-z'}<={x['id'] for x in last['references']}
