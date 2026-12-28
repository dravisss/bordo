"""Compatibilidade de leitura com o acervo do Bordo 3. Nunca altera os arquivos antigos."""
import json, plistlib, re
from pathlib import Path
from collections import defaultdict

def legacy():
    try:
        with (Path.home()/'Library/Preferences/local.ravi.bordo.estudo3.plist').open('rb') as f:
            return json.loads(plistlib.load(f).get('state','{}'))
    except (OSError,ValueError,plistlib.InvalidFileException):
        return {}

def regroup(raw, previous, saved):
    groups = defaultdict(list)
    links = {**previous.get('links',{}), **saved.get('links',{})}
    for p in raw:
        name = p['name']
        key = links.get(p['root']) or ('Cardus' if re.match('^cardus(-|$)',name,re.I) else 'PESCA' if name.startswith('PESCA') else 'OrgMap' if name=='OrgMap-design-lab' else name)
        groups[key].append(p)
    result=[]
    for name, items in groups.items():
        items.sort(key=lambda x:(x['name'].casefold()!=name.casefold(),len(x['root']),x['root']))
        result.append(dict(name=name,root=items[0]['root'],roots=[p['root'] for p in items]))
    return result

def migrate_rooms(rows, ids, names, iso):
    result=[]
    for r in rows:
        key=r['key']
        events=[]
        for i,e in enumerate(r.get('events',[])):
            who=e.get('who')
            is_user=who=='Você'
            events.append(dict(id=f'{key}-{i}',role='user' if is_user else 'assistant',
                agent=None if is_user else who,text=(e.get('rawText') if is_user else None) or e.get('text',''),
                createdAt=iso(e.get('at')),model=e.get('model'),originSessionId=r.get('ids',{}).get(who)))
        projects=[names[n] for n in r.get('projects',[]) if isinstance(n,str) and n in names]
        if not projects and r.get('cwd') in ids and r.get('scopeMode')!='all': projects=[ids[r['cwd']]]
        result.append(dict(id=key, title=r.get('title') or 'Conversa anterior',
            scopeMode='projects' if projects else 'all',projectIds=projects,participants=r.get('chain') or ['Hermes'],
            mode='parallel' if r.get('parallel') else 'sequential',messages=events,access='context',
            sessions=r.get('ids',{}),cwd=r.get('cwd') if projects else None,
            updatedAt=events[-1]['createdAt'] if events else iso(None)))
    return result
