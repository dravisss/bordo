import { dayString, parseDay } from './original/time';

export interface ImpactEdge {
  source: string;
  target: string;
  origin: string;
  type: string;
  evidence?: string[];
}
export interface ImpactPath {
  ids: string[];
  cycle: boolean;
  truncated: boolean;
  evidence: string[];
}
export function impactPaths(entity: string, edges: ImpactEdge[], allowed: ReadonlySet<string>) {
  const outgoing = new Map<string, ImpactEdge[]>();
  const inferred = new Set<string>();
  for (const e of edges) {
    if (!allowed.has(e.source) || !allowed.has(e.target)) continue;
    if (e.origin !== 'declared') {
      if (e.source === entity || e.target === entity) inferred.add(e.source === entity ? e.target : e.source);
      continue;
    }
    if (e.type !== 'blocks' && e.type !== 'depends_on') continue;
    const edge = e.type === 'depends_on' ? { ...e, source: e.target, target: e.source } : e;
    const list = outgoing.get(edge.source) ?? [];
    if (!list.some((x) => x.target === edge.target)) list.push(edge);
    outgoing.set(edge.source, list);
  }
  const paths: ImpactPath[] = [];
  let clipped = false;
  function visit(ids: string[], evidence: string[]) {
    if (paths.length >= 12) {
      clipped = true;
      return;
    }
    const children = outgoing.get(ids[ids.length - 1]!) ?? [];
    if (!children.length || ids.length >= 9) {
      if (ids.length > 1) paths.push({ ids, evidence, cycle: false, truncated: !!children.length });
      return;
    }
    for (const child of children) {
      if (paths.length >= 12) {
        clipped = true;
        break;
      }
      const next = [...ids, child.target],
        notes = [...evidence, child.evidence?.[0] ?? ''];
      if (ids.includes(child.target))
        paths.push({ ids: next, evidence: notes, cycle: true, truncated: false });
      else visit(next, notes);
    }
  }
  if (allowed.has(entity)) visit([entity], []);
  return { paths, inferred: [...inferred].slice(0, 6), signals: [...inferred], clipped };
}
export type ImpactResult = ReturnType<typeof impactPaths>;

/** Impacto de um item e do que está dentro dele: um projeto também bloqueia pelas próprias tarefas. */
export function impactOf(
  entity: string,
  inside: string[],
  edges: ImpactEdge[],
  allowed: ReadonlySet<string>,
): ImpactResult {
  const own = new Set([entity, ...inside]);
  const all = [...own].map((id) => impactPaths(id, edges, allowed));
  const key = (p: ImpactPath) => '\n' + p.ids.join('\n');
  const found = all.flatMap((r) => r.paths);
  // a cadeia que começa no meio de outra já está contada nela
  const paths = found.filter((p) => !found.some((q) => q !== p && q.ids.length > p.ids.length && key(q).endsWith(key(p))));
  const signals = [...new Set(all.flatMap((r) => r.signals))].filter((id) => !own.has(id));
  return {
    paths: paths.slice(0, 12),
    inferred: signals.slice(0, 6),
    signals,
    clipped: paths.length > 12 || all.some((r) => r.clipped),
  };
}

export function impactReport(result: ReturnType<typeof impactPaths>, name: (id: string) => string) {
  return [
    ...result.paths.map(
      (p) =>
        p.ids.map(name).join(' → ') +
        (p.cycle ? ' · ciclo interrompido' : p.truncated ? ' · limite de profundidade' : ''),
    ),
    ...(!result.paths.length ? ['Nenhum bloqueio declarado neste recorte.'] : []),
    ...(result.clipped ? ['Há outras cadeias fora desta amostra.'] : []),
    ...(result.inferred.length
      ? ['Sinais sem bloqueio comprovado · ' + result.inferred.map(name).join(', ')]
      : []),
  ].join('\n');
}

export function atlasDay(value: unknown): string | null {
  if (value === undefined || value === 'today') return null;
  if (typeof value !== 'string') throw Error('Escolha uma data válida até hoje.');
  const date = parseDay(value);
  if (!date || dayString(date) !== value || value > dayString(new Date()))
    throw Error('Escolha uma data válida até hoje.');
  return value === dayString(new Date()) ? null : value;
}

export type AtlasComparison = { id:string; at:string|null; text:string };
type Selection = { comparison?: AtlasComparison; id: string; at: string | null; allowed: string[]; impact: boolean;
  /** Vários projetos de uma vez, ou um território; os dois só existem nas vilas. */
  group?: string[]; territory?: string; vilas?: boolean };
let pending: Selection | undefined;
let listener: ((selection: Selection) => void) | undefined;
let activeDay: string | null = null;
export const isAtlasHistorical = () => activeDay !== null;
export function markAtlasDay(day: string | null) {
  activeDay = day;
}
export function focusAtlas(selection: Selection) {
  activeDay = selection.at;
  if (listener) listener(selection);
  else pending = selection;
}
export function observeAtlas(notify: (selection: Selection) => void) {
  listener = notify;
  if (pending) {
    const next = pending;
    pending = undefined;
    notify(next);
  }
  return () => {
    if (listener === notify) listener = undefined;
  };
}

export function relationsChanged() {
  window.dispatchEvent(new Event('bordo:relations-updated'));
}
export function observeRelations(notify:()=>void) {
  window.addEventListener('bordo:relations-updated', notify);
  return ()=>window.removeEventListener('bordo:relations-updated',notify);
}
