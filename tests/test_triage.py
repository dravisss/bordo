import unittest, sys
from pathlib import Path
from datetime import datetime, timezone
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'packages/runtime'))
from triage import capture_events,triage


class Triage(unittest.TestCase):
    def test_diary(self):
        n=dict(id='t-local',title='A',createdAt='2026-04-01T10:00:00Z',source='Barra do Mac',projectId='a')
        self.assertEqual([x['entityId'] for x in capture_events([n,n])],['t-local'])

    def test_persisted_due_and_new_versions(self):
        d=dict(id='v1',projectId='a',projectName='A',title='Proposta',path='/fake',favorite=True,updatedAt='2026-04-01T10:00:00Z')
        saved=dict(resolvedAttention={'att-favorite-v1':'snoozed','risk':'snoozed'},
                   snoozedUntil={'att-favorite-v1':'2026-04-02T12:00:00Z','risk':'2026-04-02T12:00:00Z'})
        for hour in [11,12]:
            rows=[dict(id='risk',kind='risk')]
            triage(rows,[d,dict(d,id='v2'),dict(d,id='p',projectId='private')],[dict(id='a'),dict(id='private',private=True)],
                   saved,datetime(2026,4,2,hour,tzinfo=timezone.utc))
            self.assertEqual(len(rows),3)
            self.assertFalse(rows[0]['resolved'])
            self.assertEqual(rows[1]['resolved'],hour==11)
            self.assertFalse(rows[2]['resolved'])


if __name__=='__main__':unittest.main()
