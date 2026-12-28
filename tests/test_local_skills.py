import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages'/'runtime'))
import local_skills
import skills


class TestLocalSkills(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        home=Path(temp.name).resolve()
        for context in (patch.object(Path,'home',return_value=home),patch.object(skills,'HOME',home),patch.object(skills,'CATALOGS',[])):
            context.start()
            self.addCleanup(context.stop)
        self.root=home/'alpha'
        self.root.mkdir()
        self.data=dict(projects=[dict(root=str(self.root),id='p1')],sessions=[
             dict(uid='h:'+str(i),projectId='p1',title=title)
             for i,title in enumerate(['Revisar relatório mensal','Revisar relatório mensal de vendas','Revisar relatório mensal de operações','Planejar teste de contrato'])])
        self.args=dict(projectId='p1',root=str(self.root),sessionUids=['h:0','h:1'],name='revisar-relatorio',
                       description='Verifica o relatório antes do envio.',inputs=['Relatório'],
                       actions=['Verificar vendas','Conferir operações'],restrictions=['Somente leitura'],
                       example='Relatório de vendas de abril.')
    def test_pattern(self):
        report=local_skills.patterns(self.data,'p1')
        hit=report['groups'][0]
        self.assertEqual(hit['mentions'],3)
        self.assertEqual(hit['exceptions'][0]['uid'],'h:3')
        self.assertEqual(len(hit['examples']),3)
        self.assertIn('hipótese',[g['status'] for g in report['groups']])
    def test_create_rehearse_rediscover(self):
        receipt=local_skills.create(self.data,self.args)
        self.assertEqual(receipt['checks'][0]['terms'],['vendas'])
        self.assertFalse(receipt['checks'][1]['terms'])
        self.assertEqual(local_skills.create(self.data,self.args),receipt)
        path=self.root/'.agents/skills/revisar-relatorio/SKILL.md'
        self.assertEqual(receipt['path'],str(path))
        original=path.read_text()
        self.assertNotIn(self.args['example'],original)
        self.assertEqual(skills.discover([str(self.root)])[0]['scope'],'project')
        with self.assertRaises(ValueError):
            local_skills.create(self.data,{**self.args,'description':'Alterada'})
        self.assertEqual(path.read_text(),original)
    def test_refuse_other_scopes_and_links(self):
        for invalid in [dict(name='ao-teste'),dict(name='../escape'),dict(sessionUids=['other']),
                        dict(root='/tmp'),dict(description='token=secret'),dict(actions=['x\n# y'])]:
            with self.assertRaises(ValueError):local_skills.create(self.data,{**self.args,**invalid})
        (self.root/'.agents').symlink_to(self.root.parent)
        with self.assertRaises(OSError):local_skills.create(self.data,self.args)
        self.assertFalse((self.root.parent/'skills').exists())
        self.data['projects'][0]['private']=True
        with self.assertRaises(ValueError):local_skills.patterns(self.data,'p1')
        with self.assertRaises(ValueError):local_skills.create(self.data,self.args)


if __name__=='__main__':
    unittest.main()
