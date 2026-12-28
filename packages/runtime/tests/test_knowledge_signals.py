import json
import unittest
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from knowledge_signals import signals

NOW = '2026-12-28T12:00:00Z'
LAST = '2026-12-28T11:58:00Z'
PAST = '2026-11-01T12:00:00Z'


class TestSignals(unittest.TestCase):
    def setUp(self):
        self.data = dict(generatedAt=NOW, tasks=[], memoryEdges=[], sessions=[], memoryFacts=[],
                         environment={'processes': []}, projects=[
            dict(id=p, name=p, private=False, status='active', lastActivityAt=PAST, updatedAt=PAST)
            for p in ['a', 'b']])

    def rules(self):
        return [r['rule'] for r in signals(self.data, 'a')['signals']]

    def fact(self, kind, at=LAST, owner='a', session=None, **kw):
        f = dict(projectId=owner, id=f'f{len(self.data["memoryFacts"])}',
                 kind='decision' if kind == 'decision' else 'event',
                 detail=json.dumps(dict(project_id=owner, kind=kind, data=kw, session_id=session)),
                 validFrom=at, recordedAt=at)
        self.data['memoryFacts'].append(f)
        return f

    def task(self, due):
        self.data['tasks'].append(dict(projectId='a', id='t', criteria='c', status='open',
                                       dueDate=due, updatedAt=PAST))

    def session(self, tool, root='/a'):
        self.data['sessions'].append(dict(projectId='a', uid=tool+':42', tool=tool, cwd=root,
                                           updatedAt=LAST, refs=['src/x']))

    def edge(self, label, a, b):
        self.data['memoryEdges'].append(dict(id='link', source=a, target=b, type='relates_to',
            label=label, origin='declared', evidence=['contract'], createdAt=PAST))

    def test_forgotten_and_privacy(self):
        self.task('2026-12-20')
        self.assertEqual(self.rules(), ['forgotten'])
        p = self.data['projects'][0]
        for k, value in [('private', True), ('signalsDisabled', True), ('status', 'paused')]:
            old, p[k] = p.get(k), value
            self.assertEqual(self.rules(), [])
            p[k] = old
        self.data['signalsPaused'] = True
        self.assertEqual(self.rules(), [])

    def test_possible_done_never_close(self):
        self.task('2027-01-01')
        self.fact('test', test='auth', environment='mac', revision='r1', outcome='pass',
                  mocked=False, task='t', criterion='c')
        self.assertEqual(self.rules(), ['possible_done'])
        self.assertEqual(self.data['tasks'][0]['status'], 'open')
        self.data['tasks'][0]['criteria'] = 'changed'
        self.assertEqual(self.rules(), [])

    def test_regression(self):
        self.fact('test', test='auth', revision='r1', environment='mac', outcome='pass', mocked=False, at=PAST)
        for env, mocked in [('other', False), ('mac', True)]:
            self.fact('test', test='auth', revision='r2', environment=env, outcome='fail', mocked=mocked)
            self.assertEqual(self.rules(), [])
        self.fact('test', test='auth', revision='r2', environment='mac', outcome='fail', mocked=False)
        self.assertEqual(self.rules(), ['regression'])

    def test_overlap_by_worktree(self):
        self.session('Codex')
        self.session('Hermes', '/other')
        self.assertEqual(self.rules(), [])
        self.session('Claude')
        self.assertEqual(self.rules(), ['overlap'])
        self.data['sessions'][2]['updatedAt'] = PAST
        self.assertEqual(self.rules(), [])

    def test_reuse_limited_to_allowed(self):
        self.fact('problem', constraint='offline')
        self.fact('solution', owner='b', constraint='offline', revision='r2', stage='approved')
        self.assertEqual(self.rules(), ['reuse'])
        self.data['projects'][1]['private'] = True
        self.assertEqual(self.rules(), [])

    def test_skill_distinct_approved_sequences(self):
        for tool in ('Codex','Hermes','Claude'):
            self.session(tool, '/' + tool)
            self.fact('sequence', session=tool + ':42', steps=['build', 'check'], revision='1', stage='approved')
        self.assertEqual(self.rules(), ['skill'])
        self.data['sessions'][0]['archived'] = True
        self.assertEqual(self.rules(), [])

    def test_architecture(self):
        d = self.fact('decision', at=PAST, forbiddenDependency='lib')
        self.fact('dependency', component='lib', version='1')
        self.assertEqual(self.rules(), ['architecture'])
        d['supersededBy'] = 'next'
        self.assertEqual(self.rules(), [])

    def test_idle_without_shutdown(self):
        p = dict(pid=3245, projectId='a', ports=[8111], cpuPercent=0.1, rssMiB=90, cwd='/a',
                 state='idle', attribution='exact', observedAt=LAST)
        self.data['environment']['processes'].append(p)
        self.assertEqual(self.rules(), ['idle'])
        for cpu, rss in [(0, 0), (0.1, 6), (1, 90)]:
            p.update(cpuPercent=cpu, rssMiB=rss)
            self.assertEqual(self.rules(), [])
        p.update(cpuPercent=0.1, rssMiB=90)
        p['attribution'] = 'inferred'
        self.assertEqual(self.rules(), [])

    def test_dependency(self):
        self.fact('contract', name='contract', breaking=True, revision='rev')
        self.edge('uses','b','a')
        self.assertEqual(self.rules(), ['dependency'])
        self.data['memoryEdges'][0]['origin'] = 'derived'
        self.assertEqual(self.rules(), [])

    def test_priority_and_cap(self):
        self.task('2026-12-31')
        self.edge('blocks','a','b')
        self.assertEqual(self.rules(), ['priority'])
        self.session('Codex')
        self.session('Hermes')
        self.fact('problem', constraint='offline')
        self.fact('solution', owner='b', constraint='offline', revision='r2', stage='approved')
        self.fact('decision', at=PAST, forbiddenDependency='lib')
        self.fact('dependency', component='lib', version='1')
        self.assertEqual(self.rules(), ['priority', 'overlap', 'architecture'])
        self.assertEqual(signals(self.data, 'a'), signals(self.data, 'a'))

    def test_journal_events_different_sources(self):
        path = Path(__file__).resolve().parents[4] / 'planejamento-inteligencia/avaliacao/entrada.json'
        if not path.is_file():
            self.skipTest('Caderno independente ausente')
        journal = json.loads(path.read_text())
        self.data['generatedAt'] = journal['clock']
        self.data['projects'] = [dict(id=pid, name=pid, private=False, status='active')
                                 for pid in ('d','e')]
        self.data['memoryFacts'] = [
            dict(id=e['id'], projectId=e['project_id'], kind='event', detail=json.dumps(e),
                 validFrom=e['valid_from'], recordedAt=e['recorded_at'])
            for e in journal['events'] if e['kind'] in ('activity', 'test')]
        overlap = signals(self.data, 'e')['signals'][0]
        self.assertEqual([s['id'] for s in overlap['sources']], ['ev36', 'ev79'])
        regression = signals(self.data, 'd')['signals'][0]
        self.assertEqual([s['id'] for s in regression['sources']], ['ev60', 'ev41'])


if __name__ == '__main__':
    unittest.main()
