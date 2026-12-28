"""Local, fail-closed inspection. A confirmation is bound to one short-lived preview."""
import json,os,re,signal,subprocess as sp,sys,time,secrets,hashlib,shlex
from pathlib import Path as P
H=P.home()
D=H/'Library/Application Support/BordoEstudo3'
GUARD_STATE=H/'.codex/resource-guard/state.json'
if __name__=="__main__":os.umask(0o077)
class Block(Exception):pass
def require(ok,reason):
 if not ok:raise Block(reason)

def call(*args,limit=7):
 env={'HOME':str(H),'PATH':'/usr/bin:/bin:/usr/sbin:/sbin','LANG':'C','GIT_OPTIONAL_LOCKS':'0','GIT_NO_LAZY_FETCH':'1','GIT_TERMINAL_PROMPT':'0','GIT_NO_REPLACE_OBJECTS':'1'}
 r=sp.run(args,stdin=sp.DEVNULL,capture_output=True,timeout=limit,env=env)
 require(r.returncode==0 and not r.stderr.strip(),'Não foi possível verificar '+P(args[0]).name+' com segurança.')
 return r.stdout.decode('utf8','strict')
def git(path,*args):
 return call('/usr/bin/git','--no-optional-locks','-c','core.fsmonitor=false','-c','core.untrackedCache=false','-c','core.hooksPath=/dev/null','-C',str(path),*args)

def root_ok(db,root):
 path=P(root)
 require(root in {p['root'] for p in db['projects']} and path.parent in (H/'Apps',H/'Projects') and path.is_dir() and path.resolve()==path and path.stat().st_uid==os.getuid(),'A pasta do projeto deve ser local, própria e indexada.')
 from paridade import legacy,regroup
 saved=D/'bordo_next_state.json'
 local=json.loads(saved.read_text()) if saved.exists() else {}
 previous=legacy()
 private={**previous.get('privateProjects',{}),**local.get('privateProjects',{})}
 names={p['name'] for p in db['projects'] if p['root']==root}
 names.update(p['name'] for p in regroup(db['projects'],previous,local) if root in p['roots'])
 require(names and not any(private.get(n) for n in names) and not any(p.get('private') for p in db['projects'] if p['root']==root),'Projeto privado. A operação foi bloqueada.')
def activity(db,path):
 now=time.time()
 for s in db['sessions']:
  cwd=s.get('cwd') or ''
  if cwd==path or cwd.startswith(path+'/'):
   require(not s.get('native') and s.get('t',0)>0 and now-s['t']>86400,'Uma sessão usa essa pasta ou teve atividade nas últimas 24 horas.')
def worktrees(root):
 groups=git(root,'worktree','list','--porcelain','-z').split('\0\0')
 return [dict((line.split(' ',1)+[''])[:2] for line in b.split('\0') if line) for b in groups if b]
