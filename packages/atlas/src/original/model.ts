/** Regras puras sobre o grafo do Atlas: filtros, estado, ranking e o "briefing" (leituras derivadas). */

import type { GraphConstellation, GraphEdge, GraphNode, GraphResult } from './types';

import type { AtlasState } from './state';

export const STALLED_DAYS = 30;
export const NEW_DAYS = 14;

export interface GraphIndex {
  nodes: Map<string, GraphNode>;
  edges: Map<string, GraphEdge>;
  constellations: Map<string, GraphConstellation>;
  /** Projetos (nós `project`), na ordem recebida. */
  projects: GraphNode[];
  tasks: GraphNode[];
}

export function indexGraph(g: GraphResult): GraphIndex {
  return {
    nodes: new Map(g.nodes.map((n) => [n.id, n])),
    edges: new Map(g.edges.map((e) => [e.id, e])),
    constellations: new Map(g.constellations.map((c) => [c.tag, c])),
    projects: g.nodes.filter((n) => n.type === 'project'),
    tasks: g.nodes.filter((n) => n.type === 'task'),
  };
}

const DAY_MS = 86_400_000;
/** Cadastro e observação são fatos diferentes; a presença começa no mais antigo disponível. */
export const knownSince = (n: GraphNode): string =>
  n.first_observed_at && n.first_observed_at < n.created_at ? n.first_observed_at : n.created_at;
const recentlyKnown = (n: GraphNode, now: Date, days: number): boolean => {
  const since = knownSince(n);
  return new Date(since).getTime() <= now.getTime() && daysSince(since, now) <= days;
};

export const daysSince = (iso: string, now: Date): number =>
  Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY_MS));

export type Tone = 'active' | 'stale' | 'paused' | 'done' | 'late';

/** Estado legível de um projeto: concluído, pausado, parado (sem movimento há 30+ dias) ou ativo. */
export function projectStatus(n: GraphNode): { label: string; tone: Tone } {
  if (n.status === 'completed') return { label: 'concluído', tone: 'done' };
  if (n.status === 'paused') return { label: 'pausado', tone: 'paused' };
  const quiet = n.signals?.quiet_days ?? 0;
  if (quiet > STALLED_DAYS) return { label: `parado há ${quiet} dias`, tone: 'stale' };
  return { label: 'ativo', tone: 'active' };
}

export interface Filters {
  status: AtlasState['status'];
  shortcut: AtlasState['shortcut'];
  tag: string;
  /** Janela de mudança em dias: define o que é "novo". Padrão: 14. */
  windowDays?: number;
}
export const hasFilters = (f: Filters): boolean =>
  f.status !== 'all' || f.shortcut !== null || f.tag !== '';

export function matchesProject(n: GraphNode, f: Filters, now: Date): boolean {
  if (f.status !== 'all' && n.status !== f.status) return false;
  if (f.tag && !n.tags.includes(f.tag)) return false;
  const s = n.signals;
  switch (f.shortcut) {
    case 'late':
      return (s?.late ?? 0) > 0;
    case 'doing':
      return (s?.doing ?? 0) > 0;
    case 'stalled':
      return n.status === 'active' && (s?.quiet_days ?? 0) > STALLED_DAYS;
    case 'new':
      return recentlyKnown(n, now, f.windowDays ?? NEW_DAYS);
    default:
      return true;
  }
}

export function matchesTask(
  t: GraphNode,
  parent: GraphNode | undefined,
  f: Filters,
  now: Date,
): boolean {
  if (parent) return matchesProject(parent, f, now);
  // tarefa solta: sem projeto, não tem tag nem estado de projeto
  if (f.tag) return false;
  if (f.status === 'paused' || f.status === 'completed') return false;
  switch (f.shortcut) {
    case 'late':
      return t.late;
    case 'doing':
      return t.status === 'doing';
    case 'stalled':
      return false;
    case 'new':
      return recentlyKnown(t, now, f.windowDays ?? NEW_DAYS);
    default:
      return true;
  }
}

export function matches(n: GraphNode, idx: GraphIndex, f: Filters, now: Date): boolean {
  return n.type === 'project'
    ? matchesProject(n, f, now)
    : matchesTask(n, n.project_id ? idx.nodes.get(n.project_id) : undefined, f, now);
}

/** Relevância estrutural: conexões, tarefas e movimento recente (mais alto = mais importante no mapa). */
export function rank(n: GraphNode, idx: GraphIndex, degree: Map<string, number>): number {
  if (n.type === 'task') return 1;
  const s = n.signals;
  const tasks = s ? s.open + s.doing : 0;
  return (
    (degree.get(n.id) ?? 0) * 2 +
    tasks +
    (s && s.quiet_days <= 7 ? 2 : 0) +
    3 +
    (idx.nodes.has(n.id) ? 0 : 0)
  );
}

export function degrees(g: GraphResult): Map<string, number> {
  const d = new Map<string, number>();
  for (const e of g.edges) {
    d.set(e.source, (d.get(e.source) ?? 0) + 1);
    d.set(e.target, (d.get(e.target) ?? 0) + 1);
  }
  return d;
}

export interface Briefing {
  activeProjects: number;
  constellations: number;
  lateTasks: GraphNode[];
  doingTasks: GraphNode[];
  /** Projeto que pertence a mais de uma constelação, o mais conectado. */
  bridge: { project: GraphNode; a: GraphConstellation; b: GraphConstellation } | null;
  /** Constelação declarada mais tempo parada (acima do limite). */
  dormant: GraphConstellation | null;
  newProjects: GraphNode[];
}

