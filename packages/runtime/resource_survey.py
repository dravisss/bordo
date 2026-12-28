"""Read-only inventory for the agent. No nonce, signal, Git mutation or arbitrary input path."""
import json
import time
import subprocess
from datetime import datetime,timezone
from pathlib import Path
import ambiente as env

def survey(data, projects, args):
    project=args.get('projectId')
    offset=args.get('offset',0)
    kind=args.get('kind','all')
    if (project is not None and (not isinstance(project,str) or project not in projects)
        or kind not in ('all','servers','worktrees') or type(offset)!=int or offset<0
        or set(args)-{'projectId','kind','offset'}):
        return {'error':'Delimite o projeto, o tipo e a página no escopo autorizado.'}
    selected={project} if project else set(projects)
    db=json.loads((env.D/'acervo.json').read_text())
    roots={i:{p['root'],*p.get('roots',[])} for i,p in projects.items() if i in selected}
    denied=[Path(r).resolve() for p in data['projects'] if p.get('private') or p['id'] not in selected
            for r in [p.get('root'),*p.get('roots',[])] if r and r.startswith('/')]
    def allowed(i,root,path):
        if not path or root not in roots.get(i,set()):return False
        p=Path(path).resolve()
        return p.is_absolute() and not any(p.is_relative_to(d) for d in denied)
    index=data['environment']
    trees={t['path']:t for t in db['trees']}
    ports={(str(p['pid']),str(p['port'])):p for p in db['ports']}
    servers=[]
    copies=[]
    if kind!='worktrees':
        for proc in index['processes']:
            i=proc.get('projectId')
            if i not in selected or proc.get('attribution')!='exact':continue
            for port in proc['ports']:
                key=(str(proc['pid']),str(port))
                raw=ports.get(key)
                if not raw or not allowed(i,raw.get('root'),raw.get('cwd')):continue
                servers.append((i,dict(op='port',pid=key[0],port=key[1]),dict(folder=raw['cwd'],owner='não confirmado',connections=None)))
    if kind!='servers':
        for t in index['worktrees']:
            i=t.get('projectId')
            raw=trees.get(t['path'])
            if not raw or raw.get('main') or not allowed(i,raw.get('root'),t['path']):continue
            copies.append((i,dict(op='tree',path=t['path']),dict(branch=t.get('branch'),uniqueCommits=None,changed=None,untracked=None,ignored=None)))
    targets=[]
    for k in range(max(len(servers),len(copies))):
        if k<len(servers):targets.append(servers[k])
        if k<len(copies):targets.append(copies[k])
    rows=[]
    started=time.monotonic()
    for i,x,facts in targets[offset:offset+8]:
        if time.monotonic()-started>12:break
        status='incerto'
        try:
            if x['op']=='tree':
                env.tree(db,x,facts)
                status='candidato'
                reason='Integrada, sem alterações ou uso detectado. A branch será preservada.'
            else:
                env.server(db,x,facts)
                if facts['owner']=='manual':
                    reason='Sem conexões agora. Confirme a finalidade e se há usuários antes de encerrar.'
                else:
                    status='candidato'
                    reason='Temporário supervisionado, sem conexões detectadas.'
        except env.Block as exc:
            reason=str(exc)
            if not any(s in reason.lower() for s in ('não foi possível','mudou','indisponível','não confere','não reconhecido')):
                status='protegido'
        except (OSError,ValueError,KeyError,IndexError,subprocess.TimeoutExpired):
            reason='Não foi possível validar o alvo. Atualize o índice e verifique novamente.'
        if not 0<=time.time()-db['at']<240 and status=='candidato':
            status='incerto'
            reason='Índice desatualizado. Atualize antes de fazer uma prévia.'
        rows.append(dict(**x,**facts,projectId=i,project=projects[i]['name'],classification=status,reason=reason))
    end=offset+len(rows)
    return dict(readAt=datetime.now(timezone.utc).isoformat(timespec='seconds'),
                indexedAt=datetime.fromtimestamp(db['at'],timezone.utc).isoformat(timespec='seconds'),
                scope=project or 'projetos autorizados',servers=len(servers),secondaryTrees=len(copies),
                items=rows,next=end if end<len(targets) else None,
                limits='Somente leitura. Principais e itens sem atribuição excluídos. Valores nulos são desconhecidos. Candidatura não é autorização. A prévia e a confirmação exigem nova checagem.')
