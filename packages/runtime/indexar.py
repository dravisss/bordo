import faulthandler
# Uma fonte parada não pode desabilitar as próximas atualizações.
faulthandler.dump_traceback_later(60,exit=True)
from fontes import extras
import json, sqlite3, pathlib, os, datetime, collections, urllib.parse
P=pathlib.Path
home=P.home()
data=home/'Library/Application Support/BordoEstudo3'
data.mkdir(mode=0o700,exist_ok=True)
os.umask(0o077)
roots={str(p):p.name for d in ['Apps','Projects'] for p in (home/d).iterdir() if p.is_dir() and not p.is_symlink() and not p.name.startswith('.') and p.name!='Bordo'}
labels={'cardus':'Cardus','PESCA-produto':'PESCA','PESCA':'PESCA · acervo','Atelie-Sonoro':'Ateliê Sonoro','bandolim':'Bandolim','bordo':'Bordo','agentic-design-lab':'Agentic Design Lab'}
# A pasta de autoria contém o monorepo e protótipos. Nunca a trate como
# alias do checkout da API em Projects, nem conceda escrita na pasta mãe.
author=home/'Apps/Bordo'
next_root=author/'bordo-next'
if (next_root/'package.json').is_file() and next_root.resolve()==next_root:
 roots[str(next_root)]='Bordo Next'
trial=author/'Prototipo3/Teste'
if trial.is_dir() and trial.resolve()==trial:
 roots[str(trial)]='Bordo · ensaios'
from session_sources import origins,match
session_origins=origins(home,roots)
def indexed_root(cwd):
 if not cwd:return None
 if str(trial) in roots and (cwd==str(trial) or cwd.startswith(str(trial)+'/')):
  return str(trial)
 if str(next_root) in roots and (cwd==str(author) or cwd.startswith(str(author)+'/')):
  return str(next_root)
 return next((k for k in roots if cwd==k or cwd.startswith(k+'/')),None) or match(cwd,session_origins)
sessions=[]
def add(tool,id,cwd,title,t):
 if not cwd:return
 root=indexed_root(cwd)
 if not root:return
 try:
  t=float(t)
  while t>1e11:t/=1000
 except:
  try:t=datetime.datetime.fromisoformat(str(t).replace('Z','+00:00')).timestamp()
  except:t=0
 label=' '.join((title or '').split())
 if label.startswith('Sua responsabilidade nesta equipe:'):
  label=label.split(':',1)[1].split('Referências locais e respostas anteriores',1)[0].strip()
 if label.startswith('Referências locais e respostas anteriores para consulta.'):
  label=label.partition('Pedido atual:')[2].strip()
 short=str(id).split('/')[-1]
 fallback=short[-6:] if tool=='Hermes' else short[:8]
 sessions.append(dict(tool=tool,id=str(id),root=root,cwd=cwd,title=label[:160] or tool+' · '+fallback,t=int(t)))
from catalogo_sql import query as read
codex_db=home/'.codex/state_5.sqlite'
columns={c[1] for c in read(codex_db,'pragma table_info(threads)')}
def column(name):
 return name if name in columns else 'NULL'
fields=','.join(map(column,('name','title','model','originator','agent_nickname','attached_thread_parent_id','archived','source')))
for sid,cwd,t,name,title,model,origin,agent,parent,archived,src in read(codex_db,'select id,cwd,updated_at,'+fields+' from threads'):
 n=len(sessions)
 add('Codex',sid,cwd,name or title,t)
 if len(sessions)>n:
  try: spawned=json.loads(src or '{}')['subagent']['thread_spawn']['parent_thread_id']
  except (ValueError,KeyError,TypeError): spawned=None
  sessions[-1].update(parentUid='codex:'+str(spawned or parent) if spawned or parent else None,model=model,child=bool(agent or parent or spawned),archived=bool(archived),native='Desktop' if origin in ('Codex Desktop','codex_work_desktop','orca_desktop') else 'CLI' if origin else 'Codex')
for f in [home/'.hermes/state.db',*home.glob('.hermes/profiles/*/state.db')]:
 columns={c[1] for c in read(f,'pragma table_info(sessions)')}
 activity='coalesce(last_activity_at,started_at)' if 'last_activity_at' in columns else 'started_at'
 for id,cwd,title,t,source,parent,count,archived in read(f,'select id,cwd,title,'+activity+','+','.join(map(column,('source','parent_session_id','message_count','archived')))+' from sessions'):
  n=len(sessions)
  add('Hermes',f.parent.name+'/'+id,cwd,title,t)
  if len(sessions)>n:
   sessions[-1].update(nativeSource=source,messageCount=count or 0,archived=bool(archived),parentUid='hermes:'+f.parent.name+'/'+str(parent) if parent else None,native='Desktop' if source in ('gui','desktop') else 'CLI' if source=='cli' else 'Hermes',child=source=='subagent')
