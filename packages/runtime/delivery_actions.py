"""Aprovação por conteúdo e coleções locais. Nunca altera os originais."""
import difflib
import fcntl
import hashlib
import io
import zipfile
import xml.etree.ElementTree as ET
import json
import os
import re
import stat
from collections import defaultdict
from datetime import datetime,timezone
from pathlib import Path


def identity(path):
    return hashlib.sha256(str(path).encode()).hexdigest()


def revisions(info):
    return [str(info.st_dev),str(info.st_ino),str(info.st_size),str(info.st_mtime_ns),str(info.st_ctime_ns)]


def read_ledger(path):
    if not path.exists():
        return {}
    data=json.loads(path.read_text())
    if not isinstance(data,dict):
        raise ValueError('Histórico de entregas ilegível. Nenhuma edição realizada.')
    return data


def digest(path,expected):
    hasher=hashlib.sha256()
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as stream:
        info=os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or revisions(info)!=expected:
            raise ValueError('A versão mudou. Atualize a biblioteca.')
        for part in iter(lambda:stream.read(1024*1024),b''):
            hasher.update(part)
        if revisions(os.fstat(stream.fileno()))!=expected or revisions(path.lstat())!=expected:
            raise ValueError('O arquivo mudou durante a conferência.')
    return hasher.hexdigest()


def evidence(data,path):
    references=defaultdict(list)
    for session in data['sessions']:
        for ref in session.get('refs') or []:
            if isinstance(ref,str):
                references[(session['projectId'],ref)].append(session['uid'])
    try:
        ledger=read_ledger(path)
    except (OSError,ValueError):
        ledger={}
    for d in data['deliverables']:
        d['origins']=references[(d['projectId'],d['path'])][:8]
        d.setdefault('legacyApproval',bool(d.get('approved')))
        d.pop('approvedAt',None)
        d.pop('approvalSource',None)
        d['approved']=False
        entry=ledger.get(identity(d['path']))
        if not entry:
            continue
        if 'collection' in entry:
            d['collection']=d['savedCollection']=entry['collection']
        if 'favorite' in entry:
            d['favorite']=False
        try:
            file=Path(d['path'])
            info=file.lstat()
            if not stat.S_ISREG(info.st_mode) or file.resolve()!=file:
                continue
            rev=revisions(info)
            if d.get('fileStamp') and rev[3]!=d['fileStamp']:
                continue
            content=entry['content'] if rev==entry['revision'] else digest(file,rev)
            d['contentId']=content
            if 'favorite' in entry:
                d['favorite']=entry['favorite']==content
            history=entry.get('approvals',{}).get(content,[])
            if history and history[-1]['approved']:
                d.update(approved=True,approvedAt=history[-1]['at'],approvalSource='Bordo')
        except (OSError,KeyError,ValueError):
            continue


def slide_text(raw):
    """Inspect only slide text in small decks. Never open links or extract files."""
    with zipfile.ZipFile(io.BytesIO(raw)) as deck:
        if len(deck.infolist())>3000:
            return None
        slides=[i for i in deck.infolist() if re.fullmatch(r'ppt/slides/slide[0-9]+[.]xml',i.filename)]
        if not slides or len(slides)>120 or sum(i.file_size for i in slides)>5_000_000:
            return None
        result={}
        for item in slides:
            if item.file_size>350000 or item.flag_bits&1:
                return None
            xml=deck.read(item)
            if b'<!' in xml or b'\0' in xml:
                return None
            node=ET.fromstring(xml)
            text=' '.join(t.text.strip() for t in node.iter() if t.tag.endswith('}t') and t.text)
            result[item.filename.split('/')[-1]]=text
        return result


def excerpt(value):
    if re.search(r'(?i)password|bearer |token|secret|senha|sk-|PRIVATE KEY|api[_-]?key',value):
        return '[trecho protegido]'
    return value[:220]


