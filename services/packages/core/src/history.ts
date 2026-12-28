/**
 * Reconstrução do passado (`graph({ at })`): estado de projetos e tarefas em uma data, a partir do
 * que existe hoje + o histórico de eventos. Funções puras.
 *
 * Regra de ouro: um campo é lido do evento mais recente até `at` (`to`); se não houver, do `from` do
 * primeiro evento depois de `at`; se também não houver, vale o valor atual. Quando isso depende de
 * evento antigo sem de→para (anterior ao enriquecimento), o resultado é marcado como aproximado.
 */

import type { Project, Task } from './types';

export interface HistEvent {
  project_id: string | null;
  task_id: string | null;
  type: string;
  metadata: Record<string, unknown>;
  /** Epoch em ms. */
  t: number;
}

export interface Reconstructed {
  projects: Project[];
  tasks: Task[];
  /** `true` quando algum valor veio de fallback por falta de de→para em evento antigo. */
  approximate: boolean;
}

interface Change<T> {
  t: number;
  from?: T;
  to?: T;
}

/** Valor de um campo em `at`: ver a regra no cabeçalho. `exact` = não dependeu de adivinhação. */
export function valueAt<T>(
  changes: Array<Change<T>>,
  at: number,
  current: T,
): { value: T; exact: boolean } {
  const sorted = [...changes].sort((a, b) => a.t - b.t);
  let last: Change<T> | undefined;
  let firstAfter: Change<T> | undefined;
  for (const c of sorted) {
    if (c.t <= at) last = c;
    else if (!firstAfter) firstAfter = c;
  }
  if (last && 'to' in last && last.to !== undefined) return { value: last.to, exact: true };
  if (firstAfter && firstAfter.from !== undefined) return { value: firstAfter.from, exact: true };
  // sem evento utilizável: o valor atual só é confiável se nada mudou depois de `at`
  return { value: current, exact: !firstAfter && !last };
}

const asObj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const fromTo = <T>(v: unknown): { from?: T; to?: T } => {
  const o = asObj(v);
  return o ? { from: o.from as T | undefined, to: o.to as T | undefined } : {};
};

function group(events: HistEvent[], key: 'project_id' | 'task_id'): Map<string, HistEvent[]> {
  const m = new Map<string, HistEvent[]>();
  for (const e of events) {
    const id = e[key];
    if (id) m.set(id, [...(m.get(id) ?? []), e]);
  }
  return m;
}

/** Arquivado em `at`? Eventos de arquivar/desarquivar; sem eventos, vale `archived_at`. */
function archivedAt(
  events: HistEvent[],
  prefix: 'project' | 'task',
  archivedAtNow: string | null,
  at: number,
): boolean {
  const arch = events
    .filter((e) => e.type === `${prefix}.archived` || e.type === `${prefix}.unarchived`)
    .sort((a, b) => a.t - b.t);
  if (arch.length === 0) return archivedAtNow !== null && new Date(archivedAtNow).getTime() <= at;
  let state = false;
  for (const e of arch) {
    if (e.t > at) break;
    state = e.type === `${prefix}.archived`;
  }
  return state;
}

