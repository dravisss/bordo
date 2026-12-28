"""No real index, credentials, scheduler or provider. Each run uses a disposable SQLite DB."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'packages/runtime'))
import automatico as auto


class Cycles(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Path(tmp.name)
        self.settings = {}
        self.calls = []
        self.now = 1798200000
        for stub in [patch.object(auto, 'STORE', self.store), patch('paridade.legacy', return_value={}),
                     patch('bordo_adapter.read_json', return_value=self.settings),
                     patch.object(auto.time, 'time', side_effect=lambda: self.now)]:
            stub.start()
            self.addCleanup(stub.stop)
        self.index('Teste do projeto')

    def index(self, title):
        (self.store / 'acervo.json').write_text(json.dumps(dict(
            projects=[dict(name='Clube', root='/sandbox'), dict(name='Privado', root='/private')],
            sessions=[dict(root='/sandbox', tool='Codex', id='s', title=title, t=self.now),
                      dict(root='/private', tool='Claude', id='priv', title='Sentinela', t=self.now)])))

    def handle(self, action='run', roots=None, paused=False, fail=False):
        def fake(rows):
            self.calls.append(rows)
            if fail:
                raise RuntimeError('Cliente offline')
            return dict(usage=dict(input_tokens=15,output_tokens=8,estimated_cost_usd=0.002),
                        recs=[dict(fonte=1,acao='Checar bloqueio'),dict(fonte=3,acao='Sem fonte')])

        return auto.handle(dict(project='Clube', roots=roots or ['/sandbox'], action=action,
            saved=json.dumps(dict(mode='real',automatico=dict(paused=paused,allowed={'Clube':['/sandbox']})))),fake)

    def test_preview_scoped_review_and_reassignment(self):
        preview = self.handle('check')
        self.assertTrue(preview['routineId'].startswith('hermes-'))
        self.assertEqual(preview['used'],0)
        self.assertEqual([r['uid'] for r in preview['rows']], ['Codexs'])
        self.assertTrue(self.handle('check',['/private'])['blocked'])
        self.settings['sessionAssignments']={'codex:s':'other'}
        self.assertFalse(self.handle('check')['rows'])
        self.assertFalse(self.calls)

    def test_repeated_cycles_one_new_notice(self):
        first = self.handle()
        self.now += auto.INTERVAL
        self.assertNotIn('notice',self.handle())
        self.index('Novo bloqueio')
        changed = self.handle()
        self.assertEqual(changed['notice'],dict(source='Codexs',action='Checar bloqueio'))
        self.assertEqual(len(changed['result']['recs']),1)
        self.assertNotIn('notice',self.handle())
        self.assertEqual(first['routineId'],changed['routineId'])
        self.assertEqual(len(self.calls),2)

    def test_sleep_pause_failure_and_cost(self):
        self.handle()
        self.index('Alteração na tarefa')
        self.now += 4*auto.INTERVAL
        self.assertTrue(self.handle(paused=True)['error'])
        self.assertGreater(self.handle('check')['lateSeconds'],0)
        self.assertEqual(len(self.calls),1)
        self.handle(fail=True)
        self.assertEqual(self.handle()['failure'],'Cliente offline')
        history=self.handle('check')['history']
        self.assertEqual(history[0]['status'],'falhou')
        self.assertEqual(history[1]['cost'],0.002)
        self.assertEqual(history[1]['tokensIn'],15)
        self.assertEqual(len(self.calls),2)


    def test_only_titles_and_explicit_references(self):
        raw=dict(sinal="Sinal",passo="Próximo",medida="Teste",recs=[])
        with patch.object(auto,"_call_hermes",return_value=(json.dumps(raw),{})) as invoke:
            report=auto.analyze([dict(tool="ClienteSentinela",uid="uid-interno",title="Revisar roteiro")])
            prompt=invoke.call_args.args[0]
            self.assertNotIn("ClienteSentinela",prompt)
            self.assertNotIn("uid-interno",prompt)
            self.assertIn("Revisar roteiro",prompt)
            self.assertEqual(report["recs"],[])

    def test_complete_action(self):
        full="Conferir os registros de aprovação. "*9+"Guardar a decisão final."
        raw=dict(sinal="Sinal",passo="Próximo",medida="Teste",recs=[dict(fonte=1,acao=full,verbo="Conferir")])
        with patch.object(auto,"_call_hermes",return_value=(json.dumps(raw),{})):
            report=auto.analyze([dict(title="Revisar roteiro")])
            self.assertEqual(report["recs"][0]["acao"],full)

    def test_daily_changed_risks_and_catchup(self):
        from datetime import datetime
        self.now=int(datetime(2026,12,14,16,58).timestamp())
        start=self.now
        def run(clock="17:00", paused=False):
            def analyze(rows):
                self.calls.append(rows)
                return dict(recs=[dict(fonte=i+1,acao=row["title"],tipo="risco" if "Bloqueio" in row["title"] else "continuidade") for i,row in enumerate(rows)])
            return auto.handle(dict(project="Clube",roots=["/sandbox"],action="run",saved=json.dumps(dict(mode="real",automatico=dict(paused=paused,dailyAt=clock,since=start,allowed={"Clube":["/sandbox"]})))),analyze)
        self.index("Bloqueio de revisão")
        self.assertTrue(run("25:15")["blocked"])
        self.assertEqual(run()["nextAt"],start+120)
        self.assertFalse(self.calls)
        self.now+=120
        self.assertEqual(run()["notice"]["action"],"Bloqueio de revisão")
        self.assertNotIn("notice",run())
        self.now+=86400
        self.assertNotIn("notice",run())
        file=self.store/"acervo.json"
        data=json.loads(file.read_text())
        data["sessions"].append(dict(root="/sandbox",tool="Claude",id="novo",title="Organizar arquivos",t=self.now))
        file.write_text(json.dumps(data))
        self.assertNotIn("notice",run())
        self.assertEqual(len(self.calls),1)
        self.now+=86400
        self.assertNotIn("notice",run())
        self.assertEqual(len(self.calls),2)
        self.now+=3*86400+600
        self.index("Bloqueio na entrega")
        self.assertTrue(run(paused=True)["error"])
        self.assertEqual(len(self.calls),2)
        resumed=run()
        self.assertEqual(resumed["lateSeconds"],600)
        self.assertEqual(resumed["notice"]["action"],"Bloqueio na entrega")
        self.assertNotIn("notice",run())
        self.assertEqual(len(self.calls),3)


if __name__=='__main__':
    unittest.main()
