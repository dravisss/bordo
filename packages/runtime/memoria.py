"""Índice temporal local. Uma nova revisão só aparece quando muda a evidência."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import time
import unicodedata
from contextlib import closing

DIR = Path.home() / 'Library/Application Support/BordoEstudo3'
DB = DIR / 'memoria.sqlite3'
DAY = 86400
def norm(x):
    return ''.join(c for c in unicodedata.normalize('NFD',str(x).casefold()) if not unicodedata.combining(c))

def stamp(raw):
    if not raw: return 0
    if isinstance(raw,(int,float)): return int(raw)
    try:
        s=re.sub(r'([+-]\d\d)$',r'\1:00',str(raw).replace('Z','+00:00'))
        return int(dt.datetime.fromisoformat(s).timestamp())
    except (ValueError,OverflowError,OSError): return 0

def txt(x):
    return re.sub(r'(?i)(bearer\s+|(?:api[_-]?key|password|secret|senha|token)\s*[:=]\s*|sk-)\S+', '[protegido]', ' '.join(str(x or '').split()))[:380]

def digest(x):
    return hashlib.sha256(x.encode()).hexdigest()[:28]

def commits(roots,sessions):
    """A small, read-only sample. Re-read only roots with session evidence."""
    found=[]
    start=time.monotonic()
    visited=set()
    for s in sessions:
        path=s.get('root')
        if path in visited or path not in roots or not (Path(path)/'.git').exists(): continue
        if time.monotonic()-start>1.6: break
        visited.add(path)
        try:
            result=subprocess.run(['/usr/bin/git','--no-pager','--no-optional-locks','-C',path,'log','--no-show-signature','-8','--format=%H%x09%ct%x09%s'],stdin=subprocess.DEVNULL,capture_output=True,timeout=.5,env=dict(os.environ,GIT_TERMINAL_PROMPT='0',GIT_NO_LAZY_FETCH='1'))
            for row in result.stdout.decode('utf8','replace').splitlines():
                cid,t,subject=row.split('\t',2)
                if re.fullmatch('[0-9a-f]{40,64}',cid):
                    found.append(dict(root=path,id=cid,t=int(t),title=txt(subject)))
        except (OSError,ValueError,subprocess.TimeoutExpired): pass
    return found

def facts(archive,sessions,git):
    for s in sessions:
        key='session:'+s['tool']+':'+s['id']
        yield key,'session',s['root'],s.get('t') or 0,txt(s['title']),s['tool'],s['id']
        for ref in s.get('refs') or []:
            yield 'file:'+digest(key+ref),'artifact',s['root'],s.get('t') or 0,txt(Path(ref).name),key,ref
    for g in git:
        yield 'git:'+digest(g['root']+g['id']),'commit',g['root'],g['t'],g['title'],'Git',g['id']
    if not archive.get('online'): return
    for p in archive['projects']:
        yield 'project:'+p['id'],'project',p['id'],stamp(p.get('updated_at')),txt(p['name']),p['status'],p['id']
    for t in archive['tasks']:
        yield 'task:'+t['id'],'task',t.get('project_id') or '',stamp(t.get('updated_at')),txt(t['title']),t['status'],t['id']
    for e in archive['events']:
        k='event:'+digest(json.dumps(e,sort_keys=True))
        yield k,'event',e.get('project_id') or '',stamp(e.get('created_at')),txt(e.get('text')),str(e.get('type') or 'Bordo'),k
    for edge in archive.get('graph',{}).get('edges',[]):
        yield 'edge:'+edge['id'],'edge',edge['source'],stamp(edge.get('created_at')),edge['type'],edge['origin'],edge['target']

def write(db, entries, now):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS revisions(
      seq INTEGER PRIMARY KEY, entity TEXT NOT NULL, kind TEXT NOT NULL, project TEXT NOT NULL,
      happened INTEGER NOT NULL, label TEXT NOT NULL, source TEXT NOT NULL, ref TEXT NOT NULL,
      recorded INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS rev_entity ON revisions(entity,seq);
    CREATE INDEX IF NOT EXISTS rev_project ON revisions(project,happened);
    CREATE TABLE IF NOT EXISTS current_revision(entity TEXT PRIMARY KEY, seq INTEGER NOT NULL);
    """)
    with db:
        db.execute('BEGIN IMMEDIATE')
        old={r[0]:r[1:] for r in db.execute('SELECT r.entity,kind,project,happened,label,source,ref FROM current_revision c JOIN revisions r ON c.seq=r.seq')}
        changed=0
        for row in entries:
            key=row[0]
            if old.get(key)==row[1:]:continue
            old[key]=row[1:]
            cur=db.execute('INSERT INTO revisions(entity,kind,project,happened,label,source,ref,recorded) VALUES(?,?,?,?,?,?,?,?)',(*row,now))
            db.execute('INSERT OR REPLACE INTO current_revision VALUES(?,?)',(key,cur.lastrowid))
            changed+=1
    return changed

