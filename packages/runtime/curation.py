"""Local, reversible views. Never rewrite a native ID, project scope or transcript."""
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

def key(text):
    return ''.join(c for c in unicodedata.normalize('NFKD', text.casefold()) if c.isalnum())

def families(projects):
    groups = defaultdict(list)
    for p in projects:
        groups[key(p['name'])].append(p)
    for slug, pair in groups.items():
        if len(pair) != 2 or len(slug) < 6 or any(p.get('private') is not False or p.get('status')=='archived' for p in pair):
            continue
        local, remote = sorted(pair, key=lambda p: p.get('source')=='api')
        if (local.get('source')!='mac' or remote.get('source')!='api' or local.get('apiId')
            or remote.get('roots') or key(Path(local.get('root','')).name)!=slug):
            for p in pair:
                p['possibleAlias']=next(q['name'] for q in pair if q is not p)
            continue
        # Presentation only. A shared label cannot grant access to another project.
        for p in pair:
            p.update(familyId=remote['id'], familyName=remote['name'],
                     aliases=[q['name'] for q in pair if q is not p])

TEST = re.compile(r'(?i)\bbordo[_-](?:prova|paridade)|^(?:ensaio local do bordo|teste de (?:repasse|integração|paridade|abertura) (?:do )?bordo|smoke test\b)|^(?:responda (?:apenas|somente|só)|reply only|return only)\s+\S{1,28}[.!]?$')
CASUAL = re.compile(r'(?i)^(?:oi|olá|hello|hi|ping|teste|ok|bom dia|boa tarde|boa noite)[?!. ]*$')
LABELS={'work':'Conversa','execution':'Execução','test':'Teste','automation':'Automação',
        'casual':'Avulsa','review':'A conferir','archive':'Arquivada','omit':'Fora da memória'}

def classify(s, names, assigned):
    title=(s.get('title') or '').strip()
    cwd=(s.get('cwd') or '').rstrip('/')
    if s.get('nativeSource')=='pi-preview':return 'test','Perfil de testes do Pi Roam'
    if s.get('archived'): return 'archive','Arquivada na origem'
    if '/Bordo/Prototipo3/Teste/' in cwd+'/' or TEST.search(title):
        return 'test','Pasta de ensaios ou instrução de teste'
    if s.get('child'): return 'execution','Execução delegada pelo harness'
    if s.get('nativeSource')=='scheduled':return 'automation','Rotina identificada na origem'
    if s.get('nativeSource')=='oneshot':
        return 'execution','Execução avulsa do Hermes'
    if s.get('nativeSource') in ('cron','tool','kanban','composio-setup'):
        return 'automation','Rotina do Hermes'
    if s.get('tool')=='Pi' and s.get('native')=='CLI' and (
        '/Apps/Tests/' in cwd+'/' or '/Apps/LlamaTests/' in cwd+'/' or '/cache/scratch/' in cwd
        or (s.get('messageCount',0)<=2 and title.casefold() in ('hello','do','doctor','ping'))):
        return 'test','Ensaio da CLI do Pi'
    if CASUAL.fullmatch(title): return 'casual','Mensagem breve sem contexto de trabalho'
    if not assigned and not s.get('piReviewed') and s.get('tool')=='Pi' and s.get('external'):
        return 'casual','Pi sem pasta de projeto reconhecida'
    if not assigned:
        if s.get('external') and s.get('projectName') in ('Claude · 2ndBrain','Claude · Avulsas','Claude · Remoto'):
            return 'review','Pasta compartilhada sem vínculo confirmado'
        target=re.search(r'(?i)\b(?:no|na|do projeto|projeto)\s+([\w-]{5,})[.?! ]*$',title)
        if target:
            name=names.get(key(target[1]))
            if name and key(name)!=key(s.get('projectName','')):
                s['suggestedProject']=name
                return 'review','Título aponta para '+name+' em outra pasta'
    return 'work','Conversa vinculada ao projeto'

def curate(projects, sessions, saved):
    from knowledge_topics import tags
    from curator import read,apply
    from datetime import datetime,timezone
    memo=read().get('rows',{})
    now=datetime.now(timezone.utc)
    families(projects)
    public={p['id']:p for p in projects if p.get('private') is False}
    names={key(p['name']):p['name'] for p in public.values()}
    counts=Counter(s['uid'] for s in sessions)
    known={s['uid']:s for s in sessions if counts[s['uid']]==1}
    choices=saved.get('memoryChoices',{})
    for s in sessions:
        s.pop('childUids',None)
        s.pop('threadUid',None)
        s.pop('memoryChoice',None)
        s.pop('suggestedProject',None)
        s['topics']=tags(s.get('title',''))
        uid=s['uid']
        p=public.get(s['projectId'],{})
        category,reason=classify(s,names if p else {},uid in saved.get('sessionAssignments',{}))
        choice=choices.get(uid)
        category,reason=apply(s,p,public,memo.get(uid,{}),uid in saved.get('sessionAssignments',{}) or choice in ('work','omit'),category,reason)
        p=public.get(s['projectId'],{})
        s['favorite']=bool(saved.get('sessionFavorites',{}).get(uid))
        try: age=max(0,(now-datetime.fromisoformat(s['updatedAt'].replace('Z','+00:00'))).days)
        except (ValueError,KeyError,TypeError):age=999
        s['memoryScore']=max(0,30-age)+12*bool(s.get('pendingWork'))+6*bool(s.get('hasOutcome'))+40*s['favorite']
        if choice in ('work','omit') and category!='archive':
            category,reason=choice,'Escolha manual'
            s['memoryChoice']=choice
        s['inProgress']=category=='work' and (age<7 or (age<30 and s.get('pendingWork',False)))
        s.update(memoryKind=category,memoryLabel=LABELS[category],memoryReason=reason,
                 familyName=p.get('familyName',s.get('projectName')),familyId=p.get('familyId',s['projectId']))
        parent=known.get(s.get('parentUid'))
        if not parent or parent is s or parent['projectId']!=s['projectId'] or not p:
            s.pop('parentUid',None)
        else:
            parent.setdefault('childUids',[]).append(uid)
    for s in sessions:
        seen={s['uid']}
        node=s
        while node.get('parentUid') and node['parentUid'] not in seen:
            node=known[node['parentUid']]
            seen.add(node['uid'])
        if node is not s and not node.get('parentUid'):
            s['threadUid']=node['uid']

def visible(s):
    return s.get('memoryKind','work')=='work' and not s.get('archived')
