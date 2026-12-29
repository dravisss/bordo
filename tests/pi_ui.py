"""Exercise the installed Pi filters and native JSON bridge without starting a model."""
import os, shutil, re
from pathlib import Path
import pesca_ui as qa
test=qa.test

class PiHost(qa.Host):
    def run(self,script,body,*args):
        result=super().run(script,body,*args)
        if isinstance(body,dict) and body.get('op')=='loadDataset':
            result['data']['sidebarConfig']['leftOpen']=True
        return result

    def __init__(self,runtime,scratch):
        super().__init__(runtime,scratch)
        shutil.copy(Path.home()/'Library/Application Support/BordoNext/intelligence/pi-links.json',scratch)

def journey(page,dist,host):
    qa.journey(page,dist,host)
    host.step='Pi · filtros'
    search=page.get_by_label('Buscar sessões',exact=True)
    search.fill('')
    page.get_by_role('button',name=re.compile(r'^Pi · \d+$')).first.click()
    rows=[s for s in host.sessions if s['tool']=='Pi' and not s.get('child') and not s.get('archived')
          and not s.get('recovered') and s.get('nativeSource')!='pi-preview']
    assert len({s['uid'] for s in rows})==len(rows)
    for origin,label in [('desktop','Pi Roam'),('cli','Pi CLI')]:
        host.step=label
        items=[s for s in rows if s['originKind']==origin]
        assert items
        page.get_by_role('button',name=f'{label} · {len(items)}',exact=True).click()
        item=next(s for s in items if s['projectName']=='Pi Goals') if origin=='desktop' else max(items,key=lambda s:s['messageCount'])
        search.fill(item['id'])
        page.get_by_title(item['title'],exact=True).first.click()
        page.get_by_text('Histórico recente',exact=True).first.wait_for()
        page.get_by_text(label+' · leitura local no Bordo',exact=True).first.wait_for()
        assert host.opened[-1]==item['id']
        assert not page.get_by_role('button',name='Responder aqui',exact=True).count()
        print(label,len(items),'histórico confirmado',flush=True)
    assert not host.errors
if __name__=='__main__':
    os.umask(0o077)
    test.Bridge=PiHost
    test.journey=journey
    test.main()
