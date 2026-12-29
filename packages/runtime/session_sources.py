"""Explicit, read-only session origins. Never grant filesystem access or infer from basename."""
import unicodedata
from pathlib import Path

def bindings(home):
    return {
        home/'Documents/2ndBrain/20 Areas/Trabalho/PESCA':str(home/'Apps/PESCA-produto'),
        home/'Documents/OrgNet':'api://bordo/30d9544c-44d9-4271-b944-8c5390b83867',
        home/'Documents/2ndBrain/10 Projetos/🌿 Cultivo/História do Brasil':'api://bordo/582c8016-f2d7-4d80-988e-8f4f58ccfc3d',
    }

def origins(home,roots):
    return {unicodedata.normalize('NFC',str(path)):dest for path,dest in bindings(home).items()
            if (dest in roots or dest.startswith('api://')) and path.is_dir() and path.resolve()==path}

def match(cwd,table):
    if not cwd or not cwd.startswith('/') or '..' in Path(cwd).parts:return None
    path=unicodedata.normalize('NFC',cwd)
    for root,dest in table.items():
        if path==root or path.startswith(root+'/'):
            if unicodedata.normalize('NFC',str(Path(cwd).resolve()))==path.rstrip('/'):return dest
    return None

def append_verified(projects,sessions,environment,saved):
    from live_memory import valid
    from datetime import datetime,timezone
    from knowledge_topics import tags
    import sqlite3
    try:
        _,extra=valid(dict(projects=projects,sessions=sessions,environment=environment,
                           sessionAssignments=saved.get('sessionAssignments',{})))
    except (ValueError,KeyError,TypeError,OSError,sqlite3.Error):
        return
    # Only read display names after the original title and access checks passed.
    from catalogo_sql import query
    from identity_sources import SENSITIVE
    from knowledge import scrub
    ids = sorted({s['id'] for s in extra if s['tool']=='Codex'})
    labels = {}
    for offset in range(0,len(ids),400):
        batch = ids[offset:offset+400]
        sql = 'select id,name from threads where archived=0 and id in (' + ','.join('?' for _ in batch) + ')'
        for sid,name in query(Path.home()/'.codex/state_5.sqlite', sql, batch):
            if name and name.strip() and not SENSITIVE.search(name):
                labels[sid] = scrub(name)[:125]
    known={s['uid'] for s in sessions}
    owners={p['id']:p for p in projects if p.get('private') is False and p.get('status')=='active'}
    for item in extra:
        uid=item['uid']
        p=owners.get(item['projectId'])
        if not p or uid in known:continue
        known.add(uid)
        if item['tool']=='Codex' and labels.get(item['id']):
            item=dict(item,title=labels[item['id']])
        s=dict(item,recovered=True,subject=item['tool'],familyName=p.get('familyName',p['name']),
               familyId=p.get('familyId',p['id']),topics=tags(item['title']),
               favorite=bool(saved.get('sessionFavorites',{}).get(uid)),
               memoryLabel='Recuperada',memoryReason='Origem verificada pela memória do Bordo')
        if s.get('memoryKind')=='work':
            age=max(0,(datetime.now(timezone.utc)-datetime.fromisoformat(s['updatedAt'].replace('Z','+00:00'))).days)
            s.update(inProgress=age<7,memoryScore=max(0,30-age)+40*s['favorite'])
            p['lastActivityAt']=max(p.get('lastActivityAt') or '',s['updatedAt'])
            if age<14:p['activity14d'][13-age]=min(5,p['activity14d'][13-age]+1)
        sessions.append(s)
    sessions.sort(key=lambda s:s.get('updatedAt',''),reverse=True)
