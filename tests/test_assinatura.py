import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'apps/macos'))
import sign_install as si


class Assinatura(unittest.TestCase):
    def test_filtra_certificados_e_recusa_ambiguidades(self):
        key = '1' * 40
        one = f'  1) {key} "Apple Development: A (123)"'
        both = one + '\n  2) ' + '2'*40 + ' "Apple Development: B (456)"'
        self.assertEqual(si.identity(one, None), key)
        self.assertEqual(si.identity(both, key), key)
        for listing, choice in [('',None),(one,'-'),(both,None),(one.replace('Apple Development','Developer ID Application'),None)]:
            with self.assertRaises(ValueError):
                si.identity(listing, choice)

    def test_cadeia(self):
        with patch.object(si,'run',return_value='Authority=Apple Development: A\nAuthority=Apple Root CA'):
            self.assertEqual(si.signature('tmp')['Authority'],'Apple Development: A')

    def test_recusa_regressoes(self):
        new = dict(Authority='Apple Development: A', Identifier=si.BUNDLE, TeamIdentifier='A123456789', CDHash='new')
        prev = dict(new, CDHash='old')
        si.compare(prev,new)
        for change in [dict(TeamIdentifier='B123456789'),dict(Identifier='outro'),dict(Authority=''),dict(CDHash='old')]:
            with self.assertRaises(ValueError):
                si.compare(prev,dict(new,**change))

    def test_troca_atomica_e_restauracao(self):
        with TemporaryDirectory() as tmp:
            a,b = Path(tmp)/'old.app',Path(tmp)/'new.app'
            for app in (a,b):
                app.mkdir()
                (app/'build').write_text(app.name)
            si.swap(a,b)
            self.assertEqual((a/'build').read_text(),b.name)
            si.swap(a,b)
            self.assertEqual((a/'build').read_text(),a.name)


if __name__=='__main__':
    unittest.main()
