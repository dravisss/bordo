"""Read-only journey on the installed session library. No model invocations."""
import json,os,shutil
from pathlib import Path
from urllib.parse import unquote,urlsplit
import memory_vertical as test

class Host(test.Bridge):
    def __init__(self,runtime,scratch):
        super().__init__(runtime,scratch)
        signal=Path.home()/'Library/Application Support/BordoNext/intelligence/curator-v1.json'
        if signal.is_file():shutil.copy(signal,scratch/signal.name)
        self.worker=scratch/'state.py'
        self.worker.write_text("""import sys,os,shutil
from pathlib import Path
sys.path.insert(0,os.getcwd())
import bordo_adapter as b
tmp=Path(__file__).parent
if not (tmp/'state.json').exists():shutil.copy(b.STATE_PATH,tmp/'state.json')
b.DATA_DIR=tmp
b.STATE_PATH=tmp/'state.json'
# Keep real read paths and isolate the write marker.
b.HOME=tmp if 'saveState' in (raw:=sys.stdin.read()) else b.HOME
import io
sys.stdin=io.StringIO(raw)
b.main()
""")
    def invoke(self,raw):
        body=json.loads(raw)
        if body.get('op')=='sessionMessages':return '[]'
        if body.get('op')=='saveState':
            assert set(body['patch'])<={'sessionFavorites','memoryChoices','sessionAssignments'}
            return json.dumps(self.run(str(self.worker),body))
        if body.get('op')=='loadDataset' and (self.scratch/'state.json').exists():
            payload=self.run(str(self.worker),body)
            self.sessions=payload['data']['sessions']
            return json.dumps(payload)
        return super().invoke(raw)

def journey(page,dist,host):
    def asset(route):
        url=urlsplit(route.request.url)
        path=(dist/unquote(url.path).lstrip('/')).resolve()
        if url.netloc=='bordo.invalid' and dist in path.parents and path.is_file():
            route.fulfill(path=str(path))
        else:route.abort()
    page.route('**/*',asset)
    page.expose_function('bordoReadOnly',host.invoke)
    page.add_init_script(test.BOOT)
    page.on('pageerror',lambda e:host.errors.append(str(e)[:120]))
    page.set_default_timeout(12000)
    page.goto(test.ORIGIN+'/index.html')
    page.locator('html[data-qa-loaded=true]').wait_for(state='attached',timeout=30000)
    host.step='Sessões'
    page.get_by_label('Navegação principal',exact=True).get_by_text('Sessões',exact=True).click()
    host.step='filtros'
    field=page.get_by_label('Tipo de atividade',exact=True)
    assert field.input_value()=='work'
    q=page.get_by_label('Buscar sessões',exact=True)
    host.step='busca'
    q.fill('Prototipo3/Teste')
    rows=page.locator('button[title][aria-pressed]').filter(has_text='Teste ·')
    host.step='filtro de testes'
    field.select_option('operations')
    host.step='ensaios'
    rows.first.click()
    page.get_by_text('Pasta de ensaios ou instrução de teste',exact=False).first.wait_for()
    assert page.get_by_label('Uso na memória',exact=True).input_value()=='auto'
    field.select_option('work')
    assert rows.count()==0
    host.step='genealogia'
    child=next(s for s in host.sessions if s.get('parentUid') and s.get('memoryKind')=='execution' and s['projectId'] in host.projects and any(p['uid']==s['parentUid'] and p.get('memoryKind')=='work' for p in host.sessions))
    q.fill(child['id'])
    field.select_option('execution')
    page.get_by_title(child['title'],exact=True).first.click()
    page.locator('summary').filter(has_text='Conversa e execuções').first.click()
    parent=next(s for s in host.sessions if s['uid']==child['parentUid'])
    page.get_by_role('button').filter(has_text='↑ Origem').first.click()
    host.step='volta à origem'
    page.get_by_text('Conversa vinculada ao projeto',exact=False).first.wait_for()
    field.select_option('all')
    q.fill('')
    host.step='automações agregadas'
    field.select_option('automation')
    routine=page.get_by_role('button',name=test.re.compile('wakeup-crdits')).first
    routine.wait_for()
    assert routine.get_attribute('aria-expanded')=='false'
    assert not page.locator('button[title][aria-pressed]').count()
    routine.click()
    page.locator('button[title][aria-pressed]').first.wait_for()
    host.step='revisão e favoritos em estado descartável'
    page.get_by_role('button',name=test.re.compile('^A conferir')).first.click()
    target=next(x for x in host.sessions if x.get('memoryKind')=='review' and not x.get('favorite'))
    q.fill(target['id'])
    page.locator('button[title][aria-pressed]').first.click()
    page.get_by_role('button',name='Manter aqui').wait_for()
    page.get_by_role('button',name='☆ Favoritar').click()
    page.get_by_role('button',name='★ Favorita',exact=True).wait_for()
    page.get_by_role('button',name=test.re.compile('^Favoritas')).first.click()
    page.locator('button[title][aria-pressed]').first.click()
    page.get_by_role('button',name='Fora da memória',exact=True).click()
    page.get_by_text('Escolha manual',exact=False).first.wait_for()
    assert any(s['uid']==target['uid'] and s.get('favorite') and s.get('memoryKind')=='omit' for s in host.sessions)
    page.get_by_role('button',name=test.re.compile('^A conferir')).first.click()
    assert not page.locator('button[title][aria-pressed]').count()
    host.step='projetos e pastas'
    page.get_by_label('Navegação principal',exact=True).get_by_text('Projetos',exact=True).click()
    portfolio=page.get_by_label('Tipo de projeto',exact=True)
    portfolio.select_option('Pasta sem atividade')
    assert portfolio.input_value()=='Pasta sem atividade'
    portfolio.select_option('*')
    assert not host.errors,host.errors
    print('OK · conversas, testes, classificação, execução → origem e histórico completo')
if __name__=='__main__':
    os.umask(0o077)
    test.Bridge=Host
    test.journey=journey
    test.main()
