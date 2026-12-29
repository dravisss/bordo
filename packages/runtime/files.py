from pathlib import Path
import json, sys
from datetime import datetime, timezone
from bordo_adapter import ACERVO_PATH
def run(req):
    db=json.loads(ACERVO_PATH.read_text())
    path=Path(req['path']).expanduser().resolve(strict=True)
    roots=[Path(r['root']).resolve() for r in db['projects'] if r['root'].startswith('/')]
    library=db.get('library',{})
    known={x.get('path') for x in [*library.get('rows',[]),*db.get('daily',[]),*db.get('skills',[])]}
    if str(path) not in known and not any(path==r or r in path.parents for r in roots if r not in (Path.home(),Path('/'))):
        raise ValueError('Fora do acervo')
    if req['op']=='listFolder':
        rows=[]
        for child in path.iterdir():
            if child.name.startswith('.') or child.is_symlink():continue
            try: row=dict(path=str(child),name=child.name,isDirectory=child.is_dir(),size=child.stat().st_size)
            except OSError: continue
            if req.get('details'):
                row['modifiedAt']=datetime.fromtimestamp(child.stat().st_mtime,timezone.utc).isoformat()
                if row['isDirectory']:
                    try: row['items']=sum(1 for x in child.iterdir() if not x.name.startswith('.'))
                    except OSError: row['items']=0
            rows.append(row)
        return dict(rows=sorted(rows,key=lambda x:(not x['isDirectory'],x['name'].casefold())))
    if path.suffix.lower() not in {'.pdf','.svg','.html','.htm','.png','.jpeg','.jpg','.webp','.gif','.heic','.mov','.mp4','.m4a','.mp3','.wav','.md','.txt','.pptx','.docx','.xlsx','.csv','.json','.rtf','.key','.pages','.ts','.tsx','.py','.css','.js','.yaml','.yml','.zip','.webm','.aac','.tiff','.exr','.avif','.odt','.epub'} or not path.is_file():raise ValueError()
    return dict(path=str(path))
if __name__=='__main__':
    try: print(json.dumps(run(json.load(sys.stdin))))
    except Exception:print(json.dumps(dict(error='Arquivo indisponível ou fora das pastas autorizadas.')))