def tree(db,x,facts=None):
 path=x.get('path','')
 t=next((t for t in db['trees'] if t['path']==path),None)
 require(t and not t['main'] and t['exists'] and not t['locked'] and not t['prunable'],'Só é possível remover uma árvore secundária, presente e desbloqueada.')
 root=t['root'];root_ok(db,root)
 p=P(path)
 require(p.is_absolute() and H in p.parents and p.is_dir() and p.resolve()==p and p.stat().st_uid==os.getuid() and p!=P(root) and (p/'.git').is_file() and not (p/'.git').is_symlink(),'Caminho da árvore não reconhecido.')
 require(not any(P(o['root'])==p or p in P(o['root']).parents for o in db['projects'] if o['root']!=path),'Há outra pasta de projeto dentro dessa árvore.')
 groups=worktrees(root)
 require(groups and groups[0].get('worktree')==root and groups[0].get('branch') in ('refs/heads/main','refs/heads/master'),'A árvore principal precisa estar em main ou master.')
 w=next((w for w in groups[1:] if w.get('worktree')==path),None)
 require(w and not {'prunable','locked','bare'}.intersection(w) and re.fullmatch('[a-f0-9]{7,64}',t.get('head','')) and w.get('HEAD','').startswith(t['head']),'A árvore mudou desde a leitura. Atualize o índice.')
 require(not any(p in P(e['worktree']).parents for e in groups if e.get('worktree')),'Há outra árvore dentro desse caminho.')
 require(git(path,'rev-parse','--show-toplevel').strip()==path and git(path,'rev-parse','--path-format=absolute','--git-common-dir').strip()==str(P(root)/'.git'),'A árvore pertence a outro repositório.')
 main=groups[0]['HEAD'];head=w['HEAD']
 require(re.fullmatch('[a-f0-9]{40,64}',main) and re.fullmatch('[a-f0-9]{40,64}',head),'Não foi possível identificar os commits.')
 unique=git(root,'rev-list','--count',main+'..'+head).strip()
 if facts is not None:
  facts.update(branch=w.get('branch','HEAD destacado').removeprefix('refs/heads/'),uniqueCommits=int(unique),head=head[:10])
 else:
  require(unique=='0' and git(root,'merge-base',head,main).strip()==head,f'Árvore protegida. {unique} commits exclusivos em relação à principal.')
 g=P(git(path,'rev-parse','--absolute-git-dir').strip())
 require(not any((g/f).exists() for f in ('index.lock','MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_LOG')),'Há uma operação Git em curso.')
 require(not (p/'.gitmodules').exists(),'A árvore pode conter submódulos.')
 require(not any(l.startswith('S ') or l[:1].islower() or l.startswith('H 160000 ') for l in git(path,'ls-files','-v','--stage','-z').split('\0')),'Há arquivos com verificações de alterações desativadas.')
 entries=git(path,'status','--ignore-submodules=none','--porcelain=v1','--untracked-files=all','--ignored=matching','-z').split('\0')
 # A renamed or copied entry has a second NUL-terminated path, not a new status.
 statuses=[]
 fields=iter(entries)
 for entry in fields:
  if not entry:continue
  statuses.append(entry)
  if any(c in 'RC' for c in entry[:2]):next(fields,None)
 entries=statuses
 unknown=sum(e.startswith('??') for e in entries)
 ignored=sum(e.startswith('!!') for e in entries)
 changed=sum(bool(e) and not e.startswith(('??','!!')) for e in entries)
 if facts is not None:
  facts.update(changed=changed,untracked=unknown,ignored=ignored)
  require(unique=='0' and git(root,'merge-base',head,main).strip()==head,f'Árvore protegida. {unique} commits exclusivos em relação à principal.')
 activity(db,path)
 require(not any(entries),f"Árvore protegida. {changed} registros alterados, {unknown} itens não rastreados e {ignored} ignorados. Nenhum arquivo será removido.")
 require(time.time()-max(p.stat().st_mtime,(g/'HEAD').stat().st_mtime)>86400,'A pasta ou seu HEAD mudou nas últimas 24 horas.')
 files=call('/usr/sbin/lsof','-nP','-u',str(os.getuid()),'-Fpn',limit=10)
 require('p' in files and '\nn/' in files,'Não foi possível verificar processos em uso.')
 require(not any(line=='n'+path or line.startswith('n'+path+'/') or line.startswith('n'+str(g)+'/') for line in files.splitlines()),'Há processos usando a árvore ou seu diretório Git.')
 return dict(op='tree',path=path,root=root,head=head,main=main,branch=w.get('branch','HEAD destacado'),inode=p.stat().st_ino,device=p.stat().st_dev,
             description='Remover apenas a worktree '+path+' · '+w.get('branch','HEAD destacado')+' · '+head[:10]+' já integrado em '+main[:10]+'. Sem commits exclusivos, mudanças locais, itens ignorados ou uso detectado. A branch será preservada. Não há desfazer automático.')

def devkind(command):
 try:args=shlex.split(command)
 except ValueError:return None
 if len(args)<2:return None
 exe=P(args[0]).name.lower()
 if re.fullmatch(r'python(?:3(?:\.\d+)?)?',exe) and args[1:3]==['-m','http.server']:return 'Python http.server'
 if exe in ('node','nodejs') and re.search(r'(?:^|/)(?:node_modules/\.bin/vite|vite/bin/vite\.js|node_modules/\.bin/http-server|http-server/bin/http-server)$',args[1]):
  if 'build' not in args:return 'Vite' if 'vite' in args[1] else 'http-server'
 if exe in ('node','nodejs') and re.search(r'/(?:node_modules/\.bin/next|next/dist/bin/next)$',args[1]) and args[2:3]==['dev']:return 'Next.js dev'
 return None

