"""Read-only installed UI, actual session reader, no LLM calls."""
import os,json,shutil
from pathlib import Path
from urllib.parse import urlsplit,unquote
import memory_vertical as test

class Host(test.Bridge):
    def __init__(self,runtime,scratch):
        super().__init__(runtime,scratch)
        folder=Path.home()/'Library/Application Support/BordoNext/intelligence'
        for f in ('curator-v1.json','live-memory.json','identity-audit.json','semantic.json'):
            shutil.copy(folder/f,scratch/f)
        self.opened=[]
    def invoke(self,raw):
        b=json.loads(raw)
        if b.get('op')=='sessionMessages':
            messages=self.run('bridge.py',None,'chatLocal',b['tool'],b['id'])
            assert messages
            self.opened.append(b['id'])
            return json.dumps(messages)
        return super().invoke(raw)

def journey(page,dist,host):
    def asset(route):
        url=urlsplit(route.request.url)
        path=(dist/unquote(url.path).lstrip('/')).resolve()
        if url.netloc=='bordo.invalid' and dist in path.parents and path.is_file():route.fulfill(path=str(path))
        else:route.abort()
    page.route('**/*',asset)
    page.expose_function('bordoReadOnly',host.invoke)
    page.add_init_script(test.BOOT)
    page.on('pageerror',lambda e:host.errors.append(str(e)[:120]))
    page.set_default_timeout(12000)
    page.goto(test.ORIGIN+'/index.html')
    page.locator('html[data-qa-loaded=true]').wait_for(state='attached',timeout=30000)
    nav=page.get_by_label('Navegação principal',exact=True)
    host.step='PESCA fixado'
    nav.get_by_text('PESCA',exact=True).first.click()
    page.get_by_role('heading',name='PESCA',exact=True).first.wait_for()
    host.step='Ficha → Sessões'
    page.get_by_role('button',name='Sessões',exact=True).last.click()
    rows=page.locator('button[title][aria-pressed]')
    items=[s for s in host.sessions if s['projectName']=='PESCA' and s['memoryKind']=='work']
    assert len(items)>=4
    page.get_by_title('PESCA APP',exact=True).first.wait_for()
    assert rows.count()==len(items),rows.count()
    for s in items:
        host.step='Histórico '+s['id'][:8]
        page.get_by_title(s['title'],exact=True).first.click()
        page.get_by_text('Histórico recente',exact=True).first.wait_for()
        assert host.opened[-1]==s['id']
    host.step='Execuções do projeto'
    page.get_by_label('Tipo de atividade',exact=True).select_option('execution')
    assert rows.count()>0
    host.step='Biblioteca global'
    nav.get_by_text('Sessões',exact=True).click()
    q=page.get_by_label('Buscar sessões',exact=True)
    q.fill(next(s['id'] for s in items if s['title']=='PESCA APP'))
    page.get_by_title('PESCA APP',exact=True).first.wait_for()
    assert rows.count()==1
    host.step='Vínculo recuperado da memória'
    restored=next(s for s in host.sessions if s.get('recovered') and not s['uid'].startswith('linked:') and s.get('memoryKind')=='work')
    q.fill(restored['id'])
    page.get_by_title(restored['title'],exact=True).first.wait_for()
    assert not host.errors,host.errors
    print('OK · PESCA,',len(items),'conversas, histórico por ID, execuções, busca global, memória recuperada')
if __name__=='__main__':
    os.umask(0o077)
    test.Bridge=Host
    test.journey=journey
    test.main()
