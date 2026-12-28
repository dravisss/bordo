"""Offline browser journey against the Mac's real index and Python workers.

Run from bordo-next after building the desktop assets:
  ~/.codex/resource-guard/guard.py job python3 -B tests/memory_vertical.py

No HTTP server, external model, user browser profile, synthetic session or saved transcript.
The message transport is the only substitute for the Swift host.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
PROJECT = 'bordo-next-63a3b0'
QUESTION = 'O que foi solicitado sobre Graphiti?'
ORIGIN = 'https://bordo.invalid'
BOOT = """
window.webkit = { messageHandlers: { bordo: {
  postMessage(message) {
    window.bordoReadOnly(JSON.stringify(message)).then(raw => {
      if (message.token) window.__bordoNativeResolve(message.token, JSON.parse(raw));
      if (message.op === 'loadDataset') document.documentElement.dataset.qaLoaded = 'true';
    });
  }
}}};
"""


def check(condition, reason):
    if not condition:
        raise RuntimeError(reason)


def matches_transcript(hit, messages):
    # Compare the attribution and exact passage after applying the same redactions
    # as the local reader. The raw transcript must not be logged or persisted.
    from knowledge import scrub
    roles = {'pedido': 'user', 'relato do agente': 'assistant', 'prévia': 'preview'}
    return any(role == roles.get(hit['kind']) and hit['excerpt'] in scrub(text)
               for role, text in messages)


class Bridge:
    def __init__(self, runtime, scratch):
        self.runtime = runtime
        self.scratch = scratch
        self.step = 'preparação'
        self.errors = []
        self.blocked = set()
        self.sessions = []
        self.reply = None
        self.messages = []
        self.selected = None
        self.links = []
        self.projects = {}
        # Sandbox extends to child processes, including graph, model and transcript workers.
        self.profile = (
            '(version 1)(allow default)(deny network*)(deny file-write*)'
            '(allow file-write* (literal "/dev/null") (subpath ' + json.dumps(str(scratch)) + '))'
        )

    def run(self, script, body, *args):
        env = dict(HOME=str(Path.home()), PATH='/opt/homebrew/bin:/usr/bin:/bin',
                   LANG='en_US.UTF-8', TMPDIR=str(self.scratch), BORDO_GRAPH_TEST_DIR=str(self.scratch),
                   GRAPHITI_TELEMETRY_ENABLED='false', PYTHONDONTWRITEBYTECODE='1')
        result = subprocess.run(
            ['/usr/bin/sandbox-exec', '-p', self.profile, '/usr/bin/python3', '-B',
             str(self.runtime / script), *args],
            cwd=self.runtime, env=env, text=True, input=json.dumps(body) if body else '',
            capture_output=True, timeout=85,
        )
        check(result.returncode == 0, script + ' falhou, código ' + str(result.returncode))
        return json.loads(result.stdout)

    def invoke(self, raw):
        body = json.loads(raw)
        op = body.get('op')
        try:
            if op == 'loadDataset':
                payload = self.run('bordo_adapter.py', body)
                data = payload['data']
                projects = [p for p in data['projects'] if p['id'] == PROJECT]
                check(len(projects) == 1 and projects[0].get('private') is False, 'Projeto sem acesso')
                self.sessions = data['sessions']
                self.projects = {p['id']: p for p in data['projects'] if p.get('private') is False}
            elif op == 'queryMemory' and body.get('action') == 'knowledge.neighbors':
                check(body.get('projectId') == PROJECT, 'Projeto incorreto na consulta de conexões')
                payload = self.run('bordo_runtime.py', body)
                check((self.scratch / 'topics.relate').exists(), 'Projeção temática isolada ausente')
                links = payload.get('links', [])
                check(0 < len(links) <= 12 and len(set(l['target'] for l in links)) == len(links),
                      'Quantidade inválida de conexões ou destinos duplicados')
                for link in links:
                    check(link['source'] == PROJECT and link['target'] in self.projects
                          and link['target'] != PROJECT and link['topics'], 'Conexão sem escopo ou tema')
                    for end in ('source', 'target'):
                        rows = [s for s in self.sessions if s['uid'] == link[end+'Session']]
                        check(len(rows) == 1 and not rows[0].get('archived')
                              and rows[0]['projectId'] == link[end], 'Sessão indisponível na conexão')
                self.links = links
            elif op == 'queryMemory':
                check(body.get('action') == 'memory.query' and body.get('projectId') == PROJECT
                      and body.get('query') == QUESTION, 'Escopo incorreto na pergunta')
                payload = self.run('bordo_runtime.py', body)
                print('local reply',payload.get('engine'),payload.get('model'),payload.get('indexed'),len(payload.get('evidence',[])),payload.get('error','')[:90],flush=True)
                if payload.get('error'):
                    raise RuntimeError('Consulta local: '+payload['error'][:130])
                check(payload.get('engine') == 'Graphiti / Relate', 'Sem confirmação do motor Graphiti')
                check(payload.get('model') == 'Qwen3-1.7B', 'Sem síntese confirmada pelo Qwen local')
                check(payload.get('indexed', 0) > 0 and any(self.scratch.glob('*.relate*')),
                      'Projeção isolada não verificada')
                hits = payload['evidence']
                check(hits and all(r['projectId'] == PROJECT for r in hits), 'Fonte fora do projeto')
                refs = [int(i) - 1 for i in re.findall(r'\[(\d+)\]', payload['answer'])]
                check(refs and all(0 <= i < len(hits) for i in refs), 'Citação inválida')
                self.selected = next((i for i in refs if 'graphiti' in hits[i]['excerpt'].casefold()
                                      and hits[i]['kind'] == 'pedido'), None)
                check(self.selected is not None, 'Sem citação de Graphiti rastreável ao histórico')
                self.reply = payload
            elif op == 'sessionMessages':
                row = self.session()
                check((body.get('tool'), body.get('id')) == (row['tool'], row['id']),
                      'Destino diferente da conversa citada')
                check(body.get('localOnly') is True, 'Sem isolamento de leitura')
                payload = self.run('bridge.py', None, 'chatLocal', row['tool'], row['id'])
                check(payload and matches_transcript(self.reply['evidence'][self.selected], payload),
                      'Histórico real não confirma a autoria e o trecho citado')
                self.messages = payload
            else:
                # No writes, scheduled tasks, live API, model catalogue or other side effects.
                self.blocked.add(op)
                return 'null'
            return json.dumps(payload, ensure_ascii=False)
        except Exception as exc:
            self.errors.append(str(exc) if type(exc) is RuntimeError else type(exc).__name__)
            return 'null'

    def session(self):
        hit = self.reply['evidence'][self.selected]
        rows = [s for s in self.sessions if s['uid'] == hit['sessionId']]
        check(len(rows) == 1 and rows[0]['projectId'] == PROJECT, 'UID ausente ou ambíguo')
        return rows[0]


def journey(page, dist, host):
    def asset(route):
        url = urlsplit(route.request.url)
        path = (dist / unquote(url.path).lstrip('/')).resolve()
        if (url.scheme == 'https' and url.netloc == 'bordo.invalid' and dist in path.parents
                and path.is_file() and route.request.method == 'GET'):
            route.fulfill(path=str(path))
        else:
            route.abort()

    page.route('**/*', asset)
    page.expose_function('bordoReadOnly', host.invoke)
    page.add_init_script(BOOT)
    page.set_default_timeout(12000)
    host.step = 'acervo do Mac'
    page.goto(ORIGIN + '/index.html')
    page.locator('html[data-qa-loaded=true]').wait_for(state='attached', timeout=35000)
    check(host.sessions, 'Acervo vazio')
    host.step = 'Assistente e seleção do projeto'
    page.get_by_role('button', name='Assistente', exact=True).first.click()
    panel = page.locator('aside[data-bordo-assistant]')
    panel.get_by_label('Consultar memória local do projeto').click()
    picker = page.get_by_label('Projeto da consulta')
    picker.select_option(value=PROJECT)
    page.get_by_label('Pergunta sobre o projeto').fill(QUESTION)
    host.step = 'consulta Graphiti e síntese local'
    page.get_by_role('button', name='Consultar memória', exact=True).click()
    popover = page.locator('[aria-label="Memória local do projeto"]')
    links = popover.get_by_role('button', name='Abrir no Atlas', exact=True)
    popover.locator('[role=status][aria-busy="false"]').filter(
        has_text=re.compile(r'^(?!Consultando as sessões).+')).first.wait_for(timeout=95000)
    check(host.reply is not None, 'Sem resposta da memória local')
    links.first.wait_for()
    answer = host.reply['answer']
    check(answer in popover.text_content(), 'Resposta não renderizada pelo Assistente')
    check(links.count() == len(host.reply['evidence']), 'Número incorreto de citações navegáveis')
    hit = host.reply['evidence'][host.selected]
    check(hit['excerpt'] in popover.text_content(), 'Trecho ausente no cartão do Assistente')
    host.step = 'foco e trecho na ficha do Atlas'
    links.nth(host.selected).click()
    scene = page.locator('[data-bordo-memory-ready="true"] .atlas-canvas')
    scene.locator(f'g.a-node[data-n="{PROJECT}"]').wait_for()
    check(host.session()['projectName'] in scene.locator('.a-crumbs').text_content(),
          'O mapa não selecionou o projeto da fonte')
    proof = page.get_by_role('region', name='Evidência da memória')
    proof.wait_for()
    check(proof.locator('blockquote').text_content() == hit['excerpt'].strip(), 'Trecho divergente')
    check(str(hit['revision']) in proof.text_content(), 'Revisão divergente')
    host.step = 'conexões temáticas no mapa'
    topics = page.get_by_role('region', name='Conexões temáticas')
    paths = scene.locator('g[data-e^="memory-topic:"]')
    check(paths.count() == 0, 'O mapa começou com conexões residuais')
    topics.get_by_role('button', name='Consultar conexões').click()
    paths.first.wait_for(state='attached', timeout=95000)
    edge_ids = paths.evaluate_all('(nodes) => nodes.map(n => n.getAttribute("data-e"))')
    expected = {'memory-topic:' + PROJECT + ':' + quote(l['target'], safe="~!*'()"): l for l in host.links}
    check(set(edge_ids) <= expected.keys(), 'O mapa contém uma ligação não retornada pela consulta')
    selected_link = expected[edge_ids[0]]
    name = host.projects[selected_link['target']]['name']
    row_button = topics.locator('button[aria-expanded]').filter(
        has=page.get_by_text(name, exact=True)).filter(
        has_text=' · '.join(selected_link['topics'][:5])).first
    row_button.click()
    detail = row_button.locator('..')
    for end in ('source', 'target'):
        uid = selected_link[end + 'Session']
        title = next(s['title'] for s in host.sessions if s['uid'] == uid)
        check(title in detail.text_content(), 'Aresta sem os dois títulos esperados')
    topics.get_by_role('button', name='Fechar conexões').click()
    paths.first.wait_for(state='detached')
    check(proof.locator('blockquote').text_content() == hit['excerpt'].strip(),
          'A camada temática alterou a evidência original')
    host.step = 'abertura da sessão original no Bordo'
    proof.get_by_role('button', name='Abrir sessão no Bordo').click()
    page.get_by_label('Fechar sessão', exact=True).wait_for()
    page.locator('.bordo-md').filter(has_text=re.compile('graphiti', re.I)).first.wait_for()
    check(host.session()['id'] in page.locator('main details p').all_text_contents(),
          'A ficha de sessão não exibe o ID de origem')
    check(host.messages, 'A UI não consultou o histórico via bridge.py')
    check(not host.errors and 'sessionSummary' not in host.blocked, 'Falha de transporte ou pedido de resumo externo')
    row = host.session()
    print(json.dumps(dict(ok=True, project=PROJECT, engine=host.reply['engine'], model=host.reply['model'],
                          indexed=host.reply['indexed'], evidence=len(host.reply['evidence']),
                          source=row['tool'], kind=hit['kind'], messages=len(host.messages),
                          neighbors=len(host.links), rendered_edges=len(edge_ids), restored=True,
                          ui='Chromium offline', host='Python via transporte Playwright'), ensure_ascii=False))


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--installed', action='store_true', help='Usar dist e runtime de /Applications/Bordo.app')
    installed = args.parse_args().installed
    resources = Path('/Applications/Bordo.app/Contents/Resources')
    dist = (resources / 'dist' if installed else ROOT / 'apps/desktop/dist').resolve()
    runtime = resources / 'runtime' if installed else ROOT / 'packages/runtime'
    check((dist / 'index.html').is_file(), 'Build do desktop ausente')
    check('BORDO_GRAPH_TEST_DIR' in (runtime / 'knowledge.py').read_text(), 'Runtime sem isolamento de teste')
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(runtime))
    scratch = Path(tempfile.gettempdir()).resolve() / 'bordo-vertical-memory-check'
    scratch.mkdir(mode=0o700, exist_ok=False)
    try:
        host = Bridge(runtime, scratch)
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel='chrome', headless=True,
                                                 args=['--disable-background-networking'])
            try:
                page = browser.new_page(offline=True, service_workers='block', viewport={'width': 1550, 'height': 960})
                journey(page, dist, host)
            except Exception as exc:
                label = type(exc).__name__
                if host.step == 'acervo do Mac' and str(exc):
                    label += ' ' + str(exc).splitlines()[0][:150]
                reason = host.errors or [str(exc) if type(exc) is RuntimeError else label]
                print('Verificação',host.step,reason,flush=True)
                raise SystemExit(f'Falha em {host.step}: {reason}') from None
            finally:
                browser.close()
    finally:
        shutil.rmtree(scratch)


if __name__ == '__main__':
    os.umask(0o077)
    try:
        main()
    except (RuntimeError, OSError) as exc:
        sys.exit(str(exc))
