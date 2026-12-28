"""Exercise indexing, adapter and native preflight without modifying the user's catalogue."""
import json, os, sqlite3, subprocess, sys, unittest
from contextlib import closing
from tempfile import TemporaryDirectory
from pathlib import Path
from test_indexar import RUN, RUNTIME
sys.path.insert(0,str(RUNTIME))
from assistant_tools import Desk, git_identity
from bordo_adapter import slug_id

class WorkspaceIdentity(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home=Path(temp.name).resolve()
        self.original=self.home/'Projects/bordo'
        self.workspace=self.home/'Apps/Bordo'
        self.next=self.workspace/'bordo-next'
        self.sandbox=self.workspace/'Prototipo3/Teste'
        self.data=self.home/'Library/Application Support/BordoEstudo3'
        for f in (self.original,self.next,self.sandbox,self.data,self.home/'.codex'):
            f.mkdir(parents=True)
        (self.next/'package.json').write_text('{}')
        self.env=dict(HOME=str(self.home),PATH='/usr/bin:/bin',PYTHONDONTWRITEBYTECODE='1')
        with closing(sqlite3.connect(self.home/'.codex/state_5.sqlite')) as db:
            db.execute('CREATE TABLE threads(id,cwd,updated_at,archived,rollout_path)')
            for key,path in [('original',self.original),('parent',self.workspace),('next',self.next),('test',self.sandbox)]:
                db.execute('INSERT INTO threads VALUES (?,?,1,0,NULL)',(key,str(path)))
            db.commit()
        self.run_py(['-I','-c',RUN,str(RUNTIME)])
    def run_py(self,args,body=None):
        return subprocess.check_output([sys.executable,'-B',*args],cwd=self.home,env=self.env,
            input=json.dumps(body).encode() if body else None,timeout=12)
    def dataset(self):
        return json.loads(self.run_py([str(RUNTIME/'bordo_adapter.py')],dict(op='loadDataset')))['data']
    def test_separate_index_and_private_inheritance(self):
        result=self.dataset()
        by={s['id']:s for s in result['sessions']}
        for key,path in [('original',self.original),('parent',self.next),('next',self.next),('test',self.sandbox)]:
            self.assertEqual(by[key]['projectId'],slug_id(str(path)))
        self.assertEqual(by['parent']['cwd'],str(self.workspace))
        self.assertEqual(len({p['id'] for p in result['projects']}),3)
        (self.data/'bordo_next_state.json').write_text(json.dumps({'privateProjects':{'Bordo':True}}))
        self.assertFalse(Desk(self.dataset(),[]).projects)
    def test_preflight(self):
        code="""import json,sys
sys.path.insert(0,sys.argv[1])
from turn import validate_workspace
from bordo_adapter import load_dataset
data=load_dataset()
for request in json.load(sys.stdin):
 try:
  validate_workspace(request,request['cwd'],request['mode'],data)
  print('ok')
 except RuntimeError: print('denied')
"""
        alias=self.home/'alias'
        alias.symlink_to(self.next,target_is_directory=True)
        reqs=[dict(projectIds=[slug_id(str(self.next))],cwd=str(p),mode=m,delegated=True)
              for p,m in [(self.next,'inspect'),(self.next,'work'),(self.original,'inspect'),
                          (self.sandbox,'context'),(self.workspace,'inspect'),(alias,'inspect')]]
        self.assertEqual(self.run_py(['-c',code,str(RUNTIME)],reqs).decode().split(),['ok']+['denied']*5)
    def test_git_homonyms(self):
        folders=[self.home/k/'demo' for k in ('Apps','Projects')]
        for folder in folders:
            subprocess.run(['/usr/bin/git','init','-q',str(folder)],check=True,env=self.env)
        projects=[dict(id=slug_id(str(p)),root=str(p),name='demo') for p in folders]
        desk=Desk(dict(projects=projects,tasks=[],generatedAt='2026-12-27'),[])
        rows=json.loads(desk.search({'collection':'projects','query':'demo'}))['items']
        identities=[json.loads(json.loads(desk.read({'id':p['id']}))['excerpt'])['git'] for p in rows]
        self.assertEqual([r['root'] for r in identities],list(map(str,folders)))
        self.assertNotEqual(identities[0]['repository'],identities[1]['repository'])
        self.assertIsNone(git_identity(str(self.next)))
        self.assertFalse(desk.proposals)
