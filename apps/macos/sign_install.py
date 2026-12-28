"""Instalação local do Bordo. A chave privada permanece no Chaves do macOS."""
import ctypes
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile

BUNDLE = 'work.org-agents.bordo.next'
TARGET = Path('/Applications/Bordo.app')
MACOS = Path(__file__).resolve().parent


def run(*args):
    return subprocess.check_output(args, text=True, stderr=subprocess.STDOUT).strip()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def identity(listing, choice):
    ids = dict(re.findall(r'^\s*\d+\) ([a-fA-F0-9]{40}) "(Apple Development: [^"]+)"', listing, re.M))
    if choice:
        ids = {key: name for key, name in ids.items() if choice in (key, name)}
    require(len(ids) == 1, 'Selecione uma única identidade Apple Development válida no Xcode. '
            'Se houver várias, defina BORDO_SIGN_IDENTITY com a impressão digital. Nenhuma alteração foi feita.')
    return next(iter(ids))


def info(app):
    with (app / 'Contents/Info.plist').open('rb') as f:
        data = plistlib.load(f)
    require(data['CFBundleIdentifier'] == BUNDLE and data['CFBundleExecutable'] == 'Bordo',
            'Identidade inesperada no destino.')
    return int(data['CFBundleVersion'])


def install_icon(app):
    contents = app / 'Contents'
    name = plistlib.loads((MACOS / 'Info.plist').read_bytes())['CFBundleIconFile']
    require(name == 'Bordo.icns', 'Ícone inesperado.')
    icon = contents / 'Resources' / name
    icon.write_bytes((MACOS / name).read_bytes())
    require(re.search(r'pixelWidth: [1-9]', run('/usr/bin/sips', '-g', 'pixelWidth', icon)),
            'Ícone do Bordo ilegível.')
    run('/usr/bin/plutil', '-replace', 'CFBundleIconFile', '-string', name, contents / 'Info.plist')


def signature(app):
    run('/usr/bin/codesign', '--verify', '--deep', '--strict', app)
    detail = run('/usr/bin/codesign', '-dvvv', '-r-', app)
    fields = {}
    for line in detail.splitlines():
        name, sep, value = line.partition('=')
        if sep:
            fields.setdefault(name, value)  # A primeira autoridade é o certificado da assinatura.
    return fields


def compare(previous, current):
    require(current.get('Authority','').startswith('Apple Development: '), 'Cadeia de assinatura inválida.')
    require(re.fullmatch('[A-Z0-9]{10}', current.get('TeamIdentifier','')), 'Equipe inválida.')
    require(current.get('Identifier') == BUNDLE, 'Identificador de assinatura inesperado.')
    if previous:
        require(previous['CDHash'] != current['CDHash'], 'A atualização precisa ser uma compilação distinta.')
        if previous.get('Signature') == 'adhoc':
            require(previous['CDHash'] == '6f4dd2804b79884dcd24d22c97585f646fc29f00',
                    'Assinatura provisória desconhecida. Confira a instalação.')
        else:
            require(previous.get('TeamIdentifier') == current['TeamIdentifier'], 'A equipe mudou.')


def requirement(app):
    output = run('/usr/bin/codesign', '-d', '-r-', app)
    dr = next((line.split(' => ',1)[1] for line in output.splitlines() if line.startswith('designated => ')), None)
    require(dr, 'O pacote não tem identidade persistente.')
    return dr


def swap(a,b):
    # RENAME_SWAP mantém um pacote íntegro no destino inclusive durante a troca.
    rename = ctypes.CDLL(None, use_errno=True).renamex_np
    rename.argtypes = [ctypes.c_char_p,ctypes.c_char_p,ctypes.c_uint]
    if rename(os.fsencode(a),os.fsencode(b),2):
        err = ctypes.get_errno()
        raise OSError(err, os.strerror(err))


def main(mode):
    require(mode in ('build','resign','check'), 'Use build, resign ou check.')
    require('BORDO_APP' not in os.environ, 'Destino personalizado desativado. O instalador usa /Applications/Bordo.app.')
    key = identity(run('/usr/bin/security','find-identity','-v','-p','codesigning'),
                   os.environ.get('BORDO_SIGN_IDENTITY'))
    if mode == 'check':
        print('Identidade Apple Development disponível.')
        return
    require(not TARGET.is_symlink(), 'O destino em Aplicativos deve ser um pacote real.')
    old = signature(TARGET) if TARGET.exists() else None
    version = info(TARGET) + 1 if old else info_source()
    with tempfile.TemporaryDirectory(dir=TARGET.parent, prefix='.bordo-install-') as folder:
        app = Path(folder)/'Bordo.app'
        if mode == 'resign':
            require(old, 'Nenhuma versão instalada para atualizar.')
            run('/usr/bin/ditto',TARGET,app)
        else:
            run('/bin/zsh',MACOS/'assemble.sh',app)
        run('/usr/bin/plutil','-replace','CFBundleVersion','-string',str(version),app/'Contents/Info.plist')
        install_icon(app)
        require(info(app)==version, 'Versão incorreta.')
        run('/usr/bin/codesign','--force','--sign',key,app)
        signed = signature(app)
        compare(old,signed)
        dr = requirement(app)
        require('anchor apple generic' in dr and 'cdhash' not in dr, 'Requisito de identidade instável.')
        if old and old.get('Signature') != 'adhoc':
            run('/usr/bin/codesign','--verify','-R='+requirement(TARGET),app)
            run('/usr/bin/codesign','--verify','-R='+dr,TARGET)
        if old:
            require(signature(TARGET)['CDHash']==old['CDHash'],'Outra atualização alterou o Bordo.')
            swap(app,TARGET)
        else:
            app.rename(TARGET)
        try:
            require(signature(TARGET)['CDHash']==signed['CDHash'] and info(TARGET)==version, 'Verificação final falhou.')
        except BaseException:
            if old:
                swap(app,TARGET)
            else:
                TARGET.rename(app)
            raise
        print(f"Bordo instalado em {TARGET} · build {version} · equipe {signed['TeamIdentifier']} · {signed['CDHash']}")


def info_source():
    return int(plistlib.loads((MACOS/'Info.plist').read_bytes())['CFBundleVersion'])


if __name__ == '__main__':
    try:
        main(sys.argv[1] if len(sys.argv)>1 else 'build')
    except subprocess.CalledProcessError as exc:
        sys.exit(exc.output or 'Falha na montagem ou assinatura.')
    except (OSError, ValueError, KeyError) as exc:
        sys.exit(str(exc))