def supervisor(pid,port,cwd,info):
 # A missing record is not a temporary lease. Manual servers still need the
 # same identity and socket checks plus an explicit, short-lived confirmation.
 if not GUARD_STATE.exists():
  require(not GUARD_STATE.parent.exists(),'Registro de supervisão indisponível.')
  return 'manual'
 require(GUARD_STATE.is_file() and not GUARD_STATE.is_symlink() and GUARD_STATE.stat().st_uid==os.getuid(),'Registro de supervisão inválido.')
 entries=json.loads(GUARD_STATE.read_text()).get('servers',{})
 pgid=str(os.getpgid(int(pid)))
 leases=[(k,v) for k,v in entries.items() if k in (pid,pgid) or str(v.get('port'))==port]
 if not leases:return 'manual'
 require(len(leases)==1 and leases[0][0]==pid and pid==pgid,'Outro processo ou grupo supervisionado utiliza esta porta.')
 lease=leases[0][1]
 require(lease.get('keep') is False and not lease.get('sent') and lease.get('owner'),'Servidor protegido pelo supervisor. Preserve este serviço.')
 require(str(lease.get('port'))==port and lease.get('project')==cwd and
         lease.get('start','').split()==info.split()[2:7] and os.getsid(int(pid))==int(pid),
         'A identidade do serviço não confere com o registro do supervisor.')
 return 'temporário · '+hashlib.sha256(lease['owner'].encode()).hexdigest()[:12]

def port_free(port):
 r=sp.run(['/usr/sbin/lsof','-nP','-iTCP:'+port,'-sTCP:LISTEN','-Fpn'],stdin=sp.DEVNULL,capture_output=True,timeout=4)
 return r.returncode==1 and not r.stderr and not r.stdout

def server(db,x,facts=None):
 pid=str(x.get('pid',''));port=str(x.get('port',''))
 require(pid.isdigit() and port.isdigit() and int(pid)>1 and 1024<=int(port)<65536,'PID ou porta inválidos.')
 t=next((t for t in db['ports'] if t['pid']==pid and t['port']==port),None)
 require(t and t['root'] and t['cwd'] and t['host'] in ('127.0.0.1','[::1]'),'Só servidores locais vinculados a um projeto podem ser encerrados.')
 root_ok(db,t['root'])
 info=call('/bin/ps','-p',pid,'-ww','-o','uid=,ppid=,lstart=,comm=').strip()
 require(info.split()[0]==str(os.getuid()) and int(info.split()[1])>1,'O processo é de outro usuário ou gerenciado pelo sistema.')
 cmd=call('/bin/ps','-p',pid,'-ww','-o','command=').strip()
 if facts is not None:
  facts['owner']='usuário local'
  if GUARD_STATE.exists():
   record=json.loads(GUARD_STATE.read_text()).get('servers',{}).get(pid,{})
   if record.get('keep') is True:facts['owner']='supervisor · manter'
  states=call('/usr/sbin/lsof','-nP','-a','-p',pid,'-iTCP:'+port,'-FpnT').splitlines()
  facts['connections']=sum(1 for s in states if s.startswith('TST=') and s!='TST=LISTEN') if 'TST=LISTEN' in states else None
 owner=supervisor(pid,port,t['cwd'],info)
 if facts is not None:facts['owner']='manual' if owner=='manual' else 'supervisor · temporário'
 kind=devkind(cmd)
 require(kind,'O comando não foi reconhecido como servidor de desenvolvimento permitido.')
 binary=P(' '.join(info.split()[7:])).name.lower()
 require((kind.startswith('Python') and binary.startswith('python')) or (not kind.startswith('Python') and binary in ('node','nodejs')),'O executável não corresponde a um servidor permitido.')
 cwd=call('/usr/sbin/lsof','-nP','-a','-p',pid,'-d','cwd','-Fpn').splitlines()
 require('n'+t['cwd'] in cwd and P(t['cwd']).resolve()==P(t['cwd']) and P(t['cwd']).is_dir(),'A pasta do processo mudou.')
 require(any(t['cwd']==base or t['cwd'].startswith(base+'/') for base in [t['root']]+[w['path'] for w in db['trees'] if w['root']==t['root']]),'O processo não pertence à pasta indicada.')
 sockets=call('/usr/sbin/lsof','-nP','-a','-p',pid,'-i','-FpnT').splitlines()
 addresses=[v[1:] for v in sockets if v.startswith('n')]
 require(addresses==[t['host']+':'+port] and [s for s in sockets if s.startswith('TST=')]==['TST=LISTEN'],'Há conexões, outra porta ou um endereço diferente em uso.')
 require(not any(s.startswith(('TQR=','TQS=')) and s.split('=',1)[1]!='0' for s in sockets),'Há dados pendentes na conexão.')
 peers=call('/usr/sbin/lsof','-nP','-iTCP:'+port,'-FpnT').splitlines()
 require([line for line in peers if line.startswith('p')]==['p'+pid] and [line[1:] for line in peers if line.startswith('n')]==addresses,
         'Porta ocupada por mais de um cliente ou serviço. Não será encerrada.')
 root=P(t['root'])
 return dict(op='port',owner=owner,root=str(root),rootInode=root.stat().st_ino,cwdInode=P(t['cwd']).stat().st_ino,pid=pid,port=port,identity=info,cmd=hashlib.sha256(cmd.encode()).hexdigest(),cwd=t['cwd'],host=t['host'],
             description='Solicitar o encerramento de '+kind+' · PID '+pid+' · '+t['host']+':'+port+' em '+t['cwd']+' · '+('temporário do supervisor' if owner!='manual' else 'manual, confirme que ninguém mais usa')+'. Sem conexões detectadas. Uma página ociosa ainda pode usá-la. Para desfazer é preciso reiniciar o servidor.')

