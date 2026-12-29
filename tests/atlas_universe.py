"""Exercise installed or staged Atlas against the read-only Mac dataset."""
import json, os, shutil
from pathlib import Path
from urllib.parse import unquote, urlsplit
import memory_vertical as test

class AtlasBridge(test.Bridge):
    selected_uid = None
    def __init__(self,runtime,scratch):
        super().__init__(runtime,scratch)
        folder=Path.home()/'Library/Application Support/BordoNext/intelligence'
        if os.getenv('ATLAS_LIVE_MEMORY'):
            for f in ('curator-v1.json','live-memory.json','identity-audit.json','semantic.json'):
                shutil.copy(folder/f,scratch/f)
    def invoke(self, raw):
        body = json.loads(raw)
        if body.get('op') == 'queryMemory' and body.get('action') == 'knowledge.universe':
            if os.getenv('ATLAS_SEMANTIC'):
                shutil.copyfile(Path(os.environ.get('ATLAS_FIXTURE',Path.home()/'Library/Application Support/BordoNext/intelligence/semantic.json')),self.scratch/'semantic.json')
            if os.getenv('ATLAS_LIVE_MEMORY'):
                folder=Path.home()/'Library/Application Support/BordoNext/intelligence'
                for name in ('identity-audit.json','live-memory.json'):
                    shutil.copyfile(folder/name,self.scratch/name)
            self.data = self.run('bordo_runtime.py', body)
            return json.dumps(self.data)
        if body.get('op') == 'sessionMessages':
            self.selected_uid = next((s['uid'] for s in self.sessions if
                (s['tool'],s['id']) == (body['tool'],body['id'])),None)
            if os.getenv('ATLAS_SEMANTIC'):
                msgs=self.run('bridge.py',None,'chatLocal',body['tool'],body['id'])
                assert msgs and any(v[1] for v in msgs)
                print('local history',body['tool'],len(msgs),flush=True)
                return json.dumps(msgs)
            return '[]'
        return super().invoke(raw)

