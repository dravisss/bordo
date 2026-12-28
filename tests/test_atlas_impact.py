import json,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from assistant_tools import Desk
from agent_exchange import Exchange

class Impact(unittest.TestCase):
    def setUp(self):
        self.data=dict(projects=[dict(id='p',name='P'),dict(id='q',name='Q'),dict(id='hidden',private=True)],
            tasks=[dict(id='api-task-'+k,projectId=v,title=k) for k,v in [('a','p'),('b','p'),('c','q'),('d','hidden')]],
            memoryEdges=[],environment={},generatedAt='agora')
        self.d=Desk(self.data,[])
        self.d.search(dict(collection='tasks',query='a'))
    def edge(self,a,b,kind='blocks',origin='declared'):
        self.data['memoryEdges'].append(dict(id=a+b,source=a,target=b,type='relates_to',label=kind,origin=origin,evidence=['token=protegido123']))
    def test_chain(self):
        self.edge('a','b')
        self.edge('c','b','depends_on')
        self.edge('c','a')
        self.edge('b','d')
        self.edge('a','q',origin='derived')
        result=self.d.impact(dict(id='api-task-a',showMap=True))
        self.assertNotIn('api-task-d',result)
        self.assertNotIn('protegido123',result)
        data=json.loads(result)
        self.assertEqual(data['declaredChains'],[dict(ids=['api-task-'+k for k in 'abca'],cycle=True,truncated=False)])
        self.assertEqual(data['signalsOnly'],['q'])
        self.assertEqual(self.d.proposals,[dict(op='atlasImpact',direct=True,args=dict(taskId='api-task-a'))])
        self.assertNotIn('bd',self.d.seen)
    def test_only_one_destination(self):
        self.d.impact(dict(id='api-task-a',showMap=True))
        self.d.propose(dict(operation='focusAtlas',arguments=dict(taskId='api-task-a',at='2026-12-20',compareAt='today')))
        self.assertEqual(len(self.d.proposals),1)
        self.assertTrue(self.d.proposals[0]['direct'])
        self.assertEqual(self.d.proposals[0]['args']['compareAt'],'today')
        self.assertIn('erro',self.d.propose(dict(operation='focusAtlas',arguments=dict(taskId='api-task-d'))))
    def test_scope(self):
        self.edge('a','c')
        self.edge('a','b','uses')
        self.edge('a','p',origin='derived')
        ex=Exchange(self.data,['p'])
        self.assertIn('erro',ex.handlers['bordo_impacto'](dict(id='api-task-a')))
        ex.desk.search(dict(collection='tasks'))
        result=json.loads(ex.handlers['bordo_impacto'](dict(id='api-task-a')))
        self.assertEqual(result['declaredChains'],[])
        self.assertEqual(result['signalsOnly'],['p'])
        self.assertFalse(ex.desk.proposals)
    def test_limit(self):
        for i in range(25):
            self.data['tasks'].append(dict(id='api-task-z'+str(i),title='z',projectId='p'))
            self.edge('a','z'+str(i))
        ex=Desk(self.data,[])
        ex.search(dict(collection='tasks'))
        result=json.loads(ex.impact(dict(id='api-task-a')))
        self.assertEqual(len(result['declaredChains']),12)
        self.assertTrue(result['clipped'])
