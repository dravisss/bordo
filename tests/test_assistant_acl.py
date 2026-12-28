import json,sys,unittest
from pathlib import Path
from tempfile import TemporaryDirectory
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from assistant_tools import Desk, clean
from assistant_pilot import fixture
class Boundaries(unittest.TestCase):
 def test_rooms(self):
  d=fixture()
  d['rooms']=[dict(id='a1',title='privateText',projectIds=['a'],messages=[dict(role='assistant',scopeIds=['p'],text='privateText'),dict(role='assistant',scopeIds=['a'],text='publicText')])]
  desk=Desk(d,['a'])
  self.assertNotIn('privateText',desk.search(dict(collection='rooms')))
  preview=desk.read({'id':'a1'})
  self.assertNotIn('privateText',preview)
  self.assertIn('publicText',preview)
 def test_nested(self):
  with TemporaryDirectory() as td:
   d=fixture()
   root=Path(td).resolve()
   folder=root/'child';folder.mkdir()
   f=folder/'private.md';f.write_text('privateText')
   d['projects'][0]['root']=str(root);d['projects'][2]['root']=str(folder)
   d['deliverables']=[dict(id='f1',title='privateText',projectId='a',path=str(f))]
   desk=Desk(d,[])
   self.assertNotIn('privateText',desk.search(dict(collection='deliverables')))
   self.assertNotIn('privateText',desk.read({'id':'f1'}))
 def test_identifiers(self):
  self.assertEqual(clean('api-task-92ae77138efa21'),'api-task-92ae77138efa21')
  self.assertNotIn('secretValue',clean('{"token":"secretValue"}'))
if __name__=='__main__':unittest.main()
