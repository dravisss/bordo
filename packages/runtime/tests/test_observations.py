import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
import observations as obs


class Observations(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.history = Path(temp.name)
        self.projects = {p:dict(id=p,name=p,root="/apps/"+p) for p in ("A","B")}
        self.data = {"projects":[*self.projects.values(),dict(id="secret",root="/apps/A/private",private=True)],
                     "environment":{"worktrees":[dict(path="/test/B",projectId="B",exists=True)]}}
        self.procs = {101:(1,200,3.0,"yesterday","node"),102:(1,15,175.0,"today","swift"),
                      103:(1,9000,0,"today","other"),104:(1,10,0,"today","other")}
        self.files = [(101,"/apps/A/sub"),(102,"/test/B"),(103,"/apps/A/private"),(104,"/apps/AB")]
        for mock in [patch.object(obs,"_ps",return_value=self.procs),
                     patch.object(obs,"_lsof",side_effect=lambda *args:self.files if "-d" in args else
                                  [(101,"*:8000"),(101,"127.0.0.1:8000"),(102,"*:8000")]),
                     patch.object(obs,"_output",return_value="2")]:
            mock.start()
            self.addCleanup(mock.stop)

    def measure(self,**args):
        return obs.measure(self.data,self.projects,True,args,self.history)

    def test_separates_rss_cpu_and_unattributed_without_counting_shared_port_twice(self):
        r = self.measure()
        self.assertEqual(r["pressure"],"alerta")
        self.assertEqual(r["totals"],dict(count=2,rssMiB=215,cpuPercent=178))
        self.assertEqual(r["unassigned"]["rssMiB"],10)
        self.assertEqual(r["processes"][0]["ports"],[8000])
        self.assertTrue(all(p["sharedPort"] for p in r["processes"]))
        self.assertNotIn("secret",json.dumps(r))
        self.assertNotIn("/apps",json.dumps(r))
        self.assertNotIn("pid",next(self.history.iterdir()).read_text())

    def test_scope_cache_and_last_valid_reading_on_timeout(self):
        r = self.measure(projectId="A")
        self.assertNotIn("unassigned",r)
        self.assertEqual(r["totals"]["count"],1)
        self.assertEqual(self.measure(projectId="B",compare=True)["comparison"]["status"],"inconclusivo")
        self.assertIn("error",self.measure(projectId="secret"))
        with patch.object(obs,"_ps",side_effect=subprocess.TimeoutExpired("ps",5)):
            stale = self.measure(projectId="A")
            self.assertEqual(stale["lastValid"]["sampledAt"],r["sampledAt"])
            self.assertNotIn("totals",stale)
            self.assertIsNone(self.measure()["lastValid"])

    def test_missing_ports_and_reused_pid_do_not_turn_into_false_zero(self):
        with patch.object(obs,"_lsof",side_effect=[self.files,OSError()]):
            current = self.measure()
            self.assertIsNone(current["processes"][0]["ports"])
        with patch.object(obs,"_ps",side_effect=[self.procs,{**self.procs,101:(1,200,3.0,"new","node")}]):
            self.assertIsNone(self.measure(projectId="A")["totals"]["rssMiB"])

    def test_mixed_signals_and_short_intervals_are_inconclusive(self):
        first = dict(sampledAt="2026-12-20T12:00:00+00:00",totals=dict(count=2,rssMiB=10,cpuPercent=100))
        second = dict(sampledAt="2026-12-20T12:00:10+00:00",totals=dict(count=2,rssMiB=9,cpuPercent=105))
        self.assertEqual(obs.compare(first,second)["status"],"inconclusivo")
        second["totals"]["cpuPercent"] = 80
        result = obs.compare(first,second)
        self.assertEqual(result["deltaCpuPoints"],-20)
        self.assertEqual(result["intervalSeconds"],10)
        self.assertIn("redução",result["status"])
        second["sampledAt"]=first["sampledAt"]
        self.assertEqual(obs.compare(first,second)["status"],"inconclusivo")
