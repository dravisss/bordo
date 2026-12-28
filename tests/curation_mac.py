"""Graphiti replay against private, disposable SQLite copies. No remote calls."""
import json,sys,os,sqlite3,shutil,tempfile,collections
from pathlib import Path
from contextlib import closing
root=Path.home()/'Library/Application Support/BordoNext/intelligence'
sys.path.insert(0,str(Path('/Applications/Bordo.app/Contents/Resources/runtime') if '--installed' in sys.argv else Path(__file__).resolve().parents[1]/'packages/runtime'))
with tempfile.TemporaryDirectory(prefix='bordo-curation-') as folder:
    work=Path(folder)
    os.environ['BORDO_GRAPH_TEST_DIR']=folder
    for file in ('semantic.json','live-memory.json','identity-audit.json'):
        shutil.copyfile(root/file,work/file)
    if (root/'curator-v1.json').exists():shutil.copy(root/'curator-v1.json',work/'curator-v1.json')
    for file in ('journal.sqlite','revoked.sqlite'):
        with closing(sqlite3.connect((root/file).as_uri()+'?mode=ro',uri=True)) as src,closing(sqlite3.connect(work/file)) as dst:
            src.backup(dst)
    from knowledge import dataset,rows_for
    from knowledge_journal import Journal
    from live_memory import valid
    from semantic_atlas import semantic_links
    from assistant_tools import Desk
    from curation import visible
    data=dataset()
    ids={p['id'] for p in data['projects'] if p.get('private') is False}
    ss=[s for s in data['sessions'] if s['projectId'] in ids]
    ops={s['uid'] for s in ss if not visible(s)}
    tests={s['uid'] for s in ss if '/Prototipo3/Teste' in s.get('cwd','')}
    assert tests and tests<=ops
    assert not ops.intersection(s['uid'] for s in Desk(data,[]).rows('sessions'))
    assert not ops.intersection(r['sessionId'] for pid in ids for r in rows_for(data,pid))
    extra=[]; links=semantic_links(data,{},extra,{})
    assert all(x[end]['session'] not in ops for x in links for end in ('left','right'))
    live,sources=valid(data)
    merged=dict(data,sessions=data['sessions']+sources,continuous=live['cache'])
    with closing(Journal(work,ids)) as j:
        before={e['id'] for e in j.events(ids,raw=True)}
        j.ingest(merged,ids)
        raw=j.events(ids,raw=True)
        events=j.events(ids)
        assert not any(e['session_id'] in ops and e['kind'] in ('session','passage','reflection') for e in events)
        assert any(e['session_id'] in tests for e in raw)
        pid=next(s['projectId'] for s in ss if s['uid'] in tests)
        def project():
            current=j.events([pid])
            assert j.project([pid])=={e['id'] for e in current}
        project()
        sample=next(s for s in ss if s['uid'] in tests and not s.get('archived'))
        sample['memoryKind']='work'
        j.ingest(merged,[pid])
        assert any(e['session_id']==sample['uid'] for e in j.events([pid]))
        project()
        sample['memoryKind']='test'
        j.ingest(merged,[pid]);project()
        assert {e['id'] for e in raw}=={e['id'] for e in j.events(ids,raw=True)}
        assert not any(e['session_id']==sample['uid'] for e in j.events([pid]))
        print(dict(catalog=len(ss),groups=sum(bool(p.get('aliases')) for p in data['projects'])//2,parents=sum(bool(s.get('parentUid')) for s in ss),categories=collections.Counter(s['memoryKind'] for s in ss),raw=len(raw),visible=len(events),staleRevisions=len(before-{e['id'] for e in raw}),links=len(links),hiddenTests=len(tests),restore=True))
