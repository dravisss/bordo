import os
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from bordo_adapter import slug_id
from isolated_change import Refusal, rehearse


class IsolatedChange(unittest.TestCase):
    def setUp(self):
        area = tempfile.TemporaryDirectory()
        self.addCleanup(area.cleanup)
        self.root = Path(area.name).resolve()
        self.original = self.root / 'sample.json'
        self.original.write_text('{"items":[{"quantity":2}],"dirty":"prior edits"}\n')
        self.data = {"projects":[{"id":"p","root":str(self.root)}], "tasks":[{"id":"t","projectId":"p"}]}
        self.request = dict(projectId="p", taskId="t", path="sample.json",
                            check=dict(kind="jsonEquals", pointer="/items/0/quantity", expected="3"))

    def change(self):
        result = rehearse("reproduce", self.request, self.data)
        self.assertFalse(result["beforePassed"])
        return dict(self.request, baseHash=result["baseHash"], before=":2", after=":3")

    def test_git_worktree_and_cleanup(self):
        def git(*args):
            return subprocess.check_output(['/usr/bin/git','-C',str(self.root),'-c','core.hooksPath=/dev/null','-c',
                'user.email=test@example.invalid','-c','user.name=Ensaio','-c','commit.gpgSign=false',*args],text=True).strip()
        git('init','-q')
        git('add','sample.json')
        git('commit','-qm','base')
        self.original.write_text(self.original.read_text().replace('prior edits','unsaved'))
        (self.root/'nota.md').write_text('não versionado')
        original=self.original.read_bytes()
        hook=self.root/'.git/hooks/post-checkout'
        hook.write_text('#!/bin/sh\ntouch "' + str(self.root/'hook-ran') + '"\n')
        hook.chmod(0o700)
        trees=git('worktree','list','--porcelain')
        status=git('status','--porcelain')
        self.request['worktree']=True
        op=self.change()
        for replacement,expected in [(':4',False),(':3',True)]:
            result=rehearse('verifyChange',dict(op,after=replacement),self.data)
            self.assertEqual(result['commit'],git('rev-parse','HEAD'))
            self.assertEqual(result['afterPassed'],expected)
            self.assertTrue(result['cleaned'])
            self.assertEqual(result['files'],['sample.json'])
            self.assertEqual(trees,git('worktree','list','--porcelain'))
            self.assertFalse((self.root/'hook-ran').exists())
            self.assertEqual(status,git('status','--porcelain'))
            self.assertEqual(self.original.read_bytes(),original)
        with self.assertRaises(Refusal):
            rehearse('verifyChange',dict(op,worktree=False),self.data)
        git('commit','--allow-empty','-qm','mudou')
        with self.assertRaises(Refusal):
            rehearse('verifyChange',op,self.data)
        self.assertEqual(self.original.read_bytes(),original)
        with tempfile.TemporaryDirectory() as tmp:
            area=str(Path(tmp).resolve()/'outra')
            git('worktree','add','-q','--detach',area)
            try:
                with self.assertRaisesRegex(Refusal,'outra worktree'):
                    self.change()
                self.assertTrue((Path(area)/'sample.json').is_file())
            finally:git('worktree','remove',area)

    def test_before_after_and_failure_preserve_dirty_bytes(self):
        original = self.original.read_bytes()
        op = self.change()
        result = rehearse("verifyChange", op, self.data)
        self.assertTrue(result["afterPassed"])
        self.assertEqual(result["line"],1)
        self.assertFalse(rehearse("verifyChange", dict(op,after=":4"), self.data)["afterPassed"])
        self.assertFalse(rehearse("verifyChange", dict(op,after=":"), self.data)["afterPassed"])
        self.assertEqual(self.original.read_bytes(), original)
        self.assertEqual(list(self.root.iterdir()), [self.original])
        self.assertNotIn("prior edits",str(result))
        self.assertNotIn("status",self.data["tasks"][0])

    def test_stale_source_ambiguous_replacement_and_weakened_test(self):
        op = self.change()
        for patch in [dict(before='"'),dict(shell="rm"),dict(check=dict(kind="contains",expected=":3"))]:
            with self.assertRaises(Refusal):
                rehearse("verifyChange", dict(op,**patch), self.data)
        self.original.write_text('{"items":[{"quantity":12}]}')
        with self.assertRaises(Refusal):
            rehearse("verifyChange",op,self.data)

    def test_no_symlinks_hardlinks_traversal_private_project_or_secrets(self):
        private = self.root / "hidden"
        private.mkdir()
        (private / "sample.json").write_text('{}')
        self.data["projects"].append(dict(root=str(private),id="private",private=True))
        (self.root / "alias").symlink_to(private)
        os.link(private / "sample.json", self.root / "other.json")
        (self.root / "creds.json").write_text('{"password":"sentinel"}')
        for path in ["alias/sample.json","hidden/sample.json","other.json","creds.json","../sample.json",
                     "/etc/passwd",".env.json","node_modules/x.js"]:
            with self.assertRaises((Refusal,OSError)):
                rehearse("reproduce",dict(self.request,path=path),self.data)
        for patch in [dict(projectId="private"),dict(taskId="another")]:
            with self.assertRaises(Refusal):
                rehearse("reproduce",dict(self.request,**patch),self.data)

    def test_python_syntax_is_checked_without_executing_project_code(self):
        fail = 'raise RuntimeError("must never execute")\nx = ('
        target = self.root / "sample.py"
        target.write_text(fail)
        self.request.update(path="sample.py",check=dict(kind="pythonSyntax"))
        op = dict(self.change(),before='x = (',after='x = 1')
        self.assertTrue(rehearse("verifyChange",op,self.data)["afterPassed"])
        self.assertEqual(target.read_text(),fail)

    def test_passing_original_never_authorizes_a_change(self):
        self.request["check"]["expected"]="2"
        proof = rehearse("reproduce",self.request,self.data)
        self.assertTrue(proof["beforePassed"])
        with self.assertRaises(Refusal):
            rehearse("verifyChange",dict(self.request,baseHash=proof["baseHash"],before=":2",after=":3"),self.data)

    def test_requests_endpoint_with_disposable_home_and_index(self):
        data = self.root / "Library/Application Support/BordoEstudo3"
        data.mkdir(parents=True)
        project = self.root / "workspace"
        project.mkdir()
        target = project / "sample.json"
        original = self.original.read_bytes()
        target.write_bytes(original)
        (data / "acervo.json").write_text(json.dumps({"projects":[dict(name="Fixture",root=str(project))]}))
        req = dict(projectId=slug_id(str(project)),path=target.name,check=self.request["check"])

        def dispatch(action, params):
            script = """import {dispatch} from './requests.mjs'
            import {readFileSync} from 'node:fs'
            console.log(JSON.stringify(await dispatch({},JSON.parse(readFileSync(0,'utf8')))))"""
            raw = subprocess.check_output(["node","--input-type=module","-e",script],
                cwd=Path(__file__).resolve().parent.parent,env={**os.environ, "HOME":str(self.root)},
                input=json.dumps(dict(action=action,input=params)), text=True, timeout=15)
            return json.loads(raw)

        first = dispatch("reproduce",req)
        self.assertFalse(first.get("error"),first)
        self.assertFalse(first["beforePassed"])
        result = dispatch("verifyChange",dict(req,baseHash=first["baseHash"],before=":2",after=":3"))
        self.assertTrue(result["afterPassed"])
        self.assertEqual(target.read_bytes(),original)
        (data / "bordo_next_state.json").write_text(json.dumps({"privateProjects":{"Fixture":True}}))
        self.assertIn("error",dispatch("reproduce",req))
