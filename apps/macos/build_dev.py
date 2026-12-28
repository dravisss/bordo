"""Build a separate, signed developer host without replacing the installed app."""
import plistlib
from pathlib import Path
from tempfile import TemporaryDirectory
from sign_install import MACOS, TARGET, identity, install_icon, run, signature, swap
import os, subprocess

folder = Path.home() / 'Library/Application Support/BordoDev'
folder.mkdir(mode=0o700, parents=True, exist_ok=True)
target = folder / 'Bordo Dev.app'
if target.is_symlink() or (target.exists() and signature(target).get('Identifier') != 'work.org-agents.bordo.next.dev'):
    raise SystemExit('Destino de desenvolvimento inesperado.')
key = identity(run('/usr/bin/security', 'find-identity', '-v', '-p', 'codesigning'),
               os.environ.get('BORDO_SIGN_IDENTITY'))
with TemporaryDirectory(dir=folder) as temp:
    app = Path(temp) / target.name
    contents = app / 'Contents'
    binary = contents / 'MacOS/BordoDev'
    binary.parent.mkdir(parents=True)
    runtime = contents / 'Resources/runtime'
    runtime.mkdir(parents=True)
    src = MACOS.parent.parent / 'packages/runtime'
    for path in [*src.glob('*.py'), src/'live.mjs', src/'requests.mjs']:
        (runtime/path.name).write_bytes(path.read_bytes())
    info = plistlib.loads((MACOS/'Info.plist').read_bytes())
    info.update(CFBundleName='Bordo Dev', CFBundleExecutable='BordoDev',
                CFBundleIdentifier='work.org-agents.bordo.next.dev')
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    install_icon(app)
    subprocess.run(['swiftc','-swift-version','5','-D','BORDO_DEV','-module-cache-path',
                    '/tmp/bordo-swift-cache', *[MACOS/'Sources'/f for f in
                    ['Destinos.swift','Development.swift','main.swift']], '-o',binary,
                    '-framework','AppKit','-framework','WebKit','-framework','Carbon','-framework','Quartz'],check=True)
    run('/usr/bin/codesign','--force','--sign',key,app)
    signed = signature(app)
    if not signed.get('Authority','').startswith('Apple Development: ') or signed.get('TeamIdentifier') != signature(TARGET).get('TeamIdentifier'):
        raise SystemExit('A equipe de assinatura do app instalado é diferente.')
    if target.exists():
        swap(app,target)
    else:
        app.rename(target)
print(target)
