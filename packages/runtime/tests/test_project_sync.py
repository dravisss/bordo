import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import bordo_adapter as adapter


class ProjectSync(unittest.TestCase):
    def project(self, local=True, linked=True, cached=False, **fields):
        pid = adapter.slug_id('/test/a') if local else 'api-p'
        row = dict(id='p', name='A', created_at=1, updated_at=2, subtitle='Propósito', **fields)
        archive = dict(online=not cached, cached=cached, projects=[row] if linked else [])
        index = dict(archive=archive, projects=[dict(name='A', root='/test/a')] if local else [])
        state = dict(context={pid: 'antigo'}, next={pid: 'local'} if local else {})
        sources = {adapter.ACERVO_PATH: index, adapter.STATE_PATH: state}
        with patch.object(adapter, 'read_json', side_effect=lambda path, d: sources.get(path, d)), \
             patch.object(adapter, 'legacy', return_value={}):
            return adapter.load_dataset()['projects'][0]

    def test_linked(self):
        p = self.project(description='atual', nextStep='novo')
        self.assertEqual((p['context'],p['nextStep'],p['legacyContext']), ('atual','novo','antigo'))
        self.assertEqual(p['apiFields']['description'], p['context'])

    def test_api_only_does_not_use_subtitle(self):
        p = self.project(local=False,description='atual')
        self.assertEqual((p['context'],p['nextStep']), ('atual',''))

    def test_cleared_fields_stay_empty_even_offline(self):
        for cached in (False,True):
            p = self.project(description=None,nextStep='',cached=cached)
            self.assertEqual((p['context'],p['nextStep']), ('',''))

    def test_local(self):
        p = self.project(linked=False)
        self.assertEqual((p['context'],p['nextStep']), ('antigo','local'))
