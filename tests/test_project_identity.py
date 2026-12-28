import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from bordo_adapter import distinct_projects


class ProjectIdentity(unittest.TestCase):
    def test_homonyms(self):
        roots=['/Apps/demo','/Projects/demo']
        corpus={'projects':[dict(name='demo',root=r) for r in roots]}
        records=distinct_projects(corpus,{}, {})
        self.assertCountEqual([p['root'] for p in records],roots)
        self.assertTrue(all(p['roots']==[p['root']] for p in records))
        linked=distinct_projects(corpus,{}, {'links':{r:'demo' for r in roots}})
        self.assertEqual(len(linked),1)
        corpus['trees']=[dict(root=roots[0],path=roots[1])]
        self.assertEqual(len(distinct_projects(corpus,{},{})),1)


if __name__=='__main__':
    unittest.main()
