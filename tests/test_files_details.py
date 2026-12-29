"""A leitura de pasta com detalhes é opcional e continua presa às pastas do acervo."""
import json, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'packages/runtime'))
import files


class FolderDetails(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        base = Path(self.tmp.name).resolve()
        self.root = base / 'projeto'
        (self.root / 'src').mkdir(parents=True)
        (self.root / 'src/a.ts').write_text('a')
        (self.root / 'src/.oculto').write_text('x')
        (self.root / 'leia.md').write_text('oi')
        (base / 'fora').mkdir()
        self.fora = base / 'fora'
        acervo = base / 'acervo.json'
        acervo.write_text(json.dumps({'projects': [{'root': str(self.root)}]}))
        p = patch.object(files, 'ACERVO_PATH', acervo)
        p.start()
        self.addCleanup(p.stop)

    def test_default_shape_is_unchanged(self):
        rows = files.run({'op': 'listFolder', 'path': str(self.root)})['rows']
        self.assertEqual([set(r) for r in rows], [{'path', 'name', 'isDirectory', 'size'}] * 2)

    def test_details_count_visible_items(self):
        rows = files.run({'op': 'listFolder', 'path': str(self.root), 'details': True})['rows']
        self.assertEqual((rows[0]['name'], rows[0]['items']), ('src', 1))
        self.assertNotIn('items', rows[1])
        self.assertTrue(rows[1]['modifiedAt'].endswith('+00:00'))

    def test_outside_stays_blocked(self):
        with self.assertRaises(ValueError):
            files.run({'op': 'listFolder', 'path': str(self.fora), 'details': True})


if __name__ == '__main__':
    unittest.main()
