"""Materialize local notices and diary rows without writing during index reads."""
from datetime import datetime, timezone


def capture_events(notes):
    seen=set()
    for note in notes:
        key=note.get('id','')
        if not key.startswith('t-') or key in seen or not note.get('createdAt'):
            continue
        if note.get('source') not in ('Barra do Mac','Captura rápida'):
            continue
        seen.add(key)
        yield dict(id='capture-'+key, entityId=key, projectId=note.get('projectId') or 'global',
                   kind='event', title=note['title'], detail=note['title'], source=note['source'],
                   provenance='local-sqlite', validFrom=note['createdAt'], recordedAt=note['createdAt'])


def triage(rows,deliveries,projects,saved,now=None):
    now=now or datetime.now(timezone.utc)
    allowed={p['id'] for p in projects if not p.get('private')}
    resolved=saved.get('resolvedAttention',{})
    # A new version has its own delivery ID. Do not inherit a previous deferral.
    for d in deliveries:
        if d.get('projectId') not in allowed or not d.get('favorite') or d.get('approved') or not d.get('path'):
            continue
        rows.append(dict(id='att-favorite-'+d['id'],kind='deliverable',projectId=d['projectId'],
            projectName=d['projectName'],title='Revisar favorito · '+d['title'],
            reason='Esta versão está nos favoritos e ainda não foi aprovada.',
            consequence='Você pode conferir a entrega antes de usá-la. Nenhum bloqueio foi identificado.',
            destination='entrega',deliveryId=d['id'],evidence=d['path'],createdAt=d['updatedAt']))
    for a in rows:
        status=resolved.get(a['id'])
        if status=='snoozed':
            until=saved.get('snoozedUntil',{}).get(a['id'])
            try:
                future=datetime.fromisoformat(until.replace('Z','+00:00'))>now
            except (AttributeError,TypeError,ValueError):
                future=False
            if future and a['kind'] in ('deliverable','agent-reply','hermes-rec'):
                a['snoozedUntil']=until
            else:
                status=None
        if status not in ('accepted','dismissed','snoozed'):
            status=None
        a.update(resolved=bool(status),resolution=status)
