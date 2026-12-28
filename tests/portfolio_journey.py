"""Compare real catalog to the projected view, with an isolated Graphiti journal."""
from pathlib import Path
from collections import Counter
from contextlib import closing
import json,sqlite3,os,sys,shutil,tempfile
os.umask(0o077)
app=Path('/Applications/Bordo.app/Contents/Resources/runtime')
sys.path.insert(0,str(app if '--installed' in sys.argv else Path(__file__).resolve().parents[1]/'packages/runtime'))
root=Path.home()/'Library/Application Support/BordoNext/intelligence'
with tempfile.TemporaryDirectory(prefix='bordo-identity-') as folder:
    work=Path(folder)
    os.environ['BORDO_GRAPH_TEST_DIR']=folder
    for name in ('curator-v1.json','semantic.json','live-memory.json','identity-audit.json'):
        shutil.copy(root/name,work/name)
    for name in ('journal.sqlite','revoked.sqlite'):
        with closing(sqlite3.connect((root/name).as_uri()+'?mode=ro',uri=True)) as src,closing(sqlite3.connect(work/name)) as dst:
            src.backup(dst)
    import bordo_adapter as adapter
    import knowledge as k
    from project_identity import APP,API
    from knowledge_journal import Journal
    from knowledge_ops import refresh
    from shared_memory import resolve
    d=k.dataset()
    native=json.loads(adapter.ACERVO_PATH.read_text())
    assert Counter(s['uid'] for s in d['sessions'])==Counter(s['tool'].lower()+':'+s['id'] for s in native['sessions'])
    projects={p['id']:p for p in d['projects'] if not p.get('private')}
    assert API not in projects and projects[APP]['name']=='Bordo'
    assert len(projects[APP]['repositories'])==2
    for rec in projects[APP]['repositories']:
        assert resolve(d,projects,dict(path=rec['path']))[0]['projectId']==APP
    for alias in ('Bordo Next','Bordo',API):
        assert resolve(d,projects,dict(query=alias))[0]['projectId']==APP
    for collection in ('sessions','tasks','memoryFacts','deliverables','skills'):
        assert not any(x.get('projectId')==API for x in d[collection])
    assert all(API not in room['projectIds'] for room in d['rooms'])
    with closing(Journal(work,set(projects)|{API})) as j:
        prior={e['id'] for e in j.events([API],raw=True)}
    result=refresh()
    assert result['status']=='ready' and result['pending']==0,result['status']
    assert not result['curator']['errors']
    with closing(Journal(work,set(projects)|{API})) as j:
        assert prior=={e['id'] for e in j.events([API],raw=True)}
        assert not j.events([API])
        current=j.events([APP])
        assert {'task','commit','session','event'}<={e['kind'] for e in current}
        assert all(e['session_id'] not in {s['uid'] for s in d['sessions'] if s['memoryKind']!='work'} for e in current if e['kind']=='session')
        print('old records retained',len(prior),'canonical',len(current),'native sessions',len(d['sessions']),'pending',result['pending'])
