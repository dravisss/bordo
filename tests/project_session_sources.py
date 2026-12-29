"""Real macOS clients, disposable index. Never writes the user's catalog."""
from pathlib import Path
import sys, json, tempfile, collections, os, sqlite3, unicodedata
runtime=Path('/Applications/Bordo.app/Contents/Resources/runtime') if '--installed' in sys.argv else Path(__file__).resolve().parents[1]/'packages/runtime'
sys.path.insert(0,str(runtime))
import bordo_adapter as adapter,session_sources as sources
from identity_sources import identity
from knowledge import ROOT
from local_messages import messages
home=Path.home()
os.umask(0o077)
with tempfile.TemporaryDirectory() as temp:
    before=json.loads(adapter.ACERVO_PATH.read_bytes())
    if '--installed' not in sys.argv:
        code=(runtime/'indexar.py').read_text().replace("data=home/'Library/Application Support/BordoEstudo3'","data=P(temp)").replace('**extras(roots,sessions)','**extras_copy')
        extras={k:v for k,v in before.items() if k not in ('projects','sessions','date','at')}
        exec(compile(code,'indexar.py','exec'),dict(temp=temp,extras_copy=extras))
        adapter.ACERVO_PATH=Path(temp)/'acervo.json'
    data=adapter.load_dataset()
    display=adapter.load_dataset(display=True)
    ps=[p for p in data['projects'] if p['name']=='PESCA']
    assert len(ps)==1 and ps[0]['pinned']
    primary=ps[0]
    rows=[s for s in data['sessions'] if s['projectId']==primary['id']]
    path=home/'Documents/2ndBrain/20 Areas/Trabalho/PESCA'
    assert str(path) not in primary['roots']
    with sqlite3.connect((home/'.codex/state_5.sqlite').as_uri()+'?mode=ro',uri=True) as db:
        expected={i for i, in db.execute('select id from threads where cwd=?',(str(path),))}
    assert expected and expected=={s['id'] for s in rows if s['tool']=='Codex' and s['cwd']==str(path)}
    work=[s for s in rows if s['memoryKind']=='work']
    assert any(s['title']=='PESCA APP' for s in work)
    assert all(messages(s['tool'],s['id']) for s in work)
    assert all(s['memoryKind']=='execution' for s in rows if s.get('child'))
    assert not any(s['id'] in expected and s['projectId']!=primary['id'] for s in display['sessions'])
    assert len(set(s['uid'] for s in display['sessions']))==len(display['sessions'])
    projects={s['projectId'] for s in data['sessions'] if s['memoryKind']=='work'}
    extras={s['projectId'] for s in display['sessions'] if s.get('recovered') and s['memoryKind']=='work'}
    assert len(extras-projects)>0
    print('verified additional sheets',len(extras-projects),'recovered links',sum(bool(s.get('recovered')) for s in display['sessions']))
    for name in ('PESCA','OrgNet','História do Brasil'):
        counts=collections.Counter(s['memoryKind'] for s in display['sessions'] if s['projectName']==name)
        print(name,counts)
        assert counts['work']>0
    table=sources.origins(home,{primary['root']})
    assert sources.match(str(path)+'-old',table) is None
    assert sources.match(str(path)+'/../outside',table) is None
    assert sources.match(str(path),table)==primary['root']
    print('native threads',len(expected),'readable conversations',len(work),'active without conversations',sum(p['status']=='active' and p['id'] not in projects|extras for p in data['projects']))
