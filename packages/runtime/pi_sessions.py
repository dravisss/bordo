"""Read-only Pi sources. Never interpret a caller-provided ID as a path."""
import json, re, hashlib
from pathlib import Path
from datetime import datetime
from catalogo_sql import query

HOME = Path.home()
UUID = r'[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'
PRIVATE = re.compile(r'(?i)\bdonna?\b|privad[oa]|confidencial|/(?:secrets|credentials)/')
ROAM = '''select a.session,c.conversation,json_extract(c.location,'$.folder'),
 c.name,c.lastActivityAt,c.archived,c.subagent,json_extract(c.model,'$.model'),t.archivedAt
 from "pi.sessions.store:pi.sessions.conversations" c
 join "pi.sessions.store:pi.sessions.agents" a using(agentThing)
 join "pi.things.store:pi.things.things" t on t.thing=c.agentThing'''
# The search index also calls inter-agent notifications "user". Check authorship
# against the durable worker log before treating any row as a human message.
AUTHORS = '''select id,json_extract(record,'$.kind'),json_extract(record,'$.data.author.kind')
 from "pi.harness.durable:entries" where conversation_id=? and id in ({})'''

def safe(path):
    return path.is_file() and path.resolve()==path

def allowed(cwd):
    return isinstance(cwd,str) and cwd.startswith('/') and '/.config/pi/profiles/' not in cwd and not PRIVATE.search(cwd) and '..' not in Path(cwd).parts

def desktop(home, wanted=None):
    base=home/'Library/Application Support/Pi/pis'
    for profile in ('default','goals-preview'):
        directory=base/profile
        store=directory/'server/store.sqlite'
        search=directory/'server/search.sqlite'
        if not safe(store) or not safe(search):continue
        deleted={s for s, in query(search,'select session from deleted_sessions')}
        rows=query(store,ROAM)
        parents={sid:str(cid) for sid,cid,_,_,_,_,child,_,_ in rows if not child}
        for sid,cid,cwd,name,at,arch,child,model,hidden in rows:
            uid=f'roam:{profile}:{sid}:{cid}'
            if wanted and uid!=wanted:continue
            if not re.fullmatch(UUID,str(sid)) or not str(cid).isdigit() or sid in deleted or not allowed(cwd):continue
            worker=directory/'workers'/sid/'store.sqlite'
            if not safe(worker):continue
            items=query(search,'''select entry,messageAt,role,text from messages where session=? and conversation=?
                             and role in ('user','assistant') order by entry''',(sid,str(cid)))
            authors={}
            for start in range(0,len(items),400):
                batch=[x[0] for x in items[start:start+400]]
                sql=AUTHORS.format(','.join('?' for _ in batch))
                for key,kind,author in query(worker,sql,[int(cid),*batch]):
                    if kind=='pi.assistant':authors[key]='assistant'
                    elif kind=='pi.harness.input' and author=='person':authors[key]='user'
            turns=[(key,ms/1000,role,text) for key,ms,role,text in items
                   if authors.get(key)==role and isinstance(ms,(int,float)) and isinstance(text,str)
                   and text.strip() and not PRIVATE.search(text)]
            if not turns:continue
            parent=parents.get(sid) if child else None
            yield dict(id=uid,cwd=cwd,native='Desktop',nativeSource='pi-preview' if profile!='default' else 'pi-roam',
                       title=name if name!='main' else '',archived=bool(arch or hidden),child=bool(child),
                       parentUid=f'pi:roam:{profile}:{sid}:{parent}' if parent else None,
                       model=model,t=max(int(at or 0)/1000,turns[-1][1])),turns

def cli(home,wanted=None):
    base=home/'.pi/agent/sessions'
    paths=base.glob('*/*.jsonl')
    if wanted:
        if not re.fullmatch('cli:'+UUID,wanted):return
        paths=base.glob('*/*'+wanted[4:]+'.jsonl')
    seen=set()
    for path in sorted(paths):
        try:
            if not safe(path):continue
            with path.open('rb') as stream:
                header=json.loads(stream.readline(65536))
                sid=header['id'];cwd=header['cwd']
                if header.get('type')!='session' or not allowed(cwd) or not re.fullmatch(UUID,sid):continue
                if not path.stem.endswith(sid) or sid in seen or (wanted and wanted!='cli:'+sid):continue
                title=model=''
                nodes={};leaf=None
                for line in stream:
                    try:
                        e=json.loads(line)
                        key=e.get('id')
                        if not isinstance(key,str):continue
                        turn=None
                        if e.get('type')=='session_info':title=e.get('name') or ''
                        if e.get('type')=='model_change':model=e.get('modelId')
                        if e.get('type')=='message':
                            msg=e['message'];role=msg.get('role')
                            if role in ('user','assistant'):
                                content=msg.get('content',[])
                                text=content if isinstance(content,str) else '\n'.join(
                                    b.get('text','') for b in content if b.get('type')=='text')
                                if text.strip() and not PRIVATE.search(text):
                                    stamp=datetime.fromisoformat(e['timestamp'].replace('Z','+00:00')).timestamp()
                                    turn=(key,stamp,role,text)
                        nodes[key]=(e.get('parentId'),turn)
                        leaf=key
                    except (ValueError,TypeError,KeyError,AttributeError):continue
                turns=[]
                while leaf in nodes:
                    leaf,turn=nodes.pop(leaf)
                    if turn:turns.append(turn)
                if not turns:continue
                turns.reverse()
                seen.add(sid)
                yield dict(id='cli:'+sid,cwd=cwd,native='CLI',nativeSource='pi-cli',title=title,
                           child=False,model=model,t=turns[-1][1]),turns
        except (OSError,ValueError,KeyError,TypeError,AttributeError):continue

def history(uid,home=HOME):
    source=cli if uid.startswith('cli:') else desktop
    return next((turns for row,turns in source(home,uid) if row['id']==uid),[])

def inventory(home,lookup,virtual):
    from knowledge import scrub
    from identity_sources import SENSITIVE
    for source in (desktop,cli):
        for row,turns in source(home):
            cwd=row['cwd']
            root=lookup(cwd)
            if not root:
                root='pi-external:'+row['native']
                virtual[root]='Pi · '+('Roam' if row['native']=='Desktop' else 'CLI')
                row['external']=True
            title=row['title'] or next((v for _,_,role,v in turns if role=='user' and not v.startswith('<') and not SENSITIVE.search(v)), '')
            row.update(tool='Pi',root=root,desktopOnly=True,messageCount=len(turns),t=int(row['t']),
                       title=scrub(' '.join(title.split()))[:140] if title and not SENSITIVE.search(title) else 'Pi · '+row['id'][-10:])
            yield row

def delta(uid,cursor,since):
    turns=[x for x in history(uid) if x[1]>=since]
    def stamp(n):
        return hashlib.sha256(json.dumps(turns[:n],ensure_ascii=False).encode()).hexdigest()
    n=cursor.get('offset',0)
    reset=bool(cursor) and (n>len(turns) or cursor.get('digest')!=stamp(n))
    if reset:n=0
    end=min(n+160,len(turns))
    return turns[n:end],dict(offset=end,digest=stamp(end)),end<len(turns),reset
