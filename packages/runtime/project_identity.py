"""Confirmed identity is independent of checkout. Suggestions never change access."""
from pathlib import Path

APP='bordo-next-63a3b0'
API='bordo-136dc4'

def unify(projects,ids,names,api,saved,home):
    by={p['id']:p for p in projects}
    a,b=by.get(APP),by.get(API)
    if not a or not b or a['root']!=str(home/'Apps/Bordo/bordo-next') or b['root']!=str(home/'Projects/bordo'):
        return {}
    if a.get('private') or b.get('private'):
        a['private']=b['private']=True
        return {}
    a.update(name='Bordo',aliases=['Bordo Next'],legacyIds=[API],
             repositories=[dict(label='Aplicativo',path=a['root']),dict(label='API e CLI',path=b['root'])],
             roots=list(dict.fromkeys(a['roots']+b['roots'])),pinned=a['pinned'] or b['pinned'],
             tags=sorted(set(a['tags']+b['tags'])),createdAt=min(a['createdAt'],b['createdAt']),
             updatedAt=max(a['updatedAt'],b['updatedAt']))
    for field in ('apiId','apiFields','nextStep','context','legacyContext'):
        if b.get(field): a[field]=b[field]
    for root in a['roots']:ids[root],names[root]=APP,'Bordo'
    for k,v in api.items():
        if v==API:api[k]=APP
    projects.remove(b)
    for k in ('projectRules','next','context'):
        if API in saved.get(k,{}):saved[k].setdefault(APP,saved[k][API])
    order=(saved.get('sidebarConfig') or {}).get('itemOrder',{})
    if 'pinned' in order:order['pinned']=list(dict.fromkeys(APP if x==API else x for x in order['pinned']))
    return {API:APP}

def normalize(req,data):
    redirect=data.get('projectRedirects',{})
    if not redirect:return req
    out=dict(req)
    if isinstance(req.get('projectId'),str):out['projectId']=redirect.get(req['projectId'],req['projectId'])
    ids=req.get('projects')
    if isinstance(ids,list) and all(isinstance(x,str) for x in ids) and len(set(ids))==len(ids):
        out['projects']=list(dict.fromkeys(redirect.get(k,k) for k in ids))
    return out

def portfolio(projects,sessions,tasks,facts):
    from collections import Counter
    from curation import visible,key
    import re
    counts=Counter(s['projectId'] for s in sessions if visible(s))
    tracked={t.get('projectId') for t in tasks+facts}
    for p in projects:
        name=p['name'].casefold()
        if p.get('root','').startswith('claude-external:'):kind='Origem de conversas'
        elif p.get('repositories'):kind='Produto'
        elif re.search(r'(^|[- ·])(infra|devops|monitor|servidor|vps|backups?)([- ·]|$)',name):kind='Infraestrutura'
        elif re.search(r'(^|[- ·])(testes?|demo|sandbox|experimento|prototipo|protótipo|playground)([- ·]|$)',name):kind='Experimento'
        elif re.search(r'(^|[- ·])(cli|mcp|skills?|plugin|sdk|tools?|utilitário)([- ·]|$)',name):kind='Ferramenta'
        elif p.get('apiId') or counts[p['id']] or p['id'] in tracked or p.get('pinned'):kind='Projeto'
        else:kind='Pasta sem atividade'
        p['projectKind']=kind
        p['portfolioHidden']=kind in ('Pasta sem atividade','Origem de conversas') and not p.get('pinned') and p['id'] not in tracked
    index={key(q['name']):q for q in projects if not q.get('private')}
    for p in projects:
        if p.get('private'):continue
        for other in [index.get(k) for k in [key(Path(r).name) for r in p.get('roots',[])]+[key(p['name'])[8:]]]:
            if not other:continue
            if p is other or other.get('private') or p.get('familyId') or p.get('possibleAlias'):continue
            short=key(other['name'])
            if len(short)>=6 and (short in {key(Path(r).name) for r in p.get('roots',[])} or key(p['name'])=='seriedos'+short):
                p['possibleAlias']=other['name']
