import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from curation import curate,visible
from knowledge import rows_for

class Curation(unittest.TestCase):
    def setUp(self):
        self.p=[dict(id='a',name='CÓDHEX',root='/Apps/CÓDHEX',source='mac',private=False),
                dict(id='b',name='CÓDHEX',source='api',private=False),
                dict(id='c',name='OrgMap',source='mac',private=False)]
        self.s=[dict(uid=k,id=k,tool='Codex',projectId='a',projectName='CÓDHEX',title='Atlas',updatedAt='2026-12-01T12:00:00Z') for k in 'abcdefg']
        self.s[1].update(parentUid='a',child=True)
        self.s[2].update(parentUid='b',child=True)
        self.s[3].update(title='Retomar Lume no OrgMap')
        self.s[4].update(nativeSource='cron')
        self.s[5].update(title='oi')
        self.s[6].update(cwd='/Apps/Bordo/Prototipo3/Teste')
    def test_classification(self):
        curate(self.p,self.s,{})
        self.assertEqual([s['memoryKind'] for s in self.s],['work','execution','execution','review','automation','casual','test'])
        self.assertEqual(self.p[0]['familyId'],'b')
        self.assertEqual(self.s[2]['threadUid'],'a')
        self.assertEqual(self.s[0]['childUids'],['b'])
        curate(self.p,self.s,{'memoryChoices':{'a':'omit','g':'work'},'sessionAssignments':{'d':'a'}})
        data=dict(projects=self.p,sessions=self.s)
        self.assertEqual([r['sessionId'] for r in rows_for(data,'a')],['d','g'])
        self.assertEqual(len(rows_for(data,'a',raw=True)),7)
        self.assertEqual(self.s[0]['childUids'],['b'])
    def test_recheck(self):
        from knowledge import recheck_hits
        from unittest.mock import patch
        row=rows_for(dict(projects=self.p,sessions=self.s),'a')[0]
        hit=dict(row,kind="pedido",excerpt="Revisar o Atlas")
        latest=dict(row,revision="updated")
        hits=[hit]
        with patch('knowledge.transcript',return_value=[("user","Revisar o Atlas")]):
            recheck_hits("pedido",hits,[latest])
            self.assertEqual(hits[0]["revision"],"updated")
        with patch('knowledge.transcript',return_value=[("user","Outro pedido")]):
            for rows in ([],[latest],[dict(latest,projectId="outro")]):
                with self.assertRaises(PermissionError):recheck_hits("pedido",[hit],rows)

    def test_scope(self):
        self.p[1]['private']=True
        self.s[1]['projectId']='c'
        self.s[6]['archived']=True
        curate(self.p,self.s,{'memoryChoices':{'g':'work'}})
        self.assertNotIn('familyId',self.p[0])
        self.assertNotIn('parentUid',self.s[1])
        self.assertFalse(visible(self.s[6]))
if __name__=='__main__':unittest.main()
