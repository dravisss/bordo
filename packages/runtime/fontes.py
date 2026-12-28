from pathlib import Path as P
import re,json,os,shutil,sqlite3,subprocess as sp,time,zlib,datetime
H=P.home()
D=H/'Library/Application Support/BordoEstudo3'
D.mkdir(mode=0o700,exist_ok=True)
os.umask(0o077)
def clean(s):
 return re.sub(r'(?i)(bearer |api[_-]?key\s*[:=]|password\s*[:=]|secret\s*[:=]|sk-|token\s*[:=])\S+','[protegido]',str(s or ''))
def historic():
 b=(H/'Projects/bordo/backups/bordo-20261003-155513.dump').read_bytes()
 out={'projects':[],'tasks':[],'events':[]}
 for m in re.finditer(b'\x78[\x01\x9c\xda\x5e]',b):
  i=m.start();n=int.from_bytes(b[i-4:i],'little')
  if not 0<n<=65536:continue
  r=b''
  while 0<n<=65536 and i<len(b):
   r+=b[i:i+n];i+=n+5;n=int.from_bytes(b[i-4:i],'little')
  try:x=zlib.decompress(r).decode().splitlines()
  except:continue
  for line in x:
   a=[None if y=='\\N' else y.replace('\\n','\n') for y in line.split('\t')]
   if len(a)<10:continue
   if len(a)==10:
    out['events'].append(dict(id=a[0],project_id=a[1],type=a[3],text=clean(a[4])[:400],created_at=a[9]))
   elif a[3] in ('active','paused','completed') and not a[8]:
    out['projects'].append(dict(id=a[0],name=a[1],description=clean(a[2])[:1000],status=a[3],category=a[4],tags=[t.strip('"') for t in a[5].strip('{}').split(',') if t],created_at=a[6],updated_at=a[7],metadata={},subtitle=a[10]))
   elif a[4] in ('open','doing','completed') and not a[7]:
    out['tasks'].append(dict(id=a[0],project_id=a[1],title=a[2],description=clean(a[3])[:400],status=a[4],created_at=a[5],updated_at=a[6],due_date=a[9],metadata={}))
 return out
def cmd(*a):
 try:return sp.run(a,capture_output=True,timeout=3,text=True,env=dict(os.environ,GIT_OPTIONAL_LOCKS='0',GIT_TERMINAL_PROMPT='0')).stdout
 except:return ''
def environment(roots):
 trees=[];ports=[];seen=set()
 for path in roots:
  if not (P(path)/'.git').is_dir():continue
  for block in cmd('/usr/bin/git','-C',path,'worktree','list','--porcelain').strip().split('\n\n'):
   if not block.startswith('worktree '):continue
   rows=block.splitlines();w=rows[0][9:];meta=dict((v.split(' ',1)+[''])[:2] for v in rows[1:])
   trees.append(dict(root=path,path=w,branch=meta.get('branch','HEAD destacado').replace('refs/heads/',''),head=meta.get('HEAD','')[:9],locked='locked' in meta,prunable='prunable' in meta,main=w==path,exists=P(w).exists()))
 sockets=cmd('/usr/sbin/lsof','-nP','-a','-u',str(os.getuid()),'-iTCP','-sTCP:LISTEN','-Fpcn')
 for x in sockets.splitlines():
  if x.startswith('p'):pid=x[1:]
  if x.startswith('c'):name=x[1:]
  if x.startswith('n') and x.split(':')[-1].isdigit():
   port=x.split(':')[-1]
   if (pid,port) in seen:continue
   seen.add((pid,port));ports.append(dict(pid=pid,port=port,process=name,host=x[1:].rsplit(':',1)[0]))
 if ports:
  dirs={}
  for x in cmd('/usr/sbin/lsof','-nP','-a','-p',','.join(set(p['pid'] for p in ports)),'-d','cwd','-Fpn').splitlines():
   if x.startswith('p'):pid=x[1:]
   if x.startswith('n'):dirs[pid]=x[1:]
  proc_stats={}
  ps_out=cmd('/bin/ps','-p',','.join(set(p['pid'] for p in ports)),'-o','pid=,%cpu=,rss=,etime=,comm=')
  for line in ps_out.splitlines():
   parts=line.strip().split(None,4)
   if len(parts)>=4 and parts[0].isdigit():
    try:
     proc_stats[parts[0]]=dict(cpu=float(parts[1].replace(',','.')),mem_mb=round(int(parts[2])/1024,1),etime=parts[3],cmd=(parts[4] if len(parts)>4 else '')[:160])
    except ValueError:pass
  obs=int(time.time())
  for port in ports:
   cwd=dirs.get(port['pid'],'')
   port['root']=next((t['root'] for t in sorted(trees,key=lambda t:-len(t['path'])) if cwd==t['path'] or cwd.startswith(t['path']+'/')),next((k for k in roots if cwd==k or cwd.startswith(k+'/')),''))
   port['cwd']=cwd if port['root'] else ''
   st_info=proc_stats.get(port['pid'],{})
   port['cpu']=st_info.get('cpu',0.0)
   port['mem_mb']=st_info.get('mem_mb',0.0)
   port['etime']=st_info.get('etime','')
   port['command']=st_info.get('cmd','')
   port['observed_at']=obs
   port['attribution']='direta (cwd)' if port['root'] else 'não atribuída'
 disk={}
 try:
  du=shutil.disk_usage('/System/Volumes/Data')
  disk=dict(total_gb=round(du.total/1073741824,1),free_gb=round(du.free/1073741824,1),used_pct=round((du.used/du.total)*100,1),at=int(time.time()))
 except OSError:pass
 return dict(trees=trees,ports=ports,disk=disk)