def snapshot(archive,sessions,roots):
    now=int(time.time())
    git=commits(roots,sessions)
    try:
        DIR.mkdir(mode=0o700,parents=True,exist_ok=True)
        if DB.is_symlink():raise OSError()
        fd=os.open(DB,os.O_CREAT|os.O_APPEND|os.O_WRONLY|os.O_NOFOLLOW,0o600)
        os.close(fd)
        with closing(sqlite3.connect(DB,timeout=2)) as db:
            n=write(db,facts(archive,sessions,git),now)
            count,first=db.execute('SELECT count(*),min(recorded) FROM revisions').fetchone()
            # Only superseded evidence is added to the UI. Current rows are in acervo.json.
            changes=[dict(zip(('entity','kind','project','t','title','source','ref','recorded'),r))
                for r in db.execute("""SELECT r.entity,kind,project,happened,label,source,ref,recorded
                FROM revisions r JOIN current_revision c ON c.entity=r.entity WHERE c.seq<>r.seq
                ORDER BY r.seq DESC LIMIT 800""")]
        return dict(git=git,count=count,changed=n,first=first,changes=changes,at=now)
    except (sqlite3.Error,OSError,ValueError,KeyError,TypeError) as e:
        return dict(git=git,changes=[],error=type(e).__name__)

def asof(db,happened,recorded,all_changes=False):
    params=[happened,recorded]
    cond='happened<=? AND recorded<=?'
    sql='SELECT * FROM revisions WHERE '+cond
    if not all_changes:
        sql='SELECT * FROM revisions WHERE seq IN (SELECT max(seq) FROM revisions WHERE '+cond+' GROUP BY entity)'
    names='seq entity kind project happened label source ref recorded'.split()
    return [dict(zip(names,r)) for r in db.execute(sql+' ORDER BY happened DESC,seq DESC',params)]

def query(args):
    import argparse
    ap=argparse.ArgumentParser(prog='bordo3 '+args[0],description='Consulta local. Horários no fuso do Mac.')
    ap.add_argument('termos',nargs='*')
    ap.add_argument('--at',help='Data do fato YYYY-MM-DD')
    ap.add_argument('--known',help='Data de leitura YYYY-MM-DD')
    ap.add_argument('--limit',type=int,default=40)
    ap.add_argument('--kind',choices=['session','commit','project','task','event','edge','artifact'])
    opt=ap.parse_args(args[1:])
    def cut(s):
        if not s:return int(time.time())
        try:return int(dt.datetime.strptime(s,'%Y-%m-%d').replace(hour=23,minute=59,second=59).timestamp())
        except ValueError:ap.error('Use YYYY-MM-DD')
    if not DB.is_file():ap.error('Atualize o índice no aplicativo para iniciar a memória.')
    with closing(sqlite3.connect(DB.as_uri()+'?mode=ro',uri=True)) as db:
        rows=asof(db,cut(opt.at),cut(opt.known),args[0]=='history')
    projects={}
    for r in rows:
        if r['kind']=='project':projects.setdefault(r['project'],r['label'])
    for r in rows:
        r['project_name']=projects.get(r['project'],Path(r['project']).name)
        if r['kind']=='edge':r['target_name']=projects.get(r['ref'],r['ref'])
    def match(r):
        text=norm(' '.join(str(x) for x in r.values()))
        return (not opt.kind or opt.kind==r['kind']) and all(norm(t) in text for t in opt.termos)
    records=[r for r in rows if match(r) and not (opt.at and not r['happened'])]
    if args[0]=='related': records=[r for r in records if r['kind']=='edge']
    if args[0]=='decisions': records=[r for r in records if r['kind']=='event' and re.search(r'\b(decisao|decidid[oa]|aprovad[oa]|rejeitad[oa]|decision)\b',norm(r['label']+' '+r['source']))]
    out={'at':opt.at,'known':opt.known,'total':len(records),'records':records[:max(1,min(opt.limit,2000))],
         'coverage':'Observações do índice. Ausência não comprova exclusão. Datas em segundos Unix. Relações derived são hipóteses.'}
    if args[0]=='decisions':out['coverage']+=' Correspondências de texto para revisar, sem confirmação automática.'
    if args[0]=='suggest':
        if not opt.termos:ap.error('Informe o nome ou caminho do projeto.')
        evidence=next((r for r in records if r['kind']=='task' and r['source']=='doing'),None) or next((r for r in records if r['kind']=='session'),None)
        out['suggestion']='Conferir a conclusão de “'+evidence['label']+'” na fonte.' if evidence else 'Sem evidência suficiente. Revise o escopo.'
        out['evidence']=evidence
        out['method']='Regra local, sem enviar a um provedor.'
    return out