# O catálogo nativo é uma fonte de sessões, inclusive quando não há mais JSONL.
# Não tornar um diretório externo uma raiz de acesso a arquivos do Bordo.
import re
virtual={}
desktop={}
claude_base=home/'Library/Application Support/Claude/claude-code-sessions'
log_base=home/'.claude/projects'
uuid_re=re.compile(r'[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}')
def inside(path,base):
 return path==base or str(path).startswith(str(base)+'/')
def timestamp(raw):
 try:
  t=float(raw or 0)
  while t>1e11:t/=1000
  return int(t) if 0<t<32503680000 else 0
 except (ValueError,TypeError,OverflowError):return 0
for f in claude_base.glob('*/*/local_*.json'):
 try:
  if not inside(f.resolve(),claude_base):continue
  x=json.loads(f.read_text())
  if not isinstance(x,dict) or x.get('sessionId')!=f.stem or not re.fullmatch('local_[A-Za-z0-9-]{1,64}',f.stem):continue
  sid=x.get('cliSessionId')
  if not isinstance(sid,str) or not uuid_re.fullmatch(sid):
   if not x.get('title') and not x.get('completedTurns'):continue
   sid=f.stem
  t=timestamp(x.get('lastActivityAt')) or timestamp(x.get('createdAt')) or int(f.stat().st_mtime)
  if sid in desktop and desktop[sid]['t']>t:continue
  desktop[sid]=dict(desktop=f.stem,title=x.get('title'),cwd=x.get('originCwd') or x.get('cwd'),t=t,archived=bool(x.get('isArchived')))
 except (OSError,ValueError,TypeError):continue
def log_header(f):
 cwd=title=routine=''
 with f.open('rb') as z:
  for _ in range(80):
   line=z.readline(250000)
   if not line:break
   try:d=json.loads(line)
   except ValueError:continue
   if not isinstance(d,dict):continue
   cwd=cwd or d.get('cwd')
   title=title or d.get('customTitle') or d.get('summary')
   if d.get('type')=='user' and not d.get('isMeta'):
    body=(d.get('message') or {}).get('content')
    if isinstance(body,list):body=next((x.get('text') for x in body if isinstance(x,dict) and x.get('type')=='text'),'')
    hit=re.match(r'^\s*<scheduled-task\s+name="([\w .-]{1,90})"',body or '') if isinstance(body,str) else None
    if hit:routine=hit[1]
    if cwd and title:break
 return cwd,title,routine
logs={}
for f in log_base.glob('*/*.jsonl'):
 try:
  if not uuid_re.fullmatch(f.stem) or f.parent.name.endswith('--claude-mem-observer-sessions') and f.stem not in desktop:continue
  if not inside(f.resolve(),log_base):continue
  if f.stem not in logs or f.stat().st_mtime>logs[f.stem].stat().st_mtime:logs[f.stem]=f
 except OSError:continue
for sid in sorted(set(desktop)|set(logs)):
 d=desktop.get(sid,{})
 f=logs.get(sid)
 routine='';loc=d.get('cwd');title=d.get('title');t=d.get('t',0)
 if f:
  try:
   t=max(t,int(f.stat().st_mtime))
   path,sub,routine=log_header(f)
   loc=loc or path;title=title or sub
  except OSError:pass
 if not isinstance(loc,str) or not loc.startswith('/'):loc=''
 if not d and (not loc or loc.startswith(('/private/tmp/','/tmp/'))):continue
 root=indexed_root(loc)
 row=dict(tool='Claude',id=sid,cwd=loc,t=t,title=' '.join(str(title or '').split())[:160] or 'Claude · '+sid[:8])
 if d:row.update(desktop=d['desktop'],archived=d['archived'])
 if f:row['logFolder']=f.parent.name
 if routine:row.update(nativeSource='scheduled',routine=routine)
 if not root:
  local=bool(loc and inside(P(loc),home))
  if not local:label='Remoto' if loc else 'Sem pasta'
  elif inside(P(loc),home/'Library/Application Support/Claude/scratch-workspaces'):label='Avulsas'
  elif inside(P(loc),home/'OpenBot/Agents'):label='OpenBot'
  else:label=P(loc).name or 'Sem pasta'
  root='claude-external:'+label
  virtual[root]='Claude · '+label
  row['external']=True
  if not local or not P(loc).is_dir() or P(loc).resolve()!=P(loc):row['desktopOnly']=True
 if not f or not uuid_re.fullmatch(sid):row['desktopOnly']=True
 row['root']=root
 sessions.append(row)