export function reconstruct(input: {
  projects: Project[];
  tasks: Task[];
  events: HistEvent[];
  at: Date;
  firstObserved?: ReadonlyMap<string, string>;
}): Reconstructed {
  const at = input.at.getTime();
  const byProject = group(input.events, 'project_id');
  const byTask = group(input.events, 'task_id');
  let approximate = false;
  const note = (exact: boolean): void => {
    if (!exact) approximate = true;
  };

  const projects: Project[] = [];
  const visibleProject = new Set<string>();
  for (const p of input.projects) {
    const registered = new Date(p.created_at).getTime();
    const observed = new Date(input.firstObserved?.get(p.id) ?? p.created_at).getTime();
    if (Math.min(registered, observed) > at) continue;
    // Uma observação prova existência, mas não o status/classificação vigente antes do cadastro.
    if (registered > at) approximate = true;
    const evs = byProject.get(p.id) ?? [];
    if (archivedAt(evs, 'project', p.archived_at, at)) continue;

    const statusChanges = evs
      .filter((e) => e.type === 'project.completed' || e.type === 'project.updated')
      .map((e) => {
        const ft = fromTo<string>(e.metadata.status);
        // evento antigo `project.completed` sem de→para: sabemos só o destino
        return {
          t: e.t,
          from: ft.from,
          to: ft.to ?? (e.type === 'project.completed' ? 'completed' : undefined),
        };
      })
      .filter((c) => c.from !== undefined || c.to !== undefined);
    let status = valueAt<string>(statusChanges, at, p.status);
    const earliest = [...statusChanges].sort((a, b) => a.t - b.t)[0];
    if (earliest && earliest.from === undefined && earliest.to === 'completed' && at < earliest.t) {
      // `project.completed` legado, sem de→para: antes dele o projeto não estava concluído
      status = { value: 'active', exact: false };
    }
    note(status.exact);

    const cls = evs.filter((e) => e.type === 'classification.updated');
    const tagChanges = cls.map((e) => ({
      t: e.t,
      to: Array.isArray(e.metadata.tags) ? (e.metadata.tags as string[]) : undefined,
      from: Array.isArray(asObj(e.metadata.previous)?.tags)
        ? (asObj(e.metadata.previous)!.tags as string[])
        : undefined,
    }));
    const tags = valueAt<string[]>(tagChanges, at, p.tags);
    note(tags.exact);
    const catChanges = cls.map((e) => ({
      t: e.t,
      to: e.metadata.category as string | null | undefined,
      from: asObj(e.metadata.previous)?.category as string | null | undefined,
    }));
    const category = valueAt<string | null>(catChanges, at, p.category);

    visibleProject.add(p.id);
    projects.push({
      ...p,
      status: status.value as Project['status'],
      tags: tags.value,
      category: category.value,
      archived_at: null,
    });
  }

  const tasks: Task[] = [];
  for (const t of input.tasks) {
    if (new Date(t.created_at).getTime() > at) continue;
    const evs = byTask.get(t.id) ?? [];
    if (archivedAt(evs, 'task', t.archived_at, at)) continue;

    const moves = evs
      .filter((e) => e.type === 'task.moved')
      .map((e) => ({
        t: e.t,
        from: (e.metadata.from_project_id ?? null) as string | null,
        to: (e.metadata.to_project_id ?? null) as string | null,
      }));
    const proj = valueAt<string | null>(moves, at, t.project_id);
    note(proj.exact);
    if (proj.value !== null && !visibleProject.has(proj.value)) continue;

    const statusChanges = evs
      .filter(
        (e) =>
          e.type === 'task.completed' || e.type === 'task.reopened' || e.type === 'task.updated',
      )
      .map((e) => {
        const ft = fromTo<string>(e.metadata.status);
        const to =
          ft.to ??
          (e.type === 'task.completed'
            ? 'completed'
            : e.type === 'task.reopened'
              ? 'open'
              : undefined);
        const from =
          ft.from ??
          (e.type === 'task.completed' && typeof e.metadata.from === 'string'
            ? e.metadata.from
            : undefined);
        return { t: e.t, from, to };
      })
      .filter((c) => c.from !== undefined || c.to !== undefined);
    let status = valueAt<string>(statusChanges, at, t.status);
    if (statusChanges.length === 0 && t.status !== 'open') {
      // sem eventos: concluída vale a partir de `completed_at`; "em andamento" não tem data conhecida
      if (t.status === 'completed' && t.completed_at)
        status = {
          value: new Date(t.completed_at).getTime() <= at ? 'completed' : 'open',
          exact: true,
        };
      else status = { value: 'open', exact: false };
    }
    note(status.exact);

    const dueChanges = evs
      .filter((e) => e.type === 'task.updated' && asObj(e.metadata.due_date))
      .map((e) => ({ t: e.t, ...fromTo<string | null>(e.metadata.due_date) }));
    const due = valueAt<string | null>(dueChanges, at, t.due_date);

    tasks.push({
      ...t,
      project_id: proj.value,
      status: status.value as Task['status'],
      due_date: due.value,
      completed_at: status.value === 'completed' ? t.completed_at : null,
      archived_at: null,
    });
  }
  return { projects, tasks, approximate };
}
