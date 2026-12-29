/** O que mostrar na lista ao lado do mapa: conversas e tarefas pelo nome, não só pela contagem. */
import type { SessionRecord, TaskItem } from '@bordo/domain';

export interface Evento {
  id: string;
  /** Segundos desde 1970. */
  t: number;
  tipo: 'sessao' | 'concluida' | 'nova';
  titulo: string;
  sessao?: SessionRecord;
  tarefa?: TaskItem;
}
const seg = (iso: string | undefined): number => (iso ? Date.parse(iso) / 1000 : NaN);

/** O que aconteceu em cada projeto depois de `desde`, do mais novo para o mais antigo. */
export function eventosDesde(
  sessions: SessionRecord[],
  tasks: TaskItem[],
  desde: number,
): Map<string, Evento[]> {
  const m = new Map<string, Evento[]>();
  const poe = (p: string | null | undefined, e: Evento) => {
    if (!p || !(e.t > desde)) return;
    const l = m.get(p);
    if (l) l.push(e);
    else m.set(p, [e]);
  };
  for (const s of sessions)
    poe(s.projectId, { id: s.uid, t: seg(s.updatedAt), tipo: 'sessao', titulo: s.title, sessao: s });
  for (const x of tasks) {
    // aberta e concluída no mesmo período é um acontecimento só: a conclusão
    const feita = x.status === 'completed' && seg(x.updatedAt) > desde;
    poe(x.projectId, {
      id: x.id,
      t: seg(feita ? x.updatedAt : x.createdAt),
      tipo: feita ? 'concluida' : 'nova',
      titulo: x.title,
      tarefa: x,
    });
  }
  for (const l of m.values()) l.sort((a, b) => b.t - a.t);
  return m;
}

/** Tarefas abertas: prazo mais próximo primeiro; sem prazo, a mais antiga. */
export function abertasPorProjeto(tasks: TaskItem[]): Map<string, TaskItem[]> {
  const m = new Map<string, TaskItem[]>();
  for (const t of tasks) {
    if (t.status === 'completed' || !t.projectId) continue;
    const l = m.get(t.projectId);
    if (l) l.push(t);
    else m.set(t.projectId, [t]);
  }
  for (const l of m.values()) l.sort(porPrazo);
  return m;
}
export const porPrazo = (a: TaskItem, b: TaskItem): number =>
  (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.createdAt.localeCompare(b.createdAt);

/** "atrasada 3 dias", "vence hoje"; vazio sem prazo. */
export function prazoTxt(due: string | undefined, hoje: Date): string {
  if (!due) return '';
  const [y, m, d] = due.slice(0, 10).split('-').map(Number);
  const n = Math.round(
    (Date.UTC(y!, m! - 1, d!) - Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 86_400_000,
  );
  if (!Number.isFinite(n)) return '';
  if (n < 0) return `atrasada ${-n} ${n === -1 ? 'dia' : 'dias'}`;
  return n === 0 ? 'vence hoje' : n === 1 ? 'vence amanhã' : `vence em ${n} dias`;
}