from pi_sessions import inventory as pi_inventory
sessions.extend(pi_inventory(home,indexed_root,virtual))
# Desktop, CLI e ACP podem ter catálogos separados ou compartilhar uma sessão.
ag_sources=collections.defaultdict(set)
ag_rows={}
for f in sorted(home.glob('.gemini/antigravity*/conversation_summaries.db')):
 cols={r[1] for r in read(f,'pragma table_info(conversation_summaries)')}
 # O Desktop espelha a CLI no SQLite sem expô-la na busca por conversa.
 origin="app_data_dir" if "app_data_dir" in cols else "''"
 source="source" if "source" in cols else "''"
 for id,title,t,w,origin_dir,kind in read(f,f'select conversation_id,title,last_modified_time,workspace_uris,{origin},{source} from conversation_summaries'):
  if not id or not uuid_re.fullmatch(id):continue
  mirrored=origin_dir=='antigravity-cli' or kind=='CORTEX_TRAJECTORY_SOURCE_CLI'
  ag_sources[id].add('antigravity-cli' if mirrored else f.parent.name)
  if not w or (id in ag_rows and ag_rows[id].get("t",0)>0):continue
  try:uris=json.loads(w)
  except (TypeError,ValueError):continue
  if not isinstance(uris,list):continue
  for uri in uris:
   if not isinstance(uri,str):continue
   cwd=urllib.parse.unquote(urllib.parse.urlparse(uri).path)
   count=len(sessions)
   add('Antigravity',id,cwd,title,t)
   if len(sessions)>count:
    if id in ag_rows:sessions.remove(ag_rows[id])
    ag_rows[id]=sessions[-1]
    break
for id,row in ag_rows.items():
 row.update(cli='antigravity-cli' in ag_sources[id],agDesktop='antigravity' in ag_sources[id],native='Desktop' if 'antigravity' in ag_sources[id] else 'CLI' if 'antigravity-cli' in ag_sources[id] else 'ACP')
for row in sessions:
 if match(row.get('cwd'),session_origins)==row['root']:row['sourceBinding']=True
sessions.sort(key=lambda s:-s['t'])
import re,time
paths=dict(read(home/'.codex/state_5.sqlite','select id,rollout_path from threads where archived=0'))
cache=data/'acervo.json'
try:old={s['id']:s for s in json.loads(cache.read_text())['sessions']}
except:old={}
groups=collections.Counter()
for s in sessions:
 if s['tool']!='Codex':continue
 k=s['root'];groups[k]+=1
 if groups[k]>8 or len([x for x in groups if groups[x]])>55:continue
 prev=old.get(s['id'],{})
 if prev.get('root')==k and prev.get('t')==s['t'] and 'answer' in prev:
  for field in ['answer','refs']:s[field]=prev.get(field,[])
  continue
 try:
  rollout=paths.get(s['id'])
  if not isinstance(rollout,str) or not rollout:continue
  p=P(rollout).resolve()
  if not str(p).startswith(str(home/'.codex/sessions')+'/'):continue
  with p.open('rb') as f:
   f.seek(max(0,p.stat().st_size-130000))
   for line in reversed(f.readlines()):
    if b'final_answer' not in line:continue
    try:r=json.loads(line)['payload']
    except:continue
    if r.get('role')!='assistant' or r.get('phase')!='final_answer':continue
    answer=' '.join(x.get('text','') for x in r.get('content',[]))
    if re.search(r'(?i)(password|senha|bearer |api[_-]?key|secret|sk-[\w-]{12}|token\s*[=:])',answer):break
    refs=[]
    home_prefix = re.escape(str(home) + '/')
    for ref in re.findall(r'\]\((' + home_prefix + r'[^)]+)\)',answer):
     path=P(urllib.parse.unquote(ref.split('#')[0]))
     if str(path).startswith(k+'/') and path.is_file():refs.append(str(path))
    s.update(answer=re.sub(r'\[([^\]]+)\]\([^)]+\)',r'\1',answer).split('<oai-mem')[0][:780],refs=list(dict.fromkeys(refs))[:6])
    break
 except (OSError,RuntimeError,TypeError,AttributeError,ValueError):pass
projects=[dict(root=k,name=labels.get(v,v)) for k,v in sorted(roots.items())]
projects.extend(dict(root=k,name=v) for k,v in sorted(virtual.items()))
tmp=data/('proximo-'+str(os.getpid())+'.json')
tmp.write_text(json.dumps(dict(projects=projects,sessions=sessions,**extras(roots,sessions),date=datetime.datetime.now().strftime('%d/%m · %H:%M:%S'),at=int(time.time())),ensure_ascii=False))
tmp.replace(cache)
