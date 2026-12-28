import os
import sys
import unittest
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from delivery_actions import evidence, execute, read_ledger, identity


class Deliveries(unittest.TestCase):
    def setUp(self):
        temp=TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.ledger=self.root/'state'/'history.json'
        self.a=self.root/'rascunho.md'
        self.b=self.root/'final-3.md'
        self.a.write_text('Relatório\nMarço\n')
        self.b.write_text('Relatório\nAbril\n')
        self.paths=[self.a,self.b]
    def dataset(self):
        data=dict(projects=[dict(id='p',root=str(self.root))],deliverables=[],
                  sessions=[dict(uid='claude:1',projectId='p',refs=[str(self.a)]),
                            dict(uid='claude:2',projectId='outro',refs=[str(self.a)])])
        for uid,path in enumerate(self.paths):
            meta=path.lstat()
            data['deliverables'].append(dict(id=str(uid),path=str(path),projectId='p',approved=not uid,
                favorite=False,fileStamp=str(meta.st_mtime_ns),changeStamp=str(meta.st_ctime_ns)))
        evidence(data,self.ledger)
        return data
    def act(self,op,**args):
        return execute(self.dataset(),op,args,self.ledger)
    def test_content_identity_and_reindex(self):
        d=self.dataset()['deliverables'][0]
        self.assertTrue(d['legacyApproval'])
        self.assertFalse(d['approved'])
        self.assertEqual(d['origins'],['claude:1'])
        approval=self.act('approve',deliveryId='0',value=True)['items'][0]
        self.assertTrue(approval['approvedAt'])
        self.act('favorite',deliveryId='0',value=True)
        self.act('groupDeliveries',deliveryIds=['0','1'],collection='Trimestre')
        restored=self.dataset()['deliverables']
        self.assertTrue(restored[0]['favorite'])
        self.assertEqual(approval['approvedAt'],restored[0]['approvedAt'])
        self.assertFalse(restored[1]['approved'])
        self.assertTrue(all(d['savedCollection']=='Trimestre' for d in restored))
        self.assertTrue(self.a.exists() and self.b.exists())
        info=self.a.stat()
        original=self.a.read_bytes()
        self.a.write_bytes(original.replace(b'Mar',b'Abr'))
        os.utime(self.a,ns=(info.st_atime_ns,info.st_mtime_ns))
        changed=self.dataset()['deliverables'][0]
        self.assertNotEqual(changed['contentId'],approval['contentId'])
        self.assertFalse(changed['approved'] or changed['favorite'])
        self.assertEqual(changed['savedCollection'],'Trimestre')
        with self.assertRaises(ValueError):
            self.act('approve',deliveryId='0',value=True,expectedChanges=[d['changeStamp']])
        self.a.write_bytes(original)
        self.assertTrue(self.dataset()['deliverables'][0]['approved'])
        self.act('approve',deliveryId='0',value=False)
        self.assertFalse(self.dataset()['deliverables'][0]['approved'])
        history=read_ledger(self.ledger)[identity(self.a)]['approvals'][approval['contentId']]
        self.assertEqual([event['approved'] for event in history],[True,False])
    def test_compare(self):
        result=self.act('compareDeliveries',deliveryId='0',otherId='1')
        self.assertIn('A · linhas 2–2 · Março',result['comparison'])
        self.assertIn('B · linhas 2–2 · Abril',result['comparison'])
        binary=self.root/'demo.pdf'
        binary.write_bytes(b'%PDF-1.5')
        self.paths[1]=binary
        self.assertIn('metadados',self.act('compareDeliveries',deliveryId='0',otherId='1')['comparison'])
        self.assertFalse(self.ledger.exists())
    def test_presentation(self):
        self.paths=[self.root/'rascunho.pptx',self.root/'final-3.pptx']
        for path,text in zip(self.paths,['Versão A','Versão B']):
            with zipfile.ZipFile(path,'w') as doc:
                doc.writestr('ppt/slides/slide3.xml',f'<a:t xmlns:a="urn:test">{text}</a:t>')
        report=self.act('compareDeliveries',deliveryId='0',otherId='1')['comparison']
        self.assertIn('slide3.xml',report)
        self.assertIn('Versão A',report)
        self.assertIn('Versão B',report)
    def test_no_partial_or_private_changes(self):
        data=self.dataset()
        self.b.unlink()
        self.b.symlink_to(self.a)
        with self.assertRaises(ValueError):
            execute(data,'groupDeliveries',dict(deliveryIds=['0','1'],collection='abc'),self.ledger)
        data['projects'][0]['private']=True
        with self.assertRaises(ValueError):
            execute(data,'approve',dict(deliveryId='0',value=True),self.ledger)
        self.assertFalse(self.ledger.exists())


if __name__=='__main__':
    unittest.main()
