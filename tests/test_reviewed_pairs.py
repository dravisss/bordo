import sys, unittest, tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from project_identity import reconcile, normalize

class ReviewedPairs(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = str(Path(folder.name).resolve())
        base = dict(private=False, pinned=False, tags=[], createdAt='2026', updatedAt='2026',lastActivityAt='2026')
        self.local = dict(base, id='repo', name='repo', source='mac', status='paused',root=root,roots=[root])
        self.remote = dict(base, id='api-a', name='Produto', source='api', apiId='a',
                           status='active',roots=[],context='registro',nextStep='seguir')
        self.projects = [self.local,self.remote]
        self.audit = {'api-a':dict(name='Produto', confirmedLocal='repo',confirmedRoot=root)}
        self.bindings = {'a':None}
        self.saved = dict(sidebarConfig=dict(itemOrder=dict(pinned=['api-a','repo'])))
        self.ids = {'a':'api-a'}

    def apply(self):
        return reconcile(self.projects,{},self.ids,self.saved,self.audit,self.bindings)

    def test_alias(self):
        redirects = self.apply()
        self.assertEqual(redirects, {'api-a':'repo'})
        self.assertEqual(self.ids['a'],'repo')
        self.assertEqual(self.projects,[self.local])
        self.assertEqual(self.local['context'],'registro')
        self.assertEqual(self.local['nextStep'],'seguir')
        self.assertEqual(self.local['status'],'active')
        self.assertEqual(self.saved['sidebarConfig']['itemOrder']['pinned'],['repo'])
        self.assertEqual(normalize(dict(projects=['api-a','repo']),dict(projectRedirects=redirects))['projects'],['repo'])

    def test_fail_closed(self):
        for obj,key,value in [(self.remote,'private',True),(self.local,'private',True),
            (self.local,'status','archived'),(self.remote,'name','Outro'),
            (self.audit['api-a'],'confirmedRoot','/'),(self.bindings,'a','/other')]:
            original=obj[key]
            obj[key]=value
            self.assertEqual(self.apply(),{})
            obj[key]=original
        self.audit['api-b']=self.audit['api-a']
        self.assertEqual(self.apply(),{})
        self.assertEqual(len(self.projects),2)