/** Leituras derivadas dos dados reais (nada escrito à mão): o que pede atenção e o que o mapa mostra. */
export function briefing(g: GraphResult, now: Date, windowDays: number = NEW_DAYS): Briefing {
  const idx = indexGraph(g);
  const deg = degrees(g);
  const open = idx.tasks.filter((t) => t.status !== 'completed');
  const bridges = idx.projects
    .filter((p) => p.constellations.length > 1)
    .sort((a, b) => (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0) || (a.id < b.id ? -1 : 1));
  let bridge: Briefing['bridge'] = null;
  const top = bridges[0];
  if (top) {
    const a = idx.constellations.get(top.constellations[0]!);
    const b = idx.constellations.get(top.constellations[1]!);
    if (a && b) bridge = { project: top, a, b };
  }
  const dormant =
    g.constellations
      .filter((c) => c.state === 'declared' && c.stats.quiet_days > STALLED_DAYS)
      .sort((a, b) => b.stats.quiet_days - a.stats.quiet_days)[0] ?? null;
  return {
    activeProjects: idx.projects.filter((p) => p.status === 'active').length,
    constellations: g.constellations.length,
    lateTasks: open.filter((t) => t.late),
    doingTasks: open.filter((t) => t.status === 'doing'),
    bridge,
    dormant,
    newProjects: idx.projects.filter((p) => recentlyKnown(p, now, windowDays)),
  };
}

/** Nós do entorno de `id` (vizinhos por aresta + tarefas do projeto). */
export function neighborIds(g: GraphResult, id: string): Set<string> {
  const s = new Set<string>([id]);
  for (const e of g.edges) {
    if (e.source === id) s.add(e.target);
    if (e.target === id) s.add(e.source);
  }
  for (const n of g.nodes) {
    if (n.type === 'task' && n.project_id === id) s.add(n.id);
    if (n.id === id && n.type === 'task' && n.project_id) s.add(n.project_id);
  }
  return s;
}

/** Tags que viram opções de filtro (as de constelações exibidas e as demais, em ordem alfabética). */
export function allTags(g: GraphResult): string[] {
  return [...new Set(g.nodes.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** A perspectiva do mapa nunca substitui a categoria nem duplica registros. */
export function focusMembers(g: GraphResult, focus: string | null): Set<string> | null {
  if (!focus) return null;
  if (focus === '_loose')
    return new Set(g.nodes.filter((n) => n.type === 'task' && !n.project_id).map((n) => n.id));
  return new Set(
    g.constellations.find((c) => c.tag === focus)?.members ??
      g.groups.find((c) => c.key === focus)?.members ??
      [],
  );
}

export function declaredBlockers(g: GraphResult, id: string): GraphEdge[] {
  return g.edges.filter((e) => e.origin === 'declared' && e.type === 'blocks' && e.target === id);
}

export function taskState(t: GraphNode, g: GraphResult): string {
  if (t.status === 'completed') return 'concluída';
  if (declaredBlockers(g, t.id).length) return 'bloqueada · impedimento declarado';
  return t.status === 'doing' ? 'em andamento' : 'aberta';
}

export interface ProjectEntry {
  project: GraphNode;
  tasks: GraphNode[];
}
export interface CategoryEntry {
  name: string;
  projects: ProjectEntry[];
}

/** Índice exaustivo: busca de tarefa conserva seu projeto e sua casa principal. */
export function categoryIndex(
  g: GraphResult,
  f: Filters,
  hits: Set<string> | null,
  focus: string | null,
): { categories: CategoryEntry[]; loose: GraphNode[] } {
  const idx = indexGraph(g);
  const now = new Date(g.meta.generated_at);
  const members = focusMembers(g, focus);
  const categories = new Map<string, ProjectEntry[]>();
  for (const project of idx.projects) {
    if (members && !members.has(project.id)) continue;
    if (!matchesProject(project, f, now)) continue;
    const tasks = idx.tasks.filter((t) => t.project_id === project.id);
    if (hits && !hits.has(project.id) && !tasks.some((t) => hits.has(t.id))) continue;
    const name = project.category || 'Sem categoria';
    const entries = categories.get(name) ?? [];
    entries.push({
      project,
      tasks: hits && !hits.has(project.id) ? tasks.filter((t) => hits.has(t.id)) : tasks,
    });
    categories.set(name, entries);
  }
  return {
    categories: [...categories]
      .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
      .map(([name, projects]) => ({ name, projects })),
    loose: idx.tasks.filter(
      (t) =>
        !t.project_id &&
        (!members || members.has(t.id)) &&
        matchesTask(t, undefined, f, now) &&
        (!hits || hits.has(t.id)),
    ),
  };
}

/** "Outros" é resíduo do layout, não evidência de categoria ausente. */
export function otherReason(p: GraphNode): string {
  return p.category
    ? `Categoria ${p.category}; poucos projetos restantes formam esta ilha. Sem constelação principal.`
    : 'Sem categoria e sem constelação principal. Pode permanecer assim até haver contexto.';
}

/** "hoje", "ontem", "há 5 d", "há 2 m": distância legível desde um instante. */
export function agoLabel(iso: string | null, now: Date): string {
  if (!iso) return '—';
  const d = daysSince(iso, now);
  if (d < 1) return 'hoje';
  if (d === 1) return 'ontem';
  return d < 30 ? `há ${d} d` : `há ${Math.round(d / 30)} m`;
}
