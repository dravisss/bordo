"""Read-only checks against the installed Mac runtime. Outputs aggregate evidence only."""
from pathlib import Path
import sys,json,plistlib,datetime,copy
app=Path('/Applications/Bordo.app/Contents')
sys.path.insert(0,str(app/'Resources/runtime'))
from bordo_adapter import load_dataset
from assistant_tools import Desk,FIELDS
data=load_dataset()
build=plistlib.loads((app/'Info.plist').read_bytes())['CFBundleVersion']
all_desk=Desk(data,[])
out=[]
for kind in FIELDS:
    allowed=all_desk.projects
    raw=(data['environment'] if kind in ('worktrees','processes') else data).get(kind,[])
    if kind=='projects':expected=sum(not r.get('private') for r in raw)
    elif kind=='rooms':expected=sum(bool(r.get('projectIds')) and all(p in allowed for p in r['projectIds']) for r in raw)
    elif kind in ('skills','memoryEdges'):expected=None
    else:expected=sum(r.get('projectId') in allowed or (kind=='tasks' and not r.get('projectId') and r.get('source') in ('Captura rápida','Barra do Mac') and r['id'].startswith('t-')) for r in raw)
    offset=0;count=0;pages=0;bad=0;sample=None
    while True:
        response=json.loads(all_desk.search(dict(collection=kind,offset=offset)))
        page=response['items'];assert len(page)<=12
        pages+=1;count+=len(page)
        for item in page:
            if item.get('projectId') and item['projectId'] not in allowed:bad+=1
            if kind=='projects' and item['id'] not in allowed:bad+=1
            if item.get('projectId') and not sample:sample=item['projectId']
        if response['next'] is None:break
        assert response['next']==offset+12
        offset=response['next']
    assert bad==0 and count==response['total'] and (expected==None or count==expected),(kind,count,expected)
    if sample:
        filtered=json.loads(Desk(data,[sample]).search(dict(collection=kind)))
        assert all(r.get('projectId')==sample for r in filtered['items'])
    checked=bool(count and expected is not None)
    out.append(dict(operacao='busca.'+kind,tipo='mac',estado='verificada' if checked else 'parcial',versao='Bordo '+str(build),pergunta='Enumerar '+kind+' por páginas de 12, excluindo projetos privados.',escopo='Todos e recorte por projeto quando há projectId',modelo='Sem modelo · contrato da ferramenta',ferramentas='bordo_buscar',referencias='Índice do Mac · '+str(data['generatedAt']),antes='Índice com '+str(len(raw))+' registros brutos',depois=f'{count} resultados em {pages} páginas. Nenhum projectId fora do escopo.',teste='python3 -B tests/index_acceptance.py · runtime assinado instalado, leitura direta',evidencia='Paginação, tamanho e escopo conferidos. '+('Total confrontado com a coleção de origem.' if checked else 'Coleção vazia ou sem contagem independente.'),limites='Teste da ferramenta interna. Não atesta a seleção feita pelo modelo.'))
    print(kind,count,pages,checked,flush=True)
Path(__file__).resolve().parents[1].joinpath('auditoria/provas/indice-mac.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
