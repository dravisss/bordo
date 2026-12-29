/**
 * Projeção do Atlas: transforma projetos, tarefas, relações e atividade em nós, arestas e
 * constelações. Funções puras (sem I/O): a leitura do banco fica em `atlas.ts`.
 *
 * Fato x sinal: arestas `declared` vêm de relações gravadas; arestas `derived` são sinais calculados
 * dos dados (tags em comum, mesmo cliente, co-atividade) e nunca viram fato sem declaração.
 */

import type {
  ConstellationRecord,
  GraphConstellation,
  GraphEdge,
  GraphGroup,
  GraphNode,
  GraphOptions,
  GraphResult,
  Project,
  ProjectSignals,
  Relation,
  Task,
} from './types';

const DAY_MS = 86_400_000;
const CO_ACTIVITY_WINDOW_MS = 2 * DAY_MS;
const CO_ACTIVITY_MIN = 2;
const SUGGEST_MIN_MEMBERS = 3;
const MIN_MEMBERS = 2;
const SUGGEST_MAX_SHARE = 0.35;

export interface Point {
  x: number;
  y: number;
}

/** Evento reduzido ao que a projeção precisa (últimos meses, só com agente). */
export interface ActivityEvent {
  project_id: string;
  agent: string;
  /** Epoch em ms. */
  t: number;
}

export interface GraphInput {
  projects: Project[];
  tasks: Task[];
  relations: Relation[];
  constellations: ConstellationRecord[];
  /** Último evento de cada projeto (ISO). */
  last_activity: Map<string, string>;
  recent_events: ActivityEvent[];
  positions: Map<string, Point>;
  /** Momento da leitura (para `quiet_days`) e data de referência dos prazos (`YYYY-MM-DD`). */
  now: Date;
  today: string;
  /** Território escolhido, por projeto. */
  territories?: ReadonlyMap<string, string>;
  options?: GraphOptions;
  /** Reconstrução histórica (preenche `meta.at/approximate`). */
  history?: { at: Date; approximate: boolean };
}

export interface BuiltGraph extends GraphResult {
  /** Posições de projetos que ainda não estavam persistidas (o chamador as grava). */
  new_positions: Array<{ id: string } & Point>;
}

// ---------------------------------------------------------------------------
// utilidades determinísticas
// ---------------------------------------------------------------------------

/** FNV-1a 32 bits → [0, 1). Mesma entrada, mesma saída, em qualquer máquina. */
export function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

// ---------------------------------------------------------------------------
// sinais por projeto
// ---------------------------------------------------------------------------

export function computeSignals(
  project: Project,
  tasks: Task[],
  lastActivity: string | undefined,
  now: Date,
  today: string,
): ProjectSignals {
  let open = 0;
  let doing = 0;
  let done = 0;
  let late = 0;
  let nextDue: string | null = null;
  for (const t of tasks) {
    if (t.status === 'completed') {
      done++;
      continue;
    }
    if (t.status === 'doing') doing++;
    else open++;
    if (t.due_date) {
      if (t.due_date < today) late++;
      if (nextDue === null || t.due_date < nextDue) nextDue = t.due_date;
    }
  }
  const last = lastActivity ?? project.created_at;
  const quiet = Math.max(0, Math.floor((now.getTime() - new Date(last).getTime()) / DAY_MS));
  return {
    open,
    doing,
    done,
    late,
    quiet_days: quiet,
    last_activity: lastActivity ?? null,
    next_due: nextDue,
  };
}

// ---------------------------------------------------------------------------
// relações derivadas (sinais)
// ---------------------------------------------------------------------------

interface DerivedPair {
  a: string;
  b: string;
  kinds: string[];
  evidence: string[];
  weight: number;
  created_at: string;
}

function coActivityCount(a: number[], b: number[]): number {
  // quantos eventos de `a` têm algum evento de `b` (mesmo agente) a até 48h de distância
  let n = 0;
  let j = 0;
  for (const t of a) {
    while (j < b.length && b[j]! < t - CO_ACTIVITY_WINDOW_MS) j++;
    if (j < b.length && b[j]! <= t + CO_ACTIVITY_WINDOW_MS) n++;
  }
  return n;
}

