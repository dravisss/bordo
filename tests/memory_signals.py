"""Run the read-only Hermes panel against real Mac process observations.
From bordo-next: ~/.codex/resource-guard/guard.py job python3 -B tests/memory_signals.py
Pass --installed to inspect the installed dist and runtime instead of the workspace build.
"""
import argparse
import json
import os
import re
import shutil
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright
from memory_vertical import BOOT, ORIGIN, ROOT, Bridge, check


class SignalBridge(Bridge):
    count = 0
    pid = None
    process = None

    def invoke(self, raw):
        body = json.loads(raw)
        op = body.get('op')
        try:
            if op == 'loadDataset':
                payload = self.run('bordo_adapter.py', body)
                data = payload['data']
                owners = {p['id'] for p in data['projects'] if p.get('private') is False
                          and p['status'] == 'active' and p.get('root', '').startswith('/')}
                options = [p for p in data['environment']['processes'] if p.get('projectId') in owners
                           and p['state'] == 'idle' and p['cpuPercent'] < 0.5 and p['rssMiB'] >= 64
                           and p.get('cwd') and p['attribution'] == 'exact' and p['ports']]
                check(options, 'Sem servidor elegível na amostra real')
                self.pid = options[0]['projectId']
                self.process = options[0]
            elif op == 'queryMemory' and body.get('action') == 'knowledge.signals':
                check(body.get('projectId') == self.pid, 'O escopo local mudou')
                self.count += 1
                payload = self.run('bordo_runtime.py', body)
                check(payload.get('projectId') == self.pid, 'Falha no retorno local')
                rows = [s for s in payload.get('signals', []) if s['rule'] == 'idle']
                check(len(rows) == 1 and len(payload['signals']) <= 3, 'Sem sinal elegível no relatório atual')
                source = rows[0]['sources'][0]
                check(source['kind'] == 'process' and source['id'] == str(self.process['pid'])
                      and source['at'] == self.process['observedAt'], 'O processo ou o índice mudou')
                self.item = rows[0]
            else:
                # Deliberately do not run even the external routine preview. This isolates
                # the local signals and ensures that no remote analysis is triggered.
                if op == 'automatico' and body.get('action') != 'check':
                    self.errors.append('Tentativa de chamada externa')
                self.blocked.add(op)
                return 'null'
            return json.dumps(payload, ensure_ascii=False)
        except Exception as exc:
            self.errors.append(str(exc) if type(exc) is RuntimeError else type(exc).__name__)
            return 'null'


def run(page, dist, host):
    def asset(route):
        u = urlsplit(route.request.url)
        path = (dist / unquote(u.path).lstrip('/')).resolve()
        if u.scheme == 'https' and u.netloc == 'bordo.invalid' and dist in path.parents and path.is_file():
            route.fulfill(path=str(path))
        else:
            route.abort()

    page.route('**/*', asset)
    page.expose_function('bordoReadOnly', host.invoke)
    page.add_init_script(BOOT)
    page.set_default_timeout(10000)
    host.step = 'acervo'
    page.goto(ORIGIN + '/index.html')
    page.locator('html[data-qa-loaded=true]').wait_for(state='attached')
    check(host.pid, 'Sem alvo autorizado')
    host.step = 'leitura local na tela Agora'
    page.get_by_label('Projeto para sugestões').select_option(value=host.pid)
    panel = page.get_by_role('region', name='Sinais locais')
    panel.get_by_text('Verificar neste Mac', exact=True).click()
    article = panel.locator('article').filter(has_text='Conferir servidor com pouca atividade')
    article.wait_for()
    check(host.item['reason'] in article.text_content(), 'A justificativa não corresponde à amostra')
    host.step = 'adiar, dispensar e desfazer'
    for label in ('Adiar 24h', 'Não se aplica'):
        article.get_by_text(label, exact=True).click()
        article.wait_for(state='hidden')
        panel.get_by_text('Desfazer · ' + host.item['title'], exact=True).click()
        article.wait_for()
    host.step = 'desativação local'
    panel.get_by_text('Desativar sinais deste projeto', exact=True).click()
    article.wait_for(state='hidden')
    panel.get_by_text('Reativar sinais', exact=True).click()
    article.wait_for()
    host.step = 'explicação e navegação para a evidência'
    article.locator('summary').click()
    check('não comprova desperdício' in article.locator('details').inner_text(), 'Faltou explicar o limite')
    proc = host.process
    article.get_by_role('button', name=re.compile('PID ' + str(proc['pid']) + ' ·')).click()
    page.get_by_text('Ambiente do Projeto', exact=True).wait_for()
    page.get_by_text(proc['name'] + ' · PID ' + str(proc['pid']), exact=True).first.wait_for()
    check(not host.errors and host.count == 2, 'Quantidade de consultas diferente da esperada')
    print('SIGNALS_UI_OK source=real-local process=matched explanation=visible defer=ok dismiss=ok undo=ok optout=ok external_calls=0')


def main():
    args = argparse.ArgumentParser()
    args.add_argument('--installed', action='store_true')
    installed = args.parse_args().installed
    resources = Path('/Applications/Bordo.app/Contents/Resources')
    dist = (resources / 'dist' if installed else ROOT / 'apps/desktop/dist').resolve()
    runtime = resources / 'runtime' if installed else ROOT / 'packages/runtime'
    check((dist / 'index.html').is_file(), 'Build ausente')
    scratch = Path(tempfile.gettempdir()).resolve() / 'bordo-signals-ui-check'
    scratch.mkdir(mode=0o700, exist_ok=False)
    try:
        host = SignalBridge(runtime, scratch)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True, args=['--disable-background-networking'])
            try:
                page = browser.new_page(offline=True, service_workers='block', viewport={'width': 1480, 'height': 960})
                run(page, dist, host)
            except Exception as exc:
                reason = host.errors or [str(exc) if type(exc) is RuntimeError else type(exc).__name__]
                raise SystemExit(f'Falha em {host.step}: {reason}') from None
            finally:
                browser.close()
    finally:
        shutil.rmtree(scratch)


if __name__ == '__main__':
    os.umask(0o077)
    main()
