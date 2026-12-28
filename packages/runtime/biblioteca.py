"""Biblioteca local. Indexa metadados, nunca segue atalhos nem executa artefatos."""
import os, re, stat, time
from pathlib import Path
from collections import deque

EXT = {ext: kind for kind, values in {
 'imagem':'png jpg jpeg webp tiff heic avif gif svg',
 'video':'mp4 mov m4v webm mkv',
 'audio':'wav aiff aif flac ogg m4a mp3 mid midi opus',
 'web':'htm html',
 'documento':'pdf pages md txt doc docx rtf odt',
 'slides':'ppt pptx key odp',
 'dados':'xlsx xls numbers csv ods',
 'app':'app dmg zip'
}.items() for ext in values.split()}
IGNORE=set('node_modules vendor __pycache__ target build dist deriveddata coverage packages deps cache tmp temp logs backups pods archive archives backup venv tests fixtures test snapshots screenshots frames frame miniaturas paginas quadros raw assets fonts sprites icons thumbs thumbnails static chunks bower_components references ref samples src sources'.split())
IMPORTANT=re.compile(r'(?i)(?:entreg|export|^out$|output|renders?$|relatório|relatorio|report|release|vers[ãa]o|final|protot|preview|apresenta|evid[eê]ncia|demo|corte|montagem|^docs$|publica|resultad|estudo|galeria|filme|aula|materia|design|diagrama|dossi[eê]|^v\d+|artefato|estudo|m[ií]dia|grava[cç]|mix|master|compara|prova|revis[ãa]o|mostra|entrega)')
SKIP=re.compile(r'(?i)(?:^\.|^readme\.|^agents?\.|^license\.|^changelog\.|^contributing\.|^claude\.|^skill\.|^code_of_conduct\.|^soul\.|^manifest\.|^favicon|^logo[.-]|^icon[.-]|^frame[-_ .]?\d|^\d{5,}\.|^test[.-]|^screenshot[-_. ]\d{3,}|^package|^requirements|^\d+k?hz|\.min\.|(^|[._ -])(secret|token|senha|password|credential|private|chave|certificado|api-key|oauth|customer|billing|env|secretos|accesskey|auth)([._ -]|$))')
VER=re.compile(r'(?i)(?:[ ._-](?:v(?:ers[aã]o)?[._ -]?\d+(?:[.]\d+)*|rev[._ -]?\d+|final(?:[ ._-]?\d+)?|i{1,3}|iv|vi{0,3}|ix|x|rascunho|draft|c[oó]pia(?:[ ._-]?\d+)?|\(\d+\)))+$')

def _family(f):
 stem=VER.sub('',f.stem).strip()
 parent=f.parent
 if f.stem.lower() in ('index','home') and not VER.match(' '+parent.name):
  stem=VER.sub('',parent.name)+'/'+stem
  parent=parent.parent
 return str(parent/(stem+f.suffix)).casefold()