def load_archive(previous,failures):
 try:
  r=sp.run([str(H/'.local/bin/node'),str(P(__file__).with_name('live.mjs'))],capture_output=True,timeout=12,check=True)
  current=json.loads(r.stdout)
  if not isinstance(current,dict) or current.get('online') is not True or not all(isinstance(current.get(k),list) for k in ('tasks','projects','events')):
   raise ValueError('incomplete response')
  return current
 except (ValueError,sp.SubprocessError,OSError):
  if isinstance(previous,dict) and (previous.get('online') or previous.get('cached')) and all(isinstance(previous.get(k),list) for k in ('tasks','projects','events')):
   failures.append('API indisponível · exibindo a última leitura confirmada')
   return dict(previous,online=False,cached=True)
  failures.append('API indisponível · sem leitura recente')
  try:return historic()
  except Exception:return dict(projects=[],tasks=[],events=[])

def extras(roots,sessions):
 failures=[]
 try:
  previous=json.loads((D/'acervo.json').read_text())
  if not isinstance(previous,dict):previous={}
 except (ValueError,OSError):previous={}
 archive=load_archive(previous.get('archive'),failures)
 try:
  # A consulta ao diretório Documentos pode esperar uma decisão do macOS.
  task=sp.run(['/usr/bin/python3','-B','-c',"""import pathlib,json
print(json.dumps([dict(day=f.stem,path=str(f)) for f in sorted((pathlib.Path.home()/'Documents/Diário de Projetos').glob('????-??-??.md'),reverse=True)]))"""],timeout=2,capture_output=True,check=True)
  daily=json.loads(task.stdout)
 except (ValueError,sp.SubprocessError,OSError):
  failures.append('Diário · leitura indisponível, exibindo o último índice')
  try:daily=json.loads((D/'acervo.json').read_text())['daily']
  except (ValueError,KeyError,OSError):daily=[]
 for s in sessions:
  s['title']=clean(s['title'])
  if 'answer' in s:s['answer']=clean(s['answer'])
 for f in (H/'.claude/sessions').glob('*.json'):
  try:
   raw=json.loads(f.read_text());os.kill(int(raw['pid']),0)
   for s in sessions:
    if s['id']==raw['sessionId'] and s['tool']=='Claude':
     s['native']=raw.get('status','');s['nativeAt']=raw.get('updatedAt')
  except:pass
 try:
  from memoria import snapshot
  memory=snapshot(archive,sessions,roots)
 except Exception as e:memory={};failures.append('Memória · '+type(e).__name__)
 try:
  from biblioteca import discover
  library=discover(roots,sessions,previous.get('library'))
 except Exception as e:library=[];failures.append('Entregas · '+type(e).__name__)
 try:
  from skills import discover as discover_skills
  skills=discover_skills(roots)
 except Exception as e:skills=[];failures.append('Skills · '+type(e).__name__)
 return dict(archive=archive,daily=daily,memory=memory,library=library,skills=skills,failures=failures,**environment(roots))
