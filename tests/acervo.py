"""Provas da fronteira de leitura. Não altera o índice ou as conversas reais."""
import sys,json,subprocess, tempfile, pathlib
from collections import Counter
base=pathlib.Path(sys.argv[1]).resolve()
sys.path.insert(0,str(base))
import bordo_adapter as b, bordo_runtime as runtime
raw=json.loads(b.ACERVO_PATH.read_text())
def load():
    return json.loads(subprocess.check_output(['/usr/bin/python3','-B',str(base/'bordo_adapter.py')],input=b'{"op":"loadDataset"}'))['data']
d=load()
print('Índice',d['generatedAt'])
for key in ['projects','tasks','sessions','deliverables','rooms','skills','memoryFacts','memoryEdges']:
    rows=d[key]
    ids=[r['uid' if key=='sessions' else 'id'] for r in rows]
    assert len(set(ids))==len(rows), (key,len(rows)-len(set(ids)))
    print(key,len(rows))
assert len(d['sessions'])==len(raw['sessions'])
assert len(d['deliverables'])==len(raw['library']['rows'])
assert len(d['positions'])==len([n for n in raw['archive']['graph']['nodes'] if n['type']=='project'])
assert sum(len(day['commits']) for day in d['diary'])==len(raw['memory']['git'])
assert sum(row['count'] for day in d['diary'] for row in day['sessionCountByProject'])==sum(bool(s['updatedAt']) for s in d['sessions'])
ids={p['id'] for p in d['projects']}
for key in ('sessions','tasks','deliverables','worktrees'):
    rows=d['environment'][key] if key=='worktrees' else d[key]
    invalid=[r for r in rows if r.get('projectId') and r['projectId'] not in ids]
    print('sem vínculo',key,len(invalid))
    assert not invalid
print('por harness',Counter(s['tool'] for s in d['sessions']))
with tempfile.TemporaryDirectory(prefix='bordo-',dir='/tmp') as temp:
    runtime.APP_DIR=pathlib.Path(temp); runtime.DB_PATH=runtime.APP_DIR/'test.db'
    assert runtime.record_fact(dict(id='d1',projectId='a',title='Decisão local'))['ok']
    assert runtime.query_memory({'projectId':'a'})['facts'][0]['id']=='d1'
    assert runtime.query_memory({'projectId':'b'})['facts']==[]
    print('SQLite: gravação, reabertura e isolamento OK')
