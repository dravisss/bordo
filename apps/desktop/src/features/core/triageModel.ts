import type { AttentionItem, TaskItem, MemoryFact } from '@bordo/domain';

export type Notice = AttentionItem & { snoozedUntil?: string; deliveryId?: string };
export const informational = (a: Notice) => ['deliverable','agent-reply','hermes-rec'].includes(a.kind);
export function tomorrow(now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() + 1);
  date.setHours(9, 0, 0, 0);
  return date.toISOString();
}
export function active(a: Notice, now = Date.now()) {
  return !a.resolved || (a.resolution === 'snoozed' &&
    (!informational(a) || !(Date.parse(a.snoozedUntil || '') > now)));
}
export function resolve(a: Notice, resolution?: Notice['resolution'], until?: string): Notice {
  if (resolution === 'snoozed' && (!informational(a) || !until || !(Date.parse(until) > Date.now()))) {
    throw Error('Só avisos informativos podem ser adiados para uma data futura.');
  }
  return {...a, resolved:!!resolution, resolution, snoozedUntil:resolution==='snoozed' ? until : undefined};
}
export function attentionPatch(rows: Notice[]) {
  const resolvedAttention:Record<string,string> = {};
  const snoozedUntil:Record<string,string> = {};
  for (const a of rows) {
    if (active(a) || !a.resolution) continue;
    resolvedAttention[a.id] = a.resolution;
    if (a.resolution==='snoozed' && a.snoozedUntil) snoozedUntil[a.id]=a.snoozedUntil;
  }
  return {resolvedAttention,snoozedUntil};
}
export function captureEvent(t:TaskItem):MemoryFact {
  return {id:'capture-'+t.id, entityId:t.id, projectId:t.projectId || 'global',
    kind:'event', title:t.title, detail:t.title, source:t.source || 'Captura rápida',
    provenance:'local-sqlite', validFrom:t.createdAt,recordedAt:t.createdAt};
}
export function organize(t: TaskItem, projectId:string, promote:boolean) {
  if (!t.id.startsWith('t-') || !['Barra do Mac','Captura rápida'].includes(t.source || '') ||
      (t.projectId && t.projectId!==projectId)) throw Error('A captura não está disponível ou já foi vinculada a outro projeto.');
  if (t.projectId===projectId && (!promote || t.tags.includes('tarefa-local'))) return t;
  return {...t,projectId,updatedAt:new Date().toISOString(),
    tags:promote ? [...new Set([...t.tags,'tarefa-local'])] : t.tags};
}
