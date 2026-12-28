import { useBordoStore, persistTriage } from '../../store/useBordoStore';
import { active, attentionPatch, captureEvent, informational, organize, resolve, tomorrow } from './triageModel';

const previews = new Map<string,{until:string;expires:number}>();
export async function executeTriageAction(
  {op,args}: {op:string;args:Record<string,unknown>}, scope:string[],
):Promise<string> {
  const store=useBordoStore.getState();
  const data=store.dataset;
  const allowed=(id:unknown)=>data.projects.some(p=>p.id===id && !p.private && (!scope.length || scope.includes(p.id)));
  if (op==='linkCapture' || op==='promoteCapture') {
    const t=data.tasks.find(x=>x.id===args.captureId);
    const pid=args.projectId;
    if (!t || typeof pid!=='string' || !allowed(pid) || (!t.projectId && scope.length))
      throw Error('Vincule uma nota sem projeto no escopo Todos e confira o destino.');
    const next=organize(t,pid,op==='promoteCapture');
    if (next===t) return 'O vínculo já existe · '+t.id;
    const event=captureEvent(next);
    const localTasks=data.tasks.filter(x=>!x.id.startsWith('api-task-')).map(x=>x.id===t.id ? next : x);
    await persistTriage({localTasks});
    useBordoStore.setState(s=>({dataset:{...s.dataset,
      tasks:s.dataset.tasks.map(x=>x.id===t.id?next:x),
      memoryFacts:[event,...s.dataset.memoryFacts.filter(x=>x.id!==event.id)]}}));
    return (op==='promoteCapture'?'Tarefa local':'Captura vinculada')+' · '+t.id+' · Origem preservada em '+next.source;
  }
  if (op!=='attention_preview' && op!=='attention_snooze') throw Error('Ação de triagem desconhecida.');
  const ids=args.attentionIds;
  if (!Array.isArray(ids) || !ids.length || ids.length>100 || ids.some(v=>typeof v!=='string') || ids.length!==new Set(ids).size)
    throw Error('Selecione de 1 a 100 avisos distintos.');
  const notices=data.attention.filter(a=>ids.includes(a.id) && active(a) && informational(a) && allowed(a.projectId));
  if (notices.length!==ids.length) throw Error('A fila mudou ou contém riscos. Refaça a prévia só com avisos informativos.');
  const tz=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const until=tomorrow();
  const key=JSON.stringify([[...scope].sort(),tz,notices.map(x=>[x.id,x.projectId,x.kind,x.title,x.evidence,x.createdAt]).sort()]);
  const stamp=new Date(until).toLocaleString('pt-BR')+' · '+tz;
  if (op==='attention_preview') {
    previews.clear();
    previews.set(key,{until,expires:Date.now()+600000});
    return 'Prévia · até '+stamp+'\n'+notices.map(x=>x.projectName+' · '+x.title).join('\n')+'\nRiscos e novos avisos continuam visíveis.';
  }
  const last=previews.get(key);
  if (!last || last.expires<Date.now() || last.until!==until) throw Error('Confira a prévia do mesmo conjunto antes de adiar.');
  previews.delete(key);
  const updated=data.attention.map(a=>ids.includes(a.id)?resolve(a,'snoozed',until):a);
  await persistTriage(attentionPatch(updated));
  useBordoStore.setState(s=>({dataset:{...s.dataset,
    attention:s.dataset.attention.map(a=>ids.includes(a.id) && informational(a)?resolve(a,'snoozed',until):a)}}));
  return notices.length+' aviso(s) até '+stamp+' · Desfaça em Atenção, no histórico.';
}
