"""Safety boundaries for canonical identity, anonymous decisions and retention."""
import sys, unittest, tempfile, json
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
import curator as c
from curation import curate
from project_identity import unify,normalize,APP,API

class Curator(unittest.TestCase):
    def setUp(self):
        self.projects=[dict(id=k,name=n,private=False,status='active',source='mac',root=k,roots=[k]) for k,n in [('inbox','Claude · Avulsas'),('target','OrgMap')]]
        self.s=dict(uid='claude:abc',id='abc',projectId='inbox',projectName=self.projects[0]['name'],tool='Claude',title='Design do OrgMap',external=True,updatedAt='2026-12-27T12:32:00Z')
        self.r=c.observe(self.s,[('user','Ajuste a interface do OrgMap')],{'orgmap':'target'})
        self.root=tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.folder=Path(self.root.name)
        (self.folder/'harnesses').mkdir()
        (self.folder/'harnesses/scope.json').write_text('["target"]')
        location=patch.object(c,'ROOT',self.folder/'intelligence')
        location.start()
        self.addCleanup(location.stop)
        c.write(self.folder,dict(rows={self.s['uid']:self.r}))
    def run_view(self,saved=None):
        s=dict(self.s)
        cache=c.read(self.folder)
        with patch.object(c,'read',return_value=cache):curate(self.projects,[s],saved or {})
        return s
    def vote(self,rev=None,vote='associate'):
        c.decide(self.folder,[[self.s['uid'],rev or self.r['stamp'],'target',{}]],json.dumps({'items':[dict(id=0,vote=vote)]}))
    def test_automatic_routing_and_override(self):
        self.assertEqual(self.run_view()['memoryKind'],'review')
        self.vote()
        linked=self.run_view()
        self.assertEqual((linked['projectId'],linked['originProjectId'],linked['uid']),('target','inbox','claude:abc'))
        self.assertEqual(self.run_view({'memoryChoices':{'claude:abc':'work'}})['projectId'],'inbox')
        self.assertEqual(self.run_view({'memoryChoices':{'claude:abc':'omit'}})['memoryKind'],'omit')
        self.projects[1]['private']=True
        self.assertEqual(self.run_view()['projectId'],'inbox')
    def test_invalid_stale_and_ambiguous(self):
        with self.assertRaises(ValueError):self.vote(vote='anything')
        self.vote('older')
        self.assertEqual(self.run_view()['projectId'],'inbox')
        self.r['candidates'].append(dict(pid='other',title=False,requests=1))
        c.write(self.folder,dict(rows={self.s['uid']:self.r}))
        self.vote()
        self.assertEqual(self.run_view()['projectId'],'inbox')
    def test_no_transcript_and_no_credential_export(self):
        self.assertNotIn('Ajuste',(self.folder/c.FILE).read_text())
        self.assertEqual((self.folder/c.FILE).stat().st_mode&0o077,0)
        with patch('local_messages.messages',side_effect=AssertionError) as read:
            self.projects[0]['private']=True
            stats=c.scan(dict(projects=self.projects,sessions=[self.s]),self.folder)
            self.assertEqual(stats['scanned'],0)
            read.assert_not_called()
    def test_routines(self):
        result=c.observe(self.s,[('user','<scheduled-task name="wakeup-crdits">'),('assistant','Falhou')],{})
        self.assertTrue(result['incident'])
        self.assertEqual(result['routine'],'wakeup-crdits')
        names={c.observe(dict(self.s,nativeSource='cron',title='rotina · Dec '+d+' 21:00'),[],{})['routine'] for d in ['11','12']}
        self.assertEqual(names,{'rotina'})
    def test_favorite_does_not_change_memory(self):
        s=self.run_view({'sessionFavorites':{'claude:abc':True}})
        self.assertTrue(s['favorite'])
        self.assertEqual(s['memoryKind'],'review')
    def test_real_identity_requires_both_roots(self):
        home=Path('/home/example')
        a,b=self.projects
        for p,pid,path in [(a,APP,'Apps/Bordo/bordo-next'),(b,API,'Projects/bordo')]:
            p.update(id=pid,root=str(home/path),roots=[str(home/path)],pinned=False,createdAt='1',updatedAt='2',tags=[])
        b.update(apiId='archive',nextStep='retomar')
        a['private']=True
        self.assertFalse(unify(self.projects,{},{},{},{},home))
        a['private']=b['private']=False
        ids={};api={'archive':API}
        redirects=unify(self.projects,ids,{},api,{},home)
        self.assertEqual(len(self.projects),1)
        self.assertEqual((api['archive'],a['nextStep'],len(a['repositories'])),(APP,'retomar',2))
        self.assertEqual(normalize(dict(projects=[API,APP]),dict(projectRedirects=redirects))['projects'],[APP])