export function deriveRelations(
  projects: Project[],
  recent: ActivityEvent[],
  skip: Set<string>,
): DerivedPair[] {
  const byProject = new Map<string, Map<string, number[]>>(); // projeto → agente → tempos
  for (const e of recent) {
    const agents = byProject.get(e.project_id) ?? new Map<string, number[]>();
    const list = agents.get(e.agent) ?? [];
    list.push(e.t);
    agents.set(e.agent, list);
    byProject.set(e.project_id, agents);
  }
  for (const agents of byProject.values()) for (const l of agents.values()) l.sort((x, y) => x - y);

  const sorted = [...projects].sort((p, q) => (p.id < q.id ? -1 : 1));
  const out: DerivedPair[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]!;
      const b = sorted[j]!;
      if (skip.has(pairKey(a.id, b.id))) continue;
      const kinds: string[] = [];
      const evidence: string[] = [];
      let weight = 0;

      const common = a.tags.filter((t) => b.tags.includes(t));
      if (common.length >= 2) {
        kinds.push('shares_tags');
        evidence.push(`Tags em comum: ${common.map((t) => `#${t}`).join(', ')}`);
        weight += common.length;
      }
      const ca =
        typeof a.metadata.client === 'string' ? a.metadata.client.trim().toLowerCase() : '';
      const cb =
        typeof b.metadata.client === 'string' ? b.metadata.client.trim().toLowerCase() : '';
      if (ca !== '' && ca === cb) {
        kinds.push('same_client');
        evidence.push(`Mesmo cliente: ${String(a.metadata.client).trim()}`);
        weight += 1;
      }
      const ea = byProject.get(a.id);
      const eb = byProject.get(b.id);
      if (ea && eb) {
        let co = 0;
        for (const [agent, ta] of ea) {
          const tb = eb.get(agent);
          if (tb) co += coActivityCount(ta, tb);
        }
        if (co >= CO_ACTIVITY_MIN) {
          kinds.push('co_activity');
          evidence.push(`${co} registros no mesmo período pelo mesmo agente`);
          weight += 1;
        }
      }
      // Co-atividade sozinha é ruído (numa base densa tudo co-ocorre): ela só reforça uma relação
      // que já tem outro motivo (tags em comum ou mesmo cliente).
      if (kinds.some((k) => k !== 'co_activity')) {
        out.push({
          a: a.id,
          b: b.id,
          kinds,
          evidence,
          weight,
          created_at: a.created_at > b.created_at ? a.created_at : b.created_at,
        });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// constelações (tags compartilhadas)
// ---------------------------------------------------------------------------

export function deriveConstellations(
  projects: Project[],
  records: ConstellationRecord[],
  signals: Map<string, ProjectSignals>,
): GraphConstellation[] {
  const byTag = new Map<string, string[]>();
  for (const p of projects) for (const t of p.tags) byTag.set(t, [...(byTag.get(t) ?? []), p.id]);
  const rec = new Map(records.map((r) => [r.tag, r]));
  const out: GraphConstellation[] = [];
  for (const [tag, ids] of [...byTag].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    if (ids.length < MIN_MEMBERS) continue;
    const r = rec.get(tag);
    if (r?.state === 'rejected') continue;
    if (!r && ids.length < SUGGEST_MIN_MEMBERS) continue;
    // tag presente em boa parte dos projetos não separa nada: não é sugerida (declarada, continua valendo)
    if (!r && projects.length >= 10 && ids.length > projects.length * SUGGEST_MAX_SHARE) continue;
    const members = [...ids].sort();
    let doing = 0;
    let late = 0;
    let quiet = Infinity;
    for (const id of members) {
      const s = signals.get(id);
      if (!s) continue;
      doing += s.doing;
      late += s.late;
      quiet = Math.min(quiet, s.quiet_days);
    }
    out.push({
      tag,
      name: r?.name ?? tag,
      state: r ? 'declared' : 'suggested',
      members,
      stats: {
        projects: members.length,
        doing,
        late,
        quiet_days: Number.isFinite(quiet) ? quiet : 0,
      },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// ilhas (partição dos projetos) e layout determinístico e incremental
// ---------------------------------------------------------------------------

export const OTHER_GROUP = '~outros';
const MIN_CATEGORY_GROUP = 3;

/**
 * Ilha principal de cada projeto: a MAIOR constelação declarada que o contém (os domínios grandes
 * formam as ilhas; as constelações pequenas e transversais viram pontes entre elas); sem ela, a
 * categoria (se tiver 3+ projetos); senão "outros". Sem nenhuma constelação declarada, as sugeridas
 * fazem o papel das declaradas. Constelações sobrepõem; ilhas não.
 */
export function assignGroups(
  projects: Project[],
  constellations: GraphConstellation[],
  signals: Map<string, ProjectSignals>,
  /** Território escolhido pela pessoa; vale mais que a regra automática e não mexe nas tags. */
  chosen: ReadonlyMap<string, string> = new Map(),
): { groups: GraphGroup[]; of: Map<string, string> } {
  const declared = constellations.filter((c) => c.state === 'declared');
  const usable = declared.length > 0 ? declared : constellations;
  const bySize = [...usable].sort(
    (a, b) => b.members.length - a.members.length || (a.tag < b.tag ? -1 : 1),
  );
  const of = new Map<string, string>();
  const names = new Map<string, { kind: GraphGroup['kind']; name: string }>();
  // 1) constelação principal; 2) categoria, contando só quem sobrou (senão nascem ilhas de 1 projeto)
  const leftover: Project[] = [];
  for (const p of projects) {
    const pick = chosen.get(p.id);
    if (pick?.startsWith('cat:') && pick.length > 4) {
      of.set(p.id, pick);
      names.set(pick, { kind: 'category', name: pick.slice(4) });
      continue;
    }
    if (pick === OTHER_GROUP) {
      of.set(p.id, OTHER_GROUP);
      names.set(OTHER_GROUP, { kind: 'other', name: 'Outros' });
      continue;
    }
    // uma constelação que deixou de existir volta à regra automática
    const c = bySize.find((x) => x.tag === pick) ?? bySize.find((x) => x.members.includes(p.id));
    if (c) {
      of.set(p.id, c.tag);
      names.set(c.tag, { kind: 'constellation', name: c.name });
    } else leftover.push(p);
  }
  const catCount = new Map<string, number>();
  for (const p of leftover)
    if (p.category) catCount.set(p.category, (catCount.get(p.category) ?? 0) + 1);
  for (const p of leftover) {
    if (p.category && (catCount.get(p.category) ?? 0) >= MIN_CATEGORY_GROUP) {
      const key = `cat:${p.category}`;
      of.set(p.id, key);
      names.set(key, { kind: 'category', name: p.category });
    } else {
      of.set(p.id, OTHER_GROUP);
      names.set(OTHER_GROUP, { kind: 'other', name: 'Outros' });
    }
  }
  const byId = new Map(projects.map((p) => [p.id, p]));
  const groups: GraphGroup[] = [];
  for (const [key, meta] of names) {
    const members = projects
      .filter((p) => of.get(p.id) === key)
      .map((p) => p.id)
      .sort();
    const sig = (id: string): ProjectSignals | undefined => signals.get(id);
    const alive = members
      .filter((id) => byId.get(id)?.status === 'active')
      .sort(
        (a, b) => (sig(a)?.quiet_days ?? 1e9) - (sig(b)?.quiet_days ?? 1e9) || (a < b ? -1 : 1),
      );
    groups.push({
      key,
      kind: meta.kind,
      name: meta.name,
      members,
      top: alive.slice(0, 3),
      stats: {
        projects: members.length,
        active: members.filter((id) => byId.get(id)?.status === 'active').length,
        paused: members.filter((id) => byId.get(id)?.status === 'paused').length,
        doing: members.reduce((s, id) => s + (sig(id)?.doing ?? 0), 0),
        late: members.reduce((s, id) => s + (sig(id)?.late ?? 0), 0),
        quiet_days: members.length ? Math.min(...members.map((id) => sig(id)?.quiet_days ?? 0)) : 0,
      },
    });
  }
  // constelações primeiro (maiores antes), depois categorias, por fim "outros"
  const rank = (g: GraphGroup): number =>
    g.kind === 'constellation' ? 0 : g.kind === 'category' ? 1 : 2;
  groups.sort(
    (a, b) => rank(a) - rank(b) || b.members.length - a.members.length || (a.key < b.key ? -1 : 1),
  );
  return { groups, of };
}

const CX = 500;
const CY = 320;
/** Distância entre vizinhos de uma ilha (mundo). Rótulos ficam legíveis ao aproximar. */
const SPACING = 40;
const MIN_D = 70;
/** Folga entre ilhas (mundo): cabe o título e o resumo de cada uma entre vizinhas. */
const ISLAND_GAP = 150;

const islandRadius = (n: number): number => SPACING * Math.sqrt(Math.max(1, n)) + 44;
const GOLDEN = 2.399963229728653;

/** i-ésimo ponto de uma espiral de girassol em torno de `c` (vizinhos ≈ 1,9·SPACING de distância). */
const sunflower = (c: Point, i: number, phase: number): Point => {
  const r = SPACING * Math.sqrt(i + 0.5);
  const a = i * GOLDEN + phase;
  return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
};

interface LayoutArgs {
  ids: string[];
  existing: Map<string, Point>;
  /** Ilhas: só os projetos de `members` são posicionados; a ordem de `members` define a posição (mais vivos no centro). */
  groups: Array<{ key: string; members: string[] }>;
}

/**
 * Posiciona só projetos sem posição. Cada ilha é um círculo (centro de uma espiral de girassol),
 * ilhas novas são empacotadas sem sobrepor as existentes; projeto novo numa ilha existente entra ao
 * redor do centróide dela. Nunca move o que já tem posição (memória espacial). Determinístico.
 */
export function layoutProjects({ ids, existing, groups }: LayoutArgs): Map<string, Point> {
  const placed = new Map<string, Point>();
  for (const id of ids) {
    const p = existing.get(id);
    if (p) placed.set(id, p);
  }
  const todoSet = new Set(ids.filter((id) => !placed.has(id)));
  if (todoSet.size === 0) return new Map();

  const mine = new Map<string, Point>();
  // obstáculos: ilhas que já têm gente posicionada (centróide + raio que cobre os membros)
  const obstacles: Array<{ c: Point; r: number }> = [];
  const anchors = new Map<string, { c: Point; start: number }>();
  const pending: Array<{ key: string; todo: string[] }> = [];
  for (const g of groups) {
    const have = g.members.filter((m) => placed.has(m)).map((m) => placed.get(m)!);
    const todo = g.members.filter((m) => todoSet.has(m));
    if (have.length > 0) {
      const c = {
        x: have.reduce((s, p) => s + p.x, 0) / have.length,
        y: have.reduce((s, p) => s + p.y, 0) / have.length,
      };
      const r = Math.max(
        islandRadius(g.members.length),
        ...have.map((p) => Math.hypot(p.x - c.x, p.y - c.y) + 36),
      );
      obstacles.push({ c, r });
      if (todo.length > 0) anchors.set(g.key, { c, start: have.length });
    } else if (todo.length > 0) {
      pending.push({ key: g.key, todo });
    }
  }
  // ilhas novas: maiores primeiro, em espiral a partir do centro do que já existe
  pending.sort((a, b) => b.todo.length - a.todo.length || (a.key < b.key ? -1 : 1));
  const origin =
    obstacles.length > 0
      ? {
          x: obstacles.reduce((s, o) => s + o.c.x, 0) / obstacles.length,
          y: obstacles.reduce((s, o) => s + o.c.y, 0) / obstacles.length,
        }
      : { x: CX, y: CY };
  for (const g of pending) {
    const r = islandRadius(g.todo.length);
    const phase = hash01(g.key) * 2 * Math.PI;
    let spot: Point | null = null;
    for (let t = 0; spot === null; t += 14) {
      const steps = t === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * t) / 90));
      for (let s = 0; s < steps && spot === null; s++) {
        const a = phase + (2 * Math.PI * s) / steps;
        const c = { x: origin.x + Math.cos(a) * t, y: origin.y + Math.sin(a) * t };
        if (obstacles.every((o) => Math.hypot(o.c.x - c.x, o.c.y - c.y) >= o.r + r + ISLAND_GAP))
          spot = c;
      }
    }
    obstacles.push({ c: spot, r });
    anchors.set(g.key, { c: spot, start: 0 });
  }
  for (const g of groups) {
    const a = anchors.get(g.key);
    if (!a) continue;
    const phase = hash01(g.key + ':p') * 2 * Math.PI;
    g.members
      .filter((m) => todoSet.has(m))
      .forEach((id, i) => {
        mine.set(id, sunflower(a.c, a.start + i, phase));
      });
  }

  // relaxamento: afasta só quem é novo; quem já tem posição é âncora
  const mineIds = [...mine.keys()];
  for (let it = 0; it < 200; it++) {
    let moved = false;
    for (const id of mineIds) {
      const p = mine.get(id)!;
      for (const [other, q] of [...placed, ...mine]) {
        if (other === id) continue;
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d = Math.hypot(dx, dy);
        if (d >= MIN_D) continue;
        const push = (MIN_D - d) / (mine.has(other) ? 2 : 1);
        const ux = d > 0.001 ? dx / d : Math.cos(hash01(id + other) * 6.283);
        const uy = d > 0.001 ? dy / d : Math.sin(hash01(id + other) * 6.283);
        p.x += ux * push;
        p.y += uy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  for (const p of mine.values()) {
    p.x = Math.round(p.x * 10) / 10;
    p.y = Math.round(p.y * 10) / 10;
  }
  return mine;
}

/** Tarefas orbitam o projeto; soltas formam uma ilha embaixo. Não são persistidas. */
function layoutTasks(
  tasks: Task[],
  projectPos: Map<string, Point>,
  bottom: number,
): Map<string, Point> {
  const out = new Map<string, Point>();
  const byProject = new Map<string, Task[]>();
  const loose: Task[] = [];
  for (const t of tasks) {
    if (t.project_id && projectPos.has(t.project_id)) {
      byProject.set(t.project_id, [...(byProject.get(t.project_id) ?? []), t]);
    } else loose.push(t);
  }
  for (const [pid, list] of byProject) {
    const c = projectPos.get(pid)!;
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    list.forEach((t, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / list.length + 0.5;
      out.set(t.id, {
        x: Math.round((c.x + Math.cos(a) * 40) * 10) / 10,
        y: Math.round((c.y + Math.sin(a) * 40) * 10) / 10,
      });
    });
  }
  loose.sort((a, b) => (a.id < b.id ? -1 : 1));
  loose.forEach((t, i) => {
    out.set(t.id, { x: CX + (i - (loose.length - 1) / 2) * 44, y: bottom });
  });
  return out;
}

// ---------------------------------------------------------------------------
// projeção
// ---------------------------------------------------------------------------

export function buildGraph(input: GraphInput): BuiltGraph {
  const opts = input.options ?? {};
  const scope = opts.tasks ?? 'open';
  const projects = [...input.projects].sort((a, b) => (a.id < b.id ? -1 : 1));
  const projectIds = new Set(projects.map((p) => p.id));
  const tasksByProject = new Map<string, Task[]>();
  for (const t of input.tasks) {
    if (t.project_id)
      tasksByProject.set(t.project_id, [...(tasksByProject.get(t.project_id) ?? []), t]);
  }

  const signals = new Map<string, ProjectSignals>();
  for (const p of projects) {
    signals.set(
      p.id,
      computeSignals(
        p,
        tasksByProject.get(p.id) ?? [],
        input.last_activity.get(p.id),
        input.now,
        input.today,
      ),
    );
  }

  // quais tarefas entram como nós
  const taskNodes =
    scope === 'none' ? [] : input.tasks.filter((t) => scope === 'all' || t.status !== 'completed');
  const taskIds = new Set(taskNodes.map((t) => t.id));

  // relações declaradas (e rejeitadas, que só suprimem derivadas)
  const skip = new Set<string>();
  const edges: GraphEdge[] = [];
  const known = (id: string): boolean => projectIds.has(id) || taskIds.has(id);
  for (const r of input.relations) {
    skip.add(pairKey(r.source_id, r.target_id));
    if (r.state !== 'declared' || !known(r.source_id) || !known(r.target_id)) continue;
    const ev = r.metadata.evidence;
    edges.push({
      id: r.id,
      source: r.source_id,
      target: r.target_id,
      type: r.relation_type,
      origin: 'declared',
      weight: 2,
      evidence: Array.isArray(ev) ? ev.filter((x): x is string => typeof x === 'string') : [],
      kinds: [],
      relation_id: r.id,
      created_at: r.created_at,
    });
  }
  for (const d of deriveRelations(projects, input.recent_events, skip)) {
    edges.push({
      id: `derived:${d.a}:${d.b}`,
      source: d.a,
      target: d.b,
      type: 'related_to',
      origin: 'derived',
      weight: d.weight,
      evidence: d.evidence,
      kinds: d.kinds,
      relation_id: null,
      created_at: d.created_at,
    });
  }

  const constellations = deriveConstellations(projects, input.constellations, signals);
  const shownTags = new Set(constellations.map((c) => c.tag));

  // ilhas e layout
  const { groups, of: groupOf } = assignGroups(projects, constellations, signals, input.territories);
  const activity = (id: string): number => signals.get(id)?.quiet_days ?? 1e9;
  const fresh = layoutProjects({
    ids: projects.map((p) => p.id),
    existing: input.positions,
    // mais vivos primeiro: ficam no centro da ilha
    groups: groups.map((g) => ({
      key: g.key,
      members: [...g.members].sort((a, b) => activity(a) - activity(b) || (a < b ? -1 : 1)),
    })),
  });
  const pos = new Map<string, Point>();
  for (const p of projects) {
    const at = input.positions.get(p.id) ?? fresh.get(p.id);
    if (at) pos.set(p.id, at);
  }
  const maxY = Math.max(CY + 240 + 120, ...[...pos.values()].map((p) => p.y + 90));
  const taskPos = layoutTasks(taskNodes, pos, maxY);

  const nodes: GraphNode[] = [];
  for (const p of projects) {
    const at = pos.get(p.id)!;
    nodes.push({
      id: p.id,
      group: groupOf.get(p.id) ?? null,
      type: 'project',
      title: p.name,
      subtitle: p.subtitle,
      status: p.status,
      project_id: null,
      due_date: null,
      late: false,
      tags: p.tags,
      category: p.category,
      constellations: p.tags.filter((t) => shownTags.has(t)),
      x: at.x,
      y: at.y,
      created_at: p.created_at,
      updated_at: p.updated_at,
      signals: signals.get(p.id) ?? null,
    });
  }
  for (const t of taskNodes) {
    const at = taskPos.get(t.id) ?? { x: CX, y: maxY };
    const parent = t.project_id ? projects.find((p) => p.id === t.project_id) : undefined;
    nodes.push({
      id: t.id,
      group: parent ? (groupOf.get(parent.id) ?? null) : null,
      type: 'task',
      title: t.title,
      subtitle: null,
      status: t.status,
      project_id: t.project_id,
      due_date: t.due_date,
      late: t.status !== 'completed' && t.due_date !== null && t.due_date < input.today,
      tags: [],
      category: null,
      constellations: parent ? parent.tags.filter((tg) => shownTags.has(tg)) : [],
      x: at.x,
      y: at.y,
      created_at: t.created_at,
      updated_at: t.updated_at,
      signals: null,
    });
  }

  let result: BuiltGraph = {
    nodes,
    edges,
    constellations,
    groups,
    meta: {
      generated_at: input.now.toISOString(),
      today: input.today,
      task_scope: scope,
      counts: {
        projects: projects.length,
        tasks: taskNodes.length,
        edges: edges.length,
        constellations: constellations.length,
      },
      positions_created: fresh.size,
      at: input.history ? input.history.at.toISOString() : null,
      approximate: input.history?.approximate ?? false,
    },
    new_positions: [...fresh].map(([id, p]) => ({ id, x: p.x, y: p.y })),
  };
  if (opts.root) result = neighborhood(result, opts.root, opts.depth ?? 2);
  return result;
}

/** Entorno de uma entidade: nós a até `depth` arestas (tarefas contam como vizinhas do projeto). */
export function neighborhood(graph: BuiltGraph, root: string, depth: number): BuiltGraph {
  const adj = new Map<string, Set<string>>();
  const link = (a: string, b: string): void => {
    (adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(b);
    (adj.get(b) ?? adj.set(b, new Set()).get(b)!).add(a);
  };
  for (const e of graph.edges) link(e.source, e.target);
  for (const n of graph.nodes) if (n.type === 'task' && n.project_id) link(n.id, n.project_id);
  const keep = new Set<string>();
  if (graph.nodes.some((n) => n.id === root)) {
    keep.add(root);
    let frontier = [root];
    for (let d = 0; d < Math.max(0, depth); d++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const n of adj.get(id) ?? []) {
          if (!keep.has(n)) {
            keep.add(n);
            next.push(n);
          }
        }
      }
      frontier = next;
    }
  }
  const nodes = graph.nodes.filter((n) => keep.has(n.id));
  const edges = graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target));
  const constellations = graph.constellations
    .map((c) => ({ ...c, members: c.members.filter((m) => keep.has(m)) }))
    .filter((c) => c.members.length >= 1);
  return {
    ...graph,
    nodes,
    edges,
    constellations,
    meta: {
      ...graph.meta,
      counts: {
        projects: nodes.filter((n) => n.type === 'project').length,
        tasks: nodes.filter((n) => n.type === 'task').length,
        edges: edges.length,
        constellations: constellations.length,
      },
    },
  };
}
