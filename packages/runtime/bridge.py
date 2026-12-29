from fontes import *
import sys,shlex,uuid
op,tool,uid=sys.argv[1:4]
if op=='codexQueue':
 from codex_live import submit
 req=json.load(sys.stdin)
 print(json.dumps(submit(uid,req['text'])))
 sys.exit()
if op=='codexLive':
 from codex_live import snapshot
 print(json.dumps(snapshot(uid,*sys.argv[4:6])))
 sys.exit()
db=json.loads((D/'acervo.json').read_text())
s=next((s for s in db['sessions'] if s['id']==uid and s['tool']==tool),None)
def emit(obj):
 print(json.dumps(obj,ensure_ascii=False));sys.exit()
from catalogo_sql import query as read
if op=='changes':
 t=next(t for t in db['trees'] if t['path']==uid)
 if not P(uid).is_dir():emit('Diretório ausente.')
 r=sp.run(['/usr/bin/git','--no-optional-locks','-c','core.fsmonitor=false','-C',uid,'status','--porcelain','--branch','--untracked-files=normal'],capture_output=True,text=True,timeout=8)
 emit(r.stdout[:8000] if not r.returncode else 'Git não respondeu para esta árvore.')
if op in ('chat','chatLocal'):
 local_history=op=='chatLocal' and tool in ('Codex','Claude')
 if not s and op=='chatLocal' and tool in ('Codex','Hermes','Claude','Antigravity','Pi'):
  from atlas_recovery import can_read
  if not can_read(tool,uid):emit([])
 elif not s:emit([])
 from local_messages import messages
 emit(messages(tool,uid,s,local_history))
if op in ['new','continue']:
 assert tool in ['Claude','Hermes','Codex','Antigravity']
 if op=='new':
  assert uid in [p['root'] for p in db['projects']];cwd=uid
 else:
  assert s and (tool!='Antigravity' or s.get('cli'));cwd=s['cwd']
 assert P(cwd).is_dir() and str(P(cwd).resolve()).startswith((str(H/'Apps')+'/',str(H/'Projects')+'/'))
 cli={'Codex':'codex','Claude':'claude','Hermes':'hermes','Antigravity':'agy'}[tool]
 exe=H/'.local/bin'/cli if cli!='agy' else P('/opt/homebrew/bin/agy')
 assert exe.is_file()
 args=[str(exe)]
 if op=='continue':
  if tool=='Hermes':
   prof,uid=uid.split('/',1)
   if prof!='.hermes':args+=['-p',prof]
  assert re.fullmatch('[a-zA-Z0-9_:.][-a-zA-Z0-9_:.]*',uid)
  args+=['resume' if tool=='Codex' else '--conversation' if tool=='Antigravity' else '--resume',uid]
 f=D/('abrir-'+uuid.uuid4().hex+'.command')
 with f.open('x') as fp:fp.write('#!/bin/zsh\n/bin/rm -f -- "$0"\ncd -- '+shlex.quote(cwd)+' || exit 1\nexec '+shlex.join(args)+'\n')
 f.chmod(0o700)
 sp.run(['/usr/bin/open','-a','Terminal',str(f)],check=True)
 emit(True)