def run(x):
 require(isinstance(x,dict) and x.get('op') in ('tree','port'),'Operação desconhecida.')
 require(x.get('phase') in ('check','apply'),'Verifique o alvo antes de confirmar.')
 db=json.loads((D/'acervo.json').read_text())
 require(0<=time.time()-db['at']<240,'Índice desatualizado. Atualize o índice antes de verificar.')
 plans=D/'operacoes'
 plans.mkdir(mode=0o700,parents=True,exist_ok=True)
 require(plans.is_dir() and not plans.is_symlink() and plans.stat().st_uid==os.getuid(),'Pasta de prévias inválida.')
 for f in plans.glob('*.plan'):
  if re.fullmatch('[a-f0-9]{48}\\.plan',f.name) and time.time()-f.stat().st_mtime>90:f.unlink(missing_ok=True)
 inspect=tree if x['op']=='tree' else server
 if x['phase']=='check':
  details=inspect(db,x)
  nonce=secrets.token_hex(24)
  with (plans/(nonce+'.plan')).open('x') as fp:json.dump(dict(target=details,at=time.time()),fp)
  return dict(safe=True,nonce=nonce,message=details['description'])
 nonce=x.get('nonce','')
 require(isinstance(nonce,str) and re.fullmatch('[0-9a-f]{48}',nonce),'Prévia inválida.')
 f=plans/(nonce+'.plan')
 require(f.is_file() and not f.is_symlink(),'Verifique o alvo novamente antes de confirmar.')
 # Claim the one-shot preview before parsing so simultaneous confirmations cannot both apply.
 try:
  fd=os.open(f,os.O_RDONLY|os.O_NOFOLLOW)
  with os.fdopen(fd) as stream:
   f.unlink()
   plan=json.load(stream)
 except FileNotFoundError:raise Block('Esta prévia já foi usada. Verifique o alvo novamente.')
 require(0<=time.time()-plan['at']<=60,'A verificação expirou. Confira novamente antes de confirmar.')
 details=inspect(db,x)
 require(plan['target']==details,'O alvo mudou. A operação foi cancelada.')
 if x['op']=='tree':
  git(details['root'],'worktree','remove','--',details['path'])
  remaining=worktrees(details['root'])
  require(not P(details['path']).exists() and not any(w.get('worktree')==details['path'] for w in remaining),'Confira o resultado no Git.')
  if details['branch'].startswith('refs/heads/'):
   require(git(details['root'],'rev-parse','--verify',details['branch']).strip()==details['head'],'A árvore foi removida, mas a branch mudou. Confira o Git.')
  return dict(done=True,message='Árvore removida. A branch foi preservada.')
 pid=int(details['pid'])
 require(call('/bin/ps','-p',str(pid),'-ww','-o','uid=,ppid=,lstart=,comm=').strip()==details['identity'],
         'O PID foi reutilizado. O serviço não foi interrompido.')
 os.kill(pid,signal.SIGTERM)
 for _ in range(10):
  time.sleep(.12)
  try:os.kill(pid,0)
  except ProcessLookupError:
   require(port_free(details['port']),'O processo encerrou, mas a liberação da porta não foi confirmada. Nenhum outro processo será interrompido.')
   return dict(done=True,message='PID '+details['pid']+' encerrado e porta '+details['port']+' sem servidor em escuta. Para reativar, reinicie o servidor.')
 raise Block('SIGTERM enviado. O processo ainda está presente. Não será forçado.')
if __name__=='__main__':
 try:result=run(json.load(sys.stdin))
 except Block as e:result=dict(error=str(e))
 except Exception as e:result=dict(error='Não foi possível concluir a verificação · '+type(e).__name__+'. Atualize o índice.')
 print(json.dumps(result,ensure_ascii=False))
