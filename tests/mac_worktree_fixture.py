"""Hold a disposable Git project only while exercising the signed UI. EOF cleans up."""
from pathlib import Path
import subprocess, tempfile,sys,os,select
base=Path.home()/'Apps'/'EnsaioBordoGit'
base.mkdir(mode=0o700,exist_ok=False)
def git(*args):
    return subprocess.check_output(['/usr/bin/git','-c','core.hooksPath=/dev/null','-c','commit.gpgSign=false',
      '-c','user.name=Bordo QA','-c','user.email=qa@example.invalid','-C',str(base),*args],text=True).strip()
import shutil
try:
    git('init','-q')
    source=base/'amostra.py'
    source.write_text('total = 1\n')
    git('add',source.name)
    git('commit','-qm','Amostra')
    source.write_text('total = (1\n')
    original=source.read_bytes()
    initial=git('status','--porcelain')
    trees=git('worktree','list','--porcelain')
    print(git('rev-parse','HEAD'), initial,flush=True)
    select.select([sys.stdin],[],[],1200)
    assert source.read_bytes()==original
    assert git('status','--porcelain')==initial and trees==git('worktree','list','--porcelain')
    assert sorted(p.name for p in base.iterdir())==['.git','amostra.py']
    print('OK · original não salvo e worktrees intactos',flush=True)
    shutil.rmtree(base)
except BaseException:
    print('Conferir antes de remover o ensaio em',base,flush=True)
    raise
