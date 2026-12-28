import type { MemoryEdge, MemoryFact, Project, SessionRecord, TaskItem } from '@bordo/domain';

export type AtlasLens = 'eco' | 'work' | 'theme' | 'hist';
export type AtlasView = 'map' | 'list' | 'lanes';

export interface ProjectSignals {
  open: number;
  doing: number;
  done: number;
  late: number;
  quietDays: number;
  lastActivity: string | null;
  sessionCount: number;
  decisionCount: number;
}

export interface AtlasNode {
  id: string;
  kind: 'project' | 'decision';
  title: string;
  subtitle?: string;
  projectId: string;
  status: string;
  tags: string[];
  category: string;
  x: number;
  y: number;
  radius: number;
  signals?: ProjectSignals;
  ghost?: boolean;
  createdAt: string;
}

export interface AtlasEdge {
  id: string;
  source: string;
  target: string;
  origin: 'declared' | 'derived' | 'graphiti';
  kinds: string[];
  evidence: string[];
  weight: number;
}

export interface AtlasConstellation {
  tag: string;
  name: string;
  memberIds: string[];
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface BuiltAtlas {
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  constellations: AtlasConstellation[];
  ghosts: AtlasNode[];
  at: string | null;
  domainStart: string;
  domainEnd: string;
}

const DAY_MS = 86_400_000;
const CO_ACTIVITY_WINDOW_MS = 2 * DAY_MS;

/** FNV-1a 32 bits determinístico → [0, 1) (preservado do Atlas original) */
export function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h / 0x100000000;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function computeProjectSignals(
  project: Project,
  tasks: TaskItem[],
  sessions: SessionRecord[],
  decisions: MemoryFact[],
  now: Date,
): ProjectSignals {
  const today = now.toISOString().slice(0, 10);
  let open = 0;
  let doing = 0;
  let done = 0;
  let late = 0;
  for (const t of tasks) {
    if (t.status === 'completed') {
      done++;
      continue;
    }
    if (t.status === 'doing') doing++;
    else open++;
    if (t.dueDate && t.dueDate < today) late++;
  }
  const last = project.lastActivityAt || project.createdAt;
  const quietDays = Math.max(0, Math.floor((now.getTime() - Date.parse(last)) / DAY_MS));
  return {
    open,
    doing,
    done,
    late,
    quietDays,
    lastActivity: last,
    sessionCount: sessions.length,
    decisionCount: decisions.length,
  };
}

export function buildAtlasGraph(input: {
  projects: Project[];
  tasks: TaskItem[];
  sessions: SessionRecord[];
  memoryFacts: MemoryFact[];
  memoryEdges: MemoryEdge[];
  at?: string | null;
  includeDecisions?: boolean;
}): BuiltAtlas {
  const now = input.at ? new Date(`${input.at.slice(0, 10)}T23:59:59Z`) : new Date();
  const cutoff = now.getTime();

  const allDates = [
    ...input.projects.map((p) => p.createdAt),
    ...input.memoryFacts.map((f) => f.validFrom),
  ]
    .filter(Boolean)
    .sort();
  const domainStart = allDates[0] ?? new Date(Date.now() - 30 * DAY_MS).toISOString();
  const domainEnd = new Date().toISOString();

  const visibleProjects = input.projects.filter(
    (p) => !input.at || Date.parse(p.createdAt) <= cutoff,
  );
  const ghostProjects = input.at
    ? input.projects.filter((p) => Date.parse(p.createdAt) > cutoff)
    : [];

  // Agrupamento espacial determinístico por categoria (ilhas)
  const categories = [...new Set(input.projects.map((p) => p.category || 'Geral'))].sort();
  const catCenter = new Map<string, { x: number; y: number }>();
  const ringR = Math.max(210, categories.length * 64);
  categories.forEach((cat, idx) => {
    const angle = (idx / Math.max(1, categories.length)) * Math.PI * 2 - Math.PI / 2;
    catCenter.set(cat, {
      x: 500 + Math.cos(angle) * ringR,
      y: 340 + Math.sin(angle) * (ringR * 0.72),
    });
  });

  const makeProjectNode = (p: Project, ghost = false): AtlasNode => {
    const cat = p.category || 'Geral';
    const center = catCenter.get(cat) ?? { x: 500, y: 340 };
    const angle = hash01(p.id + ':a') * Math.PI * 2;
    const dist = 34 + hash01(p.id + ':r') * 88;
    const pTasks = input.tasks.filter(
      (t) => t.projectId === p.id && (!input.at || Date.parse(t.createdAt) <= cutoff),
    );
    const pSessions = input.sessions.filter(
      (s) => s.projectId === p.id && (!input.at || Date.parse(s.updatedAt) <= cutoff),
    );
    const pDecisions = input.memoryFacts.filter(
      (f) =>
        f.projectId === p.id &&
        f.kind === 'decision' &&
        (!input.at || Date.parse(f.validFrom) <= cutoff),
    );
    const signals = computeProjectSignals(p, pTasks, pSessions, pDecisions, now);
    const radius = Math.min(34, 17 + Math.sqrt(signals.open + signals.doing + signals.sessionCount) * 3.2);
    return {
      id: p.id,
      kind: 'project',
      title: p.name,
      subtitle: p.nextStep || p.client || cat,
      projectId: p.id,
      status: p.status,
      tags: p.tags,
      category: cat,
      x: Math.round(center.x + Math.cos(angle) * dist),
      y: Math.round(center.y + Math.sin(angle) * dist),
      radius,
      signals,
      ghost,
      createdAt: p.createdAt,
    };
  };

  const nodes: AtlasNode[] = visibleProjects.map((p) => makeProjectNode(p, false));
  const ghosts: AtlasNode[] = ghostProjects.map((p) => makeProjectNode(p, true));
  const nodeMap = new Map<string, AtlasNode>(nodes.map((n) => [n.id, n]));

  // Nós de decisões da memória temporal (evolução do Atlas integrado)
  const edges: AtlasEdge[] = [];
  if (input.includeDecisions !== false) {
    const decisions = input.memoryFacts.filter(
      (f) => f.kind === 'decision' && (!input.at || Date.parse(f.validFrom) <= cutoff),
    );
    decisions.forEach((d, idx) => {
      const parent = nodeMap.get(d.projectId);
      if (!parent) return;
      const angle = hash01(d.id) * Math.PI * 2 + idx * 0.6;
      const dx = Math.cos(angle) * (parent.radius + 46);
      const dy = Math.sin(angle) * (parent.radius + 46);
      const decNode: AtlasNode = {
        id: d.id,
        kind: 'decision',
        title: d.title,
        subtitle: d.source,
        projectId: d.projectId,
        status: d.supersededBy ? 'superseded' : 'active',
        tags: ['decisão'],
        category: parent.category,
        x: Math.round(parent.x + dx),
        y: Math.round(parent.y + dy),
        radius: 10,
        createdAt: d.validFrom,
      };
      nodes.push(decNode);
      nodeMap.set(decNode.id, decNode);
      edges.push({
        id: `edge-dec-${d.id}`,
        source: parent.id,
        target: decNode.id,
        origin: 'declared',
        kinds: ['decided_for'],
        evidence: [d.detail || `Decisão registrada via ${d.source}`],
        weight: 2,
      });
    });
  }

  // Arestas declaradas / Graphiti
  const declaredPairs = new Set<string>();
  for (const e of input.memoryEdges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue;
    declaredPairs.add(pairKey(e.source, e.target));
    edges.push({
      id: e.id,
      source: e.source,
      target: e.target,
      origin: e.origin,
      kinds: [e.type],
      evidence: e.evidence.length ? e.evidence : [e.label],
      weight: 2,
    });
  }

  // Arestas derivadas (tags em comum, mesmo cliente, co-atividade 48h)
  const sessionsByProject = new Map<string, number[]>();
  for (const s of input.sessions) {
    const t = Date.parse(s.updatedAt);
    if (!Number.isNaN(t) && (!input.at || t <= cutoff)) {
      const list = sessionsByProject.get(s.projectId) ?? [];
      list.push(t);
      sessionsByProject.set(s.projectId, list);
    }
  }

  for (let i = 0; i < visibleProjects.length; i++) {
    for (let j = i + 1; j < visibleProjects.length; j++) {
      const a = visibleProjects[i]!;
      const b = visibleProjects[j]!;
      if (declaredPairs.has(pairKey(a.id, b.id))) continue;
      const kinds: string[] = [];
      const evidence: string[] = [];
      let weight = 0;

      const commonTags = a.tags.filter((t) => b.tags.includes(t));
      if (commonTags.length >= 1) {
        kinds.push('shares_tags');
        evidence.push(`Tags em comum: ${commonTags.map((t) => `#${t}`).join(', ')}`);
        weight += commonTags.length;
      }
      if (a.client && b.client && a.client.toLowerCase() === b.client.toLowerCase()) {
        kinds.push('same_client');
        evidence.push(`Mesmo cliente: ${a.client}`);
        weight += 2;
      }
      const sa = sessionsByProject.get(a.id) ?? [];
      const sb = sessionsByProject.get(b.id) ?? [];
      let co = 0;
      for (const ta of sa) {
        if (sb.some((tb) => Math.abs(ta - tb) <= CO_ACTIVITY_WINDOW_MS)) co++;
      }
      if (co >= 1) {
        kinds.push('co_activity');
        evidence.push(`${co} sessão(ões) no mesmo intervalo de 48h`);
        weight += 1;
      }
      if (weight > 0) {
        edges.push({
          id: `derived-${a.id}-${b.id}`,
          source: a.id,
          target: b.id,
          origin: 'derived',
          kinds,
          evidence,
          weight,
        });
      }
    }
  }

  // Constelações por tag compartilhada (>= 2 projetos)
  const byTag = new Map<string, AtlasNode[]>();
  for (const n of nodes) {
    if (n.kind !== 'project') continue;
    for (const tag of n.tags) {
      const list = byTag.get(tag) ?? [];
      list.push(n);
      byTag.set(tag, list);
    }
  }
  const constellations: AtlasConstellation[] = [];
  for (const [tag, members] of byTag.entries()) {
    if (members.length < 2) continue;
    const cx = members.reduce((acc, m) => acc + m.x, 0) / members.length;
    const cy = members.reduce((acc, m) => acc + m.y, 0) / members.length;
    const rx = Math.max(76, ...members.map((m) => Math.abs(m.x - cx) + m.radius + 32));
    const ry = Math.max(58, ...members.map((m) => Math.abs(m.y - cy) + m.radius + 26));
    constellations.push({
      tag,
      name: `#${tag}`,
      memberIds: members.map((m) => m.id),
      cx,
      cy,
      rx,
      ry,
    });
  }

  return { nodes, edges, constellations, ghosts, at: input.at ?? null, domainStart, domainEnd };
}
