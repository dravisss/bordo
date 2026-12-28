#!/bin/zsh
set -eu
export BORDO_TEST_RUNTIME="${0:A:h:h}/packages/runtime"
tmp=/tmp/bordo-queue-proof; mkdir -m700 "$tmp" || exit 1; trap 'rm -rf "$tmp"' EXIT; export CODEX_HOME="$tmp/.codex"; mkdir "$CODEX_HOME"; cd "$tmp"; mkdir -p "Library/Application Support"; ~/.codex/resource-guard/guard.py temp 49387 python3 -B - <<'PY'
import json,subprocess as sp,os,threading,sqlite3,time
import http.server
class Handler(http.server.BaseHTTPRequestHandler):
 def do_POST(self):
  self.rfile.read(int(self.headers.get('content-length',0)))
  self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
  for obj in [dict(type='response.created',response=dict(id='resp_1')),dict(type='response.output_item.done',item=dict(type='message',role='assistant',id='msg_1',phase='final_answer',content=[dict(type='output_text',text='OK')])),dict(type='response.completed',response=dict(id='resp_1',status='completed'))]:
   self.wfile.write(('data: '+json.dumps(obj)+'\n\n').encode())
server=http.server.HTTPServer(('127.0.0.1',49387),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
p=sp.Popen(['codex','app-server','-c','model_provider="mock"','-c','model_providers.mock={name="mock",base_url="http://127.0.0.1:49387/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0}'],stdin=sp.PIPE,stdout=sp.PIPE,stderr=sp.DEVNULL,text=True)
timer=threading.Timer(22,p.kill);timer.start()
def send(m,a,i):
 print(json.dumps(dict(id=i,method=m,params=a)),file=p.stdin,flush=True)
 for l in p.stdout:
  e=json.loads(l)
  if e.get('id')==i:return e['result']
try:
 send('initialize',dict(clientInfo=dict(name='bordo',version='3')),1)
 print('{"method":"initialized","params":{}}',file=p.stdin,flush=True)
 sid=send('thread/start',dict(model='mock',sandbox='read-only',approvalPolicy='never'),2)['thread']['id']
 print('seed',time.time(),flush=True)
 turn=send('turn/start',dict(threadId=sid,input=[dict(type='text',text='seed')]),3)
 for l in p.stdout:
  if json.loads(l).get('method')=='turn/completed':break
 print('ready',time.time(),p.poll(),flush=True)
 time.sleep(.5)
 import sys
 sys.path.insert(0,os.environ['BORDO_TEST_RUNTIME'])
 import pathlib
 root=pathlib.Path.cwd()
 (root/'.local/bin').mkdir(parents=True)
 (root/'.local/bin/codex').symlink_to(pathlib.Path.home()/'.local/bin/codex')
 def bridge(op,*args):
  return json.loads(sp.check_output(['/usr/bin/python3','-B',sys.path[0]+'/bridge.py',op,'Codex',sid,*args],input=json.dumps(dict(text='SENTINELA')),env=dict(os.environ,HOME=str(root)),text=True))
 print('writer',bridge('codexLive','','')['shared'],flush=True)
 assert bridge('codexQueue')['ok']
 assert not bridge('codexQueue')['ok']
 print('queued',bridge('codexLive','','')['queued'],flush=True)
 for l in p.stdout:
  e=json.loads(l)
  if e.get('method') in ('turn/started','turn/completed','thread/queue/updated','item/started'):print(e['method'],str(e['params'])[:210],flush=True)
  if e.get('method')=='turn/completed':break
 time.sleep(.4)
 out=bridge('codexLive','','')
 print('result',out['queued'],[m['text'][:16] for m in out['messages']])
 assert out['queued']==0 and [m['text'] for m in out['messages']][-2:]==['SENTINELA','OK']
finally:
 timer.cancel();p.terminate();p.wait()
PY
