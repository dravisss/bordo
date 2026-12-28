"""Read-only project history and draft exercise in an isolated browser."""
from memory_vertical import Bridge, BOOT, ORIGIN, PROJECT, check, ROOT
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit,unquote
from pathlib import Path
import json, tempfile, sys

class ProjectBridge(Bridge):
    def invoke(self,raw):
        msg=json.loads(raw)
        if msg.get('op')=='queryMemory' and msg.get('action')=='knowledge.v1':
            check(msg.get('projects')==[PROJECT],'unexpected project')
            result=self.run('bordo_runtime.py',msg)
            check(result.get('coverage')=='partial' and 'graph_unavailable' not in result['gaps'],'graph unavailable')
            self.results.append(result)
            return json.dumps(result)
        return super().invoke(raw)

def main():
    installed='--installed' in sys.argv
    app=Path('/Applications/Bordo.app/Contents/Resources')
    dist=app/'dist' if installed else ROOT/'apps/desktop/dist'
    runtime=app/'runtime' if installed else ROOT/'packages/runtime'
    with tempfile.TemporaryDirectory() as root,sync_playwright() as pw:
        bridge=ProjectBridge(runtime,Path(root).resolve())
        bridge.results=[]
        browser=pw.chromium.launch(channel='chrome',headless=True)
        try:
            page=browser.new_page(offline=True,service_workers='block',viewport={'width':1320,'height':900})
            def asset(route):
                u=urlsplit(route.request.url)
                f=(dist/unquote(u.path).lstrip('/')).resolve()
                if u.netloc=='bordo.invalid' and dist in f.parents and f.is_file():route.fulfill(path=str(f))
                else:route.abort()
            page.route('**/*',asset)
            page.expose_function('bordoReadOnly',bridge.invoke)
            page.add_init_script(BOOT)
            page.set_default_timeout(30000)
            page.goto(ORIGIN+'/index.html')
            page.locator('html[data-qa-loaded=true]').wait_for(state='attached')
            page.evaluate("(id)=>window.dispatchEvent(new CustomEvent('bordo:navigate',{detail:{view:'project',projectId:id}}))",PROJECT)
            main=page.locator('main')
            main.get_by_role('button',name='Memória',exact=True).last.click()
            more=main.get_by_role('button',name='Ver mais',exact=True).first
            more.click()
            main.get_by_text('registrado em',exact=False).nth(8).wait_for()
            a,b=bridge.results[:2]
            assert not set(a['evidence']).intersection(b['evidence'])
            main.get_by_role('button',name='Preparar retomada').click()
            main.get_by_role('button',name='Revisar rascunho no Chat').click()
            page.get_by_text('Retomar projeto',exact=True).first.wait_for()
            assert not bridge.errors
            print("PROJECT_OK real_index=1 cursor=distinct handoff=draft writes=blocked")
        finally:
            browser.close()

if __name__=='__main__':
    main()
