"""Run this file directly with --server for one supervised disposable loopback server."""
from pathlib import Path
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
import ambiente as env
from resource_survey import survey

WITH_SERVER = __name__ == "__main__" and "--server" in sys.argv
if WITH_SERVER:
    sys.argv.remove("--server")


class Guard(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.root = self.home / 'Apps' / 'scratch'
        self.root.mkdir(parents=True)
        self.data = self.home / "data"
        self.data.mkdir()
        self.db = dict(projects=[dict(name="Scratch",root=str(self.root))],sessions=[],trees=[],ports=[])
        for mock in (patch.object(env,"H",self.home),patch.object(env,"D",self.data),
                     patch("paridade.legacy",return_value={})):
            mock.start()
            self.addCleanup(mock.stop)

    def inspect(self):
        projects={'test':dict(id='test',name='Scratch',root=str(self.root))}
        data=dict(projects=list(projects.values()),environment=dict(
            processes=[dict(projectId='test',pid=int(x['pid']),ports=[int(x['port'])],attribution='exact') for x in self.db['ports']],
            worktrees=[dict(x,projectId='test') for x in self.db['trees']]))
        result=survey(data,projects,{})
        self.assertNotIn('nonce',json.dumps(result))
        self.assertNotIn('command',json.dumps(result))
        self.assertIn('error',survey(data,projects,dict(projectId='hidden')))
        self.assertIn('error',survey(data,projects,dict(path='/')))
        return result['items'][0]

    def publish(self):
        self.db["at"]=time.time()
        (self.data/'acervo.json').write_text(json.dumps(self.db))

    def test_secondary_tree_with_late_edits_then_verified_removal(self):
        def git(*args):
            return subprocess.check_output(["/usr/bin/git","-c","core.hooksPath=/dev/null",
                "-c","commit.gpgsign=false","-c","user.name=Bordo","-c","user.email=fixture@invalid.test",*args],
                cwd=self.root,env={"HOME":str(self.home),"PATH":"/usr/bin:/bin"},text=True,stderr=subprocess.PIPE).strip()
        git("init","-b","main")
        (self.root/"fixture").write_text("original")
        git("add","fixture")
        git("commit","-m","fixture")
        revision = git("rev-parse","HEAD")
        target = self.home / "scratch-copy"
        git("worktree","add","-b","fixture",str(target))
        self.db["trees"].append(dict(root=str(self.root),path=str(target),head=revision[:9],
                                      main=False,exists=True,locked=False,prunable=False))
        self.publish()
        # The sandbox contains only this test repository. Backdate only its two
        # timestamps, never the user's worktree or registry.
        def idle():
            for item in (target,self.root/".git/worktrees/scratch-copy/HEAD"):
                os.utime(item,(time.time()-90000,)*2)
        check = dict(op="tree",phase="check",path=str(target))
        idle()
        row=self.inspect()
        self.assertEqual((row['classification'],row['uniqueCommits'],row['changed'],row['untracked']),('candidato',0,0,0))
        plan = env.run(check)
        (target / "new").write_text("unsaved fixture")
        row=self.inspect()
        self.assertEqual((row['classification'],row['untracked']),('protegido',1))
        self.assertTrue(target.exists())
        with self.assertRaisesRegex(env.Block,"protegida"):
            env.run(dict(check,phase="apply",nonce=plan["nonce"]))
        self.assertEqual((target / "new").read_text(),"unsaved fixture")
        self.assertEqual((target/"fixture").read_text(),"original")
        (target / "new").unlink()
        idle()
        with self.assertRaises(env.Block):
            env.run(dict(check,phase="apply",nonce=plan["nonce"]))
        plan = env.run(check)
        result = env.run(dict(check,phase="apply",nonce=plan["nonce"]))
        self.assertTrue(result["done"])
        self.assertFalse(target.exists())
        self.assertEqual(git("rev-parse","refs/heads/fixture"),revision)
        self.assertEqual((self.root / "fixture").read_text(),"original")
        self.assertEqual(len(env.worktrees(str(self.root))),1)

    def test_protected_lease_and_pid_reuse_block_even_before_confirmation(self):
        state = self.home/"registry.json"
        proc = dict(keep=True,owner="synthetic",project=str(self.root),port=58439,start="old")
        with patch.object(env,'GUARD_STATE',state),patch.object(os,'getpgid',return_value=111):
            for changes in [{},{"keep":False}]:
                state.write_text(json.dumps({"servers":{"111":dict(proc,**changes)}}))
                with self.assertRaises(env.Block):
                    env.supervisor("111","58439",str(self.root),"502 444 Tue Dec 22 01:02:03 2026 Python")

    def test_private_and_expired_targets_cannot_be_applied(self):
        (self.data/"bordo_next_state.json").write_text(json.dumps({"privateProjects":{"Scratch":True}}))
        with self.assertRaisesRegex(env.Block,"privado"):
            env.root_ok(self.db,str(self.root))
        self.publish()
        with patch.object(env,"server",return_value=dict(description="preview",pid="111")) as inspect, \
             patch.object(os,"kill") as send:
            proposal=env.run(dict(op="port",phase="check"))
            with patch.object(time,"time",return_value=time.time()+61),self.assertRaisesRegex(env.Block,"expirou"):
                env.run(dict(op="port",phase="apply",nonce=proposal["nonce"]))
            self.assertEqual(inspect.call_count,1)
            send.assert_not_called()

    @unittest.skipUnless(WITH_SERVER,"explicit --server and a free resource-guard slot required")
    def test_temporary_server(self):
        port = "58439"
        owner = os.environ["CODEX_THREAD_ID"]
        guard = env.GUARD_STATE.with_name("guard.py")
        server = subprocess.Popen([str(guard),"temp",port,"/usr/bin/python3","-m","http.server",port,
                                   "--bind","127.0.0.1"],cwd=self.root,stdin=subprocess.DEVNULL)
        try:
            for _ in range(70):
                if server.poll() is not None:
                    self.fail("O supervisor não iniciou o temporário. Confira o diagnóstico acima.")
                entries=json.loads(env.GUARD_STATE.read_text()).get('servers',{})
                own=[k for k,v in entries.items() if v.get('owner')==owner and v['port']==int(port)
                     and v.get('project')==str(self.root) and v.get("keep") is False]
                if len(own)==1 and not env.port_free(port):
                    break
                time.sleep(.1)
            else:
                self.fail("Servidor temporário não confirmado.")
            pid=own[0]
            self.assertEqual(int(env.call('/bin/ps','-p',pid,'-o','ppid=')),server.pid)
            print(f"Fixture local sob supervisor · PID {pid} · porta {port}")
            self.db['ports'].append(dict(pid=pid,port=port,cwd=str(self.root),root=str(self.root),host="127.0.0.1"))
            self.publish()
            check = dict(op="port",phase="check",pid=pid,port=port)
            # Mark only the disposable registry copy as keep. The real guard
            # file stays under guard.py ownership and is never rewritten here.
            copy = self.home/"protected.json"
            copy.write_text(json.dumps({"servers":{pid:{**entries[pid],"keep":True}}}))
            with patch.object(env,"GUARD_STATE",copy):
                row=self.inspect()
                self.assertEqual((row['classification'],row['owner']),('protegido','supervisor · manter'))
            with patch.object(env,"GUARD_STATE",copy),self.assertRaisesRegex(env.Block,"protegido"):
                env.run(check)
            self.assertIsNone(server.poll())
            row=self.inspect()
            self.assertEqual((row['classification'],row['connections']),('candidato',0))
            self.assertIsNone(server.poll())
            plan = env.run(check)
            with socket.create_connection(("127.0.0.1",int(port)),timeout=2):
                with self.assertRaises(env.Block):
                    env.run(dict(check,phase="apply",nonce=plan["nonce"]))
                self.assertIsNone(server.poll())
            time.sleep(.3)
            plan = env.run(check)
            self.assertTrue(env.run(dict(check,phase="apply",nonce=plan["nonce"]))["done"])
            server.wait(timeout=5)
            self.assertTrue(env.port_free(port))
            self.assertNotIn(pid,json.loads(env.GUARD_STATE.read_text()).get('servers',{}))
        finally:
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=8)


if __name__ == "__main__":
    unittest.main()
