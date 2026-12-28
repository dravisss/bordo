import json, os, sys, unittest, tempfile, subprocess
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'packages/runtime'))
import fontes, biblioteca

class Cache(unittest.TestCase):
    def test_timeout_erro_recuperacao(self):
        original = dict(online=True, projects=[], tasks=[{'id':'a'}], events=[], graph={'nodes':[]})
        errors=[]
        with patch.object(fontes.sp,'run',side_effect=subprocess.TimeoutExpired('local',12)):
            first=fontes.load_archive(original,errors)
        self.assertFalse(first['online'])
        self.assertTrue(original['online'])
        with patch.object(fontes.sp,'run') as api:
            api.return_value.stdout=b'{"ok":false}'
            second=fontes.load_archive(first,errors)
            self.assertEqual(second['tasks'],original['tasks'])
            self.assertEqual(second['graph'],original['graph'])
            api.return_value.stdout=json.dumps(dict(original,tasks=[]))
            self.assertEqual(fontes.load_archive(second,errors)['tasks'],[])
        self.assertEqual(len(errors),2)

    def test_varredura_parcial(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp).resolve()
            a,b=folder/'a',folder/'b'
            a.mkdir();b.mkdir()
            roots=[str(a),str(b)]
            for d in (a,b):(d/'final.pdf').write_bytes(b'ok')
            old=biblioteca.discover(roots,[])
            self.assertEqual(len(old['rows']),2)
            (a/'final.pdf').unlink()
            with patch.object(biblioteca.time,'monotonic',side_effect=[0,1,4]):
                partial=biblioteca.discover(roots,[],old)
            self.assertEqual([r['root'] for r in partial['rows']],[str(b)])
            (b/'final.pdf').unlink()
            (b/'final.pdf').symlink_to('/etc/hosts')
            with patch.object(biblioteca.time,'monotonic',side_effect=[0,4]):
                self.assertEqual(biblioteca.discover(roots,[],old)['rows'],[])

if __name__=='__main__':unittest.main()