def discover(roots,sessions,previous=None):
 start=time.monotonic()
 refs={f for s in sessions for f in s.get('refs',[]) if isinstance(f,str)}
 roots=list(roots)
 hot={s.get('root'):s.get('t',0) for s in reversed(sessions)}
 roots.sort(key=lambda r:(-hot.get(r,0),r))
 rows=[]; limited=False; seen=set()
 def add(f,root,trust=False):
  path=str(f)
  if path in seen or not f.suffix or SKIP.search(f.name):return
  ext=f.suffix.lower()[1:];kind=EXT.get(ext,'codigo' if trust else None)
  if not kind or ext in ('pem','key','env','p12','pfx','sqlite','db','log','sh','command'):return
  try:
   meta=f.lstat()
   if not (stat.S_ISREG(meta.st_mode) or (ext=='app' and stat.S_ISDIR(meta.st_mode))):return
   if not meta.st_size and ext!='app':return
   if trust and (f.resolve()!=f or any(p.startswith('.') or p.lower() in IGNORE for p in f.relative_to(root).parts[:-1])):return
  except (OSError,ValueError,RuntimeError):return
  seen.add(path)
  rows.append(dict(path=path,root=root,kind=kind,t=int(meta.st_mtime),stamp=str(meta.st_mtime_ns),changeStamp=str(meta.st_ctime_ns),size=meta.st_size if ext!='app' else None,family=_family(f)))
 for path in sorted(refs):
  root=next((x for x in roots if path.startswith(x+'/')),None)
  if root:add(Path(path),root,True)
 scanned=0
 for root in roots:
  if time.monotonic()-start>3.0:limited=True;break
  if os.path.islink(root):continue
  scanned+=1;before=len(rows);queue=deque([(root,0,False)]);dirs=0;visits=0
  while queue and dirs<60 and visits<2900:
   folder,depth,output=queue.popleft();dirs+=1
   try:
    with os.scandir(folder) as entries:
     sub=[]
     for e in entries:
      visits+=1
      if visits>2900:break
      n=e.name.lower()
      if n.startswith('.') or e.is_symlink() or n in IGNORE or SKIP.search(n):continue
      ext=n.rsplit('.',1)[-1]
      if e.is_dir(follow_symlinks=False) and ext!='app':
       if depth>=4 or n.endswith(('.bundle','.framework','.xcassets','.photoslibrary','.git','.bak','.xcodeproj')):continue
       good=bool(IMPORTANT.search(n))
       if depth==0 or good or output:sub.append((e.path,depth+1,good or output))
      elif ext in EXT and (not depth or output or IMPORTANT.search(n) or ext in ('pdf','key','pptx','app','docx','pages')):
       if ext in ('md','txt','csv','zip','svg','png','jpg','webp','gif') and not (IMPORTANT.search(n) or output):continue
       add(Path(e.path),root)
     queue.extend(sorted(sub,key=lambda v:(not v[2],v[0])))
   except OSError:continue
  if queue or visits>2900:limited=True
  batch=sorted(rows[before:],key=lambda x:(-x['t'],x['path']))
  # A folder of storyboard frames should not evict a finished film or the score.
  categories={};albums={}
  for x in batch:
   k=x['kind'];parent=os.path.dirname(x['path']);album=(k,parent)
   categories[k]=categories.get(k,0)+1;albums[album]=albums.get(album,0)+1
   x['_rank']=categories[k]+2*albums[album]-(5 if k in ('audio','video','slides','web','app') else 0)-(4 if IMPORTANT.search(os.path.basename(x['path'])) else 0)
  batch.sort(key=lambda x:x.pop('_rank'))
  if len(batch)>32:
   limited=True
   families={x['family'] for x in batch[:24]}
   batch=(batch[:24]+[x for x in batch[24:] if x['family'] in families]+[x for x in batch[24:] if x['family'] not in families])[:32]
  rows[before:]=batch
 # Conserve apenas as raízes que não couberam no orçamento desta rodada.
 # As já percorridas substituem o cache, inclusive quando ficaram vazias.
 if scanned<len(roots) and isinstance(previous,dict):
  pending=set(roots[scanned:])
  for item in previous.get('rows',[]) or []:
   if not isinstance(item,dict) or item.get('root') not in pending:continue
   path=item.get('path')
   if not isinstance(path,str) or path in seen:continue
   file=Path(path)
   if not file.is_absolute() or not file.is_relative_to(item['root']):continue
   add(file,item['root'],True)
 rows.sort(key=lambda r:(-r['t'],r['path']))
 # Keep references and recent work from each folder before filling the remaining budget.
 if len(rows)>1400:
  limited=True;kept=set();names=set()
  for x in rows:
   if x['root'] not in names or x['path'] in refs or x['kind'] in ('video','audio','slides','app'):kept.add(x['path'])
   names.add(x['root'])
  other=[x['path'] for x in rows if x['path'] not in kept]
  kept.update(other[:max(0,1400-len(kept))]);rows=[x for x in rows if x['path'] in kept]
 return dict(rows=rows,limited=limited,scanned=scanned)
