"""Real native JSON bridge and discovery in a disposable HOME, without a model or server."""
import json
import os
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

runtime=Path(__file__).resolve().parents[1]/'packages/runtime'


class AssistantLocalAdapter(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home=Path(temp.name).resolve()
        self.project=self.home/'Apps'/'Ensaio'
        self.project.mkdir(parents=True)
        self.index=self.home/'Library/Application Support/BordoEstudo3/acervo.json'
        self.index.parent.mkdir(parents=True)
        self.env=dict(HOME=str(self.home),PATH='/usr/bin:/bin',PYTHONDONTWRITEBYTECODE='1')
        self.file=self.project/'rascunho.md'
        self.file.write_text('aprovado')
        self.reindex()
    def reindex(self):
        root=str(self.project)
        skills=json.loads(subprocess.check_output([sys.executable,'-B','-c',
           'from skills import discover;import json,sys;print(json.dumps(discover([sys.argv[1]])))',root],
            cwd=runtime,env=self.env))
        stat=self.file.stat()
        self.index.write_text(json.dumps(dict(projects=[dict(root=root,name='Ensaio')],
            sessions=[dict(tool='Claude',root=root,id='123',title='Revisar o relatório',refs=[str(self.file)])],
            library=[dict(path=str(self.file),root=root,t=stat.st_mtime,size=stat.st_size,stamp=str(stat.st_mtime_ns),
                          changeStamp=str(stat.st_ctime_ns))],skills=skills)))
    def call(self,req,script='bordo_adapter.py'):
        return json.loads(subprocess.check_output([sys.executable,'-B',str(runtime/script)],env=self.env,
                        input=json.dumps(req).encode('utf-8'),cwd=self.home))
    def test_atomic_sidebar(self):
        self.call(dict(op='saveDrafts',drafts={'assistant':'teste'}))
        first=dict(groupOrder=['work','agents'],itemOrder={'pinned':[]},collapsed={})
        second=dict(first,groupOrder=['agents','work'])
        self.call(dict(op='saveState',patch=dict(sidebarConfig=first)))
        req=dict(op='saveState',expected=dict(sidebarConfig=first,previousSidebar=None),
                 patch=dict(sidebarConfig=second,previousSidebar=first))
        self.assertTrue(self.call(req)['ok'])
        req['patch']['sidebarConfig']=first
        self.assertTrue(self.call(req)['conflict'])
        data=self.call(dict(op='loadDataset'))['data']
        self.assertEqual(data['sidebarConfig'],second)
        self.assertEqual(data['previousSidebar'],first)
        self.assertEqual(data['drafts']['assistant'],'teste')

    def test_profile_inventory(self):
        import sqlite3
        d=self.home/'.hermes/profiles/exemplo'
        d.mkdir(parents=True)
        with sqlite3.connect(d/'state.db') as db:
            db.execute('create table sessions(title text)')
            db.execute("insert into sessions values ('privado')")
        (self.home/'.hermes/state.db').write_text('falha')
        info=self.call(dict(op='bordoApi',action='clientInventory',input=dict(agent='Hermes')))['result']
        self.assertEqual((info['sources'],info['unreadable'],info['records']),(1,1,1))
        self.assertNotIn('privado',str(info))
        self.assertNotIn('exemplo',str(info))

    def test_project_rule_and_settings(self):
        read=lambda:self.call(dict(op='loadDataset'))['data']
        pid=read()['projects'][0]['id']
        rule=dict(text='Use um exemplo visual',updatedAt='2026-12-27T00:00:00Z')
        self.call(dict(op='saveDrafts',drafts=dict(assistant='rascunho preservado')))
        patch=dict(projectRules={pid:rule},models={'Hermes':'deepseek-v4.1-flash'},defaultAgent='Hermes',
            sidebarConfig=dict(groupOrder=['work','agents','system'],itemOrder={},collapsed={'work':True}))
        self.call(dict(op='saveState',patch=patch))
        d=read()
        self.assertEqual(d['sidebarConfig']['groupOrder'],patch['sidebarConfig']['groupOrder'])
        self.assertTrue(d['sidebarConfig']['collapsed']['work'])
        self.assertEqual(d['models'],patch['models'])
        self.assertEqual([f['projectId'] for f in d['memoryFacts'] if f['id'].startswith('rule-')],[pid])
        self.call(dict(op='saveState',patch=dict(projectRules={})))
        d=read()
        self.assertFalse(any(f['id'].startswith('rule-') for f in d['memoryFacts']))
        self.assertEqual(d['drafts']['assistant'],'rascunho preservado')
        self.assertEqual(self.file.read_text(),'aprovado')
    def test_reload_delivery_and_skill(self):
        data=self.call(dict(op='loadDataset'))['data']
        projectId=data['projects'][0]['id']
        deliveryId=data['deliverables'][0]['id']
        receipt=self.call(dict(op='bordoApi',action='approve',input=dict(deliveryId=deliveryId,value=True)))
        self.assertTrue(receipt['result']['items'][0]['approved'])
        self.assertTrue(self.call(dict(op='loadDataset'))['data']['deliverables'][0]['approved'])
        args=dict(projectId=projectId,name='verificar',description='Verificar relatório',root=str(self.project),
                  inputs=['Relatório de teste'],actions=['Conferir totais'],restrictions=['Somente leitura'],
                  sessionUids=['claude:123'],example='Conferir totais fictícios')
        saved=self.call(dict(op='bordoApi',action='createLocalSkill',input=args))
        self.assertTrue(saved['ok'],saved)
        self.file.write_text('revisado')
        self.reindex()
        fresh=self.call(dict(op='loadDataset'))['data']
        self.assertFalse(fresh['deliverables'][0]['approved'])
        local=fresh['skills'][0]
        self.assertEqual(local['projectId'],projectId)
        self.assertEqual(local['scope'],'project')
        self.assertEqual(local['id'],saved['result']['id'])
        read=dict(op='skillRead',targetClient='Hermes',path=local['path'],projectRoot=str(self.project))
        self.assertIn('Conferir totais',self.call(read,'skills.py')['content'])
        self.call(dict(op='saveState',patch=dict(privateProjects=dict(Ensaio=True))))
        self.assertTrue(self.call(read,'skills.py')['incompatible'])


if __name__=='__main__':
    unittest.main()