def journey(page,dist,host):
    def asset(route):
        url = urlsplit(route.request.url)
        path = (dist / unquote(url.path).lstrip('/')).resolve()
        if url.netloc == 'bordo.invalid' and dist in path.parents and path.is_file():
            route.fulfill(path=str(path))
        else:
            route.abort()
    page.route('**/*',asset)
    page.expose_function('bordoReadOnly',host.invoke)
    page.add_init_script(test.BOOT)
    page.on("pageerror",lambda e:host.errors.append(str(e)[:140]))
    page.set_default_timeout(15000)
    page.goto(test.ORIGIN+'/index.html')
    page.locator('html[data-qa-loaded=true]').wait_for(state='attached',timeout=35000)
    btn=lambda s:page.get_by_role('button',name=s,exact=True).first
    host.step='mapa'
    btn('Atlas').click()
    scene=page.locator('.atlas-canvas')
    scene.wait_for()
    btn('Aproximar').click()
    page.wait_for_timeout(500)
    state=lambda:scene.locator('svg path.a-hull').first.get_attribute('d')
    before=state()
    host.step='grafo'
    btn('Grafo').click()
    search=page.get_by_placeholder('Pergunte ao Graphiti',exact=False)
    page.locator('input[placeholder*="Pergunte ao Graphiti"],circle[data-project]').first.wait_for(timeout=45000)
    if search.count():
        host.step='grafo · PESCA'
        search.fill('PESCA APP')
        page.get_by_text(test.re.compile(r'\[\d+\] PESCA APP$')).first.wait_for()
        if os.getenv('ATLAS_LIVE_MEMORY'):
            btn('Saúde').click()
            page.get_by_text('projetos ativos com fonte',exact=False).first.wait_for(timeout=45000)
            assert host.data['engine']=='Graphiti / Relate'
            p=next(p for p in host.projects.values() if p['name']=='PESCA')
            expected={s['uid'] for s in host.sessions if s['projectId']==p['id'] and s['memoryKind']=='work'}
            assert len(expected)>=4
            assert p['id'] in host.data['projects']
            assert not expected.intersection(s['uid'] for s in host.data['recovered'])
            assert len(host.data['semantic'])>0
            assert all(x['project'] in host.projects for link in host.data['semantic'] for x in (link['left'],link['right']))
            print('Graphiti',len(host.data['projects']),'projects',len(host.data['semantic']),'links')
        assert not host.errors,host.errors
        print('OK · mapa, grafo atual, busca e evidência PESCA APP')
        return
    circles=page.locator('circle[data-project]')
    circles.first.wait_for(timeout=80000)
    ids=circles.evaluate_all('(xs)=>xs.map(x=>x.dataset.project)')
    assert set(ids)=={i for i,p in host.projects.items() if p['status']!='archived'} and len(ids)==len(set(ids))
    assert host.data['engine']=='Graphiti / Relate' and (host.scratch/'topics.relate').exists()
    lines=page.locator('.ug-stage line')
    print('projects',len(ids),'pairs',lines.count(),flush=True)
    if os.getenv('ATLAS_LIVE_MEMORY'):
        host.step='saúde da memória'
        btn('Saúde da memória').click()
        audit=page.locator('#ug-health [data-audit-project]')
        assert audit.count()==len(host.data['health']['audit'])==37
        audit.filter(has_text='Kalimba').click()
        page.locator('.ug-recovered summary').click()
        page.locator('[data-recovered]').first.click()
        page.locator('.ug-rows .ug-evidence blockquote').first.wait_for()
        btn('Voltar às fontes').click()
        btn('Todos os projetos').click()
        print('OK · auditoria, Kalimba, conversa recuperada e retorno',flush=True)
    if os.getenv('ATLAS_QA_IMAGE'):page.screenshot(path='/tmp/bordo-atlas-global.png')
    btn('Ampliar grafo').click()
    btn('Enquadrar grafo').click()
    btn('Mapa').click()
    scene.wait_for()
    page.wait_for_timeout(450)
    assert before==state()
    host.step='provas'
    btn('Grafo').click()
    circles.first.wait_for(timeout=80000)
    if os.getenv('ATLAS_SEMANTIC'):
        host.step='readback Graphiti'
        assert host.data['semantic'] and (host.scratch/'semantic.relate').exists()
        page.get_by_label('Origem das conexões').select_option('semantic')
        assert lines.count()>0
        print('semantic project pairs',lines.count(),flush=True)
        host.step='recuperação local'
        rec=host.data['recovered']
        assert rec
        recovered=next(r for r in rec if r['tool']=='Codex')
        page.locator('.ug-row[data-target="'+recovered['projectId']+'"]').first.click()
        if os.getenv('ATLAS_TEMPORAL'):
            host.step='percurso e evidência'
            box=page.locator('.ug-history:not(.ug-changes)')
            box.locator(':scope > summary').click()
            card=box.locator('.ug-story').first
            card.locator(':scope > summary').click()
            card.locator('article summary').first.click()
            card.locator('article blockquote').first.wait_for(state='visible')
            assert card.locator('article blockquote').first.inner_text().strip()
            box.locator(':scope > summary').click()
            print('OK · percurso e mensagem de origem',flush=True)
        page.locator('.ug-recovered summary').click()
        page.locator('[data-recovered="'+recovered['uid']+'"]').click()
        page.locator('.ug-rows .ug-evidence blockquote').first.wait_for()
        btn('Voltar às fontes').click()
        print('recovered',len(rec),'history OK',flush=True)
        if os.getenv('ATLAS_TEMPORAL'):
            btn('Todos os projetos').click()
            changed=next(pid for pid,v in host.data['coverage'].items() if v.get('changes'))
            page.locator('.ug-row[data-target="'+changed+'"]').first.click()
            page.locator('.ug-changes > summary').click()
            page.locator('.ug-changes .ug-story > summary').first.click()
            assert page.locator('.ug-changes .ug-story').first.locator('article blockquote').count()==2
            print('OK · duas fontes temporais',flush=True)
        btn('Threads').click()
        within=page.get_by_label('Tipo de conexão entre threads')
        print('threads',circles.count(),'pairs',lines.count(),flush=True)
        assert lines.count()==sum(bool(x['left']['session'] and x['right']['session'])for x in host.data['semantic'])
        for v in (['context','recovered','reviewed'] if os.getenv('ATLAS_TEMPORAL') else ['context','recovered']):
            within.select_option(v)
            assert lines.count()>0
        for v in ['cross','within']:
            within.select_option(v)
            expected=[x for x in host.data['semantic'] if x['left']['session'] and x['right']['session'] and (x['left']['project']==x['right']['project'])==(v=='within')]
            assert lines.count()==len(expected)>0
            print(v,lines.count(),flush=True)
        host.step='conversas e fontes'
        page.get_by_label('Projeto das threads').select_option(test.PROJECT)
        assert lines.count()>0
        first=page.locator('.ug-row').first
        first.click()
        first.click()
        assert page.locator('.ug-evidence blockquote').count()==2
        if os.getenv('ATLAS_QA_IMAGE'):page.screenshot(path='/tmp/bordo-semantic.png')
        sources=page.locator('[data-source]')
        uid=sources.first.get_attribute('data-source')
        sources.first.click()
        page.wait_for_timeout(800)
        assert host.selected_uid==uid
        assert not host.errors,host.errors
        print('OK · global, AI, within, cross, scope, quotes, open')
        return
    page.get_by_label('Origem das conexões').select_option('session')
    print('session pairs',lines.count(),flush=True)
    assert lines.count()>0
    first=page.locator('.ug-row').first
    pid=first.get_attribute('data-target')
    page.get_by_label('Buscar no grafo').fill(host.projects[pid]['name'])
    page.locator('.ug-row[data-target="'+pid+'"]').click()
    target=first.get_attribute('data-target')
    first.click()
    sources=page.locator('[data-source]')
    uids=sources.evaluate_all('(xs)=>xs.map(x=>x.dataset.source)')
    assert len(uids)>=2 and {s['projectId'] for s in host.sessions if s['uid'] in uids}=={pid,target}
    sources.first.click()
    page.wait_for_timeout(650)
    assert host.selected_uid==uids[0],host.selected_uid
    assert not host.errors,host.errors
    print('OK · map zoom, global scope, filter, search, two sources and session UID')

if __name__=='__main__':
    test.Bridge=AtlasBridge
    test.journey=journey
    os.umask(0o077)
    test.main()