def compare(left,right):
    if left['contentId']==right['contentId']:
        return 'Arquivos idênticos byte a byte.'
    texts=[]
    decks=all(Path(d['path']).suffix.lower()=='.pptx' for d in (left,right))
    limit=16000000 if decks else 300000
    for row in (left,right):
        p=Path(row['path'])
        if (not decks and p.suffix.lower() not in ('.txt','.md','.csv','.html','.htm','.svg')) or row['sizeBytes']>limit:
            break
        try:
            with os.fdopen(os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as stream:
                if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
                    raise ValueError('Entrega indisponível.')
                raw=stream.read(limit+1)
            if hashlib.sha256(raw).hexdigest()!=row['contentId']:
                raise ValueError('O arquivo mudou durante a comparação.')
            if decks:
                slides=slide_text(raw)
                if not slides:
                    break
                texts.append(slides)
                continue
            text=raw.decode('utf-8').splitlines()
            if len(text)>2500:
                break
            texts.append(text)
        except (UnicodeDecodeError,ET.ParseError,zipfile.BadZipFile,NotImplementedError):
            break
    if len(texts)<2:
        return 'Apenas metadados e identidade binária. Os conteúdos diferem. Veja as prévias lado a lado.'
    results=[]
    if decks:
        a,b=texts
        for slide in sorted(set(a)|set(b)):
            if a.get(slide)==b.get(slide):
                continue
            if len(results)>=8:
                results.append('Há outras diferenças de texto.')
                break
            results.append(f'{slide} · A · {excerpt(a.get(slide,"ausente"))} · B · {excerpt(b.get(slide,"ausente"))}')
        return 'Texto por arquivo interno de slide. Elementos visuais não comparados.\n'+('\n'.join(results) or 'Sem diferença de texto.')
    for tag,i,j,k,l in difflib.SequenceMatcher(None,*texts).get_opcodes():
        if tag=='equal':
            continue
        if len(results)>=8:
            results.append('Há outras diferenças. Confira os arquivos completos.')
            break
        for heading,lines,start,end in [('A',texts[0],i,j),('B',texts[1],k,l)]:
            if start>=end:
                continue
            sample=excerpt(' '.join(lines[start:end]))
            results.append(f'{heading} · linhas {start+1}–{end} · {sample}')
    return '\n'.join(results) or 'Texto igual após normalizar as quebras de linha. Os bytes diferem.'


def execute(data,op,args,ledger_path):
    ids=args.get('deliveryIds') if op=='groupDeliveries' else [args.get('deliveryId')]
    if op=='compareDeliveries':
        ids.append(args.get('otherId'))
    if not isinstance(ids,list) or not 1<=len(ids)<=45 or not all(isinstance(i,str) for i in ids) or len(set(ids))!=len(ids):
        raise ValueError('Escolha versões distintas.')
    projects={p['id']:p for p in data['projects'] if not p.get('private')}
    files={d['id']:d for d in data['deliverables']}
    rows=[]
    for index,uid in enumerate(ids):
        d=files.get(uid)
        if not d or d['projectId'] not in projects:
            raise ValueError('Entrega indisponível ou privada.')
        project=projects[d['projectId']]
        p=Path(d['path'])
        roots=project.get('roots') or [project['root']]
        if not p.is_absolute() or p.resolve()!=p or not any(Path(r).is_absolute() and p.is_relative_to(r)
            and not any(part.startswith('.') for part in p.relative_to(r).parts) for r in roots):
            raise ValueError('Arquivo fora das pastas do projeto.')
        rev=revisions(p.lstat())
        stamps=args.get('expectedChanges')
        if stamps and (not isinstance(stamps,list) or len(stamps)!=len(ids) or stamps[index]!=d.get('changeStamp')):
            raise ValueError('O índice mudou. Selecione novamente a entrega.')
        if (d.get('fileStamp') and rev[3]!=d['fileStamp']) or (d.get('changeStamp') and rev[4]!=d['changeStamp']):
            raise ValueError('A versão mudou. Atualize a biblioteca antes de continuar.')
        rows.append(dict(d,revision=rev,sizeBytes=int(rev[2]),contentId=digest(p,rev)))
    if op=='compareDeliveries':
        return dict(items=rows,comparison=compare(*rows))
    if op=='inspectDelivery':
        return dict(items=rows)
    if op=='groupDeliveries':
        name=args.get('collection')
        if not isinstance(name,str) or not name.strip() or len(name)>100 or not name.isprintable():
            raise ValueError('Confira o nome da coleção.')
    elif op not in ('approve','favorite') or type(args.get('value')) is not bool:
        raise ValueError('Ação indisponível.')
    ledger_path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with os.fdopen(os.open(ledger_path.with_suffix('.lock'),os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600),'r+') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        ledger=read_ledger(ledger_path)
        for d in rows:
            if revisions(Path(d['path']).lstat())!=d['revision']:
                raise ValueError('A versão mudou antes da gravação.')
            entry=ledger.setdefault(identity(d['path']),{})
            content=d['contentId']
            entry.update(revision=d['revision'],content=content)
            if op=='approve':
                history=entry.setdefault('approvals',{}).setdefault(content,[])
                if not history or history[-1]['approved']!=args['value']:
                    history.append(dict(approved=args['value'],at=datetime.now(timezone.utc).isoformat()))
            elif op=='favorite':
                entry['favorite']=content if args['value'] else None
            else:
                entry['collection']=name.strip()
        temp=ledger_path.with_suffix('.'+str(os.getpid())+'.tmp')
        try:
            with os.fdopen(os.open(temp,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),'w',encoding='utf-8') as stream:
                json.dump(ledger,stream,ensure_ascii=False)
                stream.flush()
                os.fsync(stream.fileno())
            temp.replace(ledger_path)
        finally:
            temp.unlink(missing_ok=True)
        if read_ledger(ledger_path)!=ledger:
            raise ValueError('Não foi possível conferir o registro salvo.')
        evidence(dict(deliverables=rows,sessions=data['sessions']),ledger_path)
        return dict(items=rows)
