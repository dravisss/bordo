import type { MemoryEdge, MemoryFact, Project, SessionRecord, TaskItem } from '@bordo/domain';
import type { Relation } from './original/types';
import type { Snapshot } from './universeModel';

export type GraphMode = 'explore' | 'concepts' | 'decisions' | 'cone3d';
export type ExploreLens = 'type' | 'harness' | 'tension';
export type ExploreWindow = '14d' | '30d' | 'all';

export interface UnifiedFact {
  id: string;
  projectId: string;
  projectName: string;
  kind: string;
  title: string;
  detail: string;
  source: string;
  harness: string;
  revised: boolean;
  at: string;
  ts: number;
}

export interface ConceptCluster {
  id: string;
  name: string;
  keywords: string[];
  projects: Array<{ projectId: string; projectName: string; strength: number }>;
  totalStrength: number;
}

export interface ProjectBridge {
  a: string;
  b: string;
  weight: number;
  concepts: string[];
}

export interface ConeItem {
  id: string;
  factId?: string;
  session?: SessionRecord;
  projectId: string;
  projectName: string;
  category: string;
  pIdx: number;
  type: 'fato' | 'sessão';
  title: string;
  detail: string;
  revised: boolean;
  harness: string;
  at: string;
  ts: number;
  ageDays: number;
  stratum: string;
  bandIdx: number;
}

export const PALETTE_DARK = [
  '#6ad1a8',
  '#e88a68',
  '#6fb5e0',
  '#eab558',
  '#b59be8',
  '#8ec998',
  '#e38ca4',
  '#6bc9c9',
];

export const PALETTE_LIGHT = [
  '#1d6b4f',
  '#bf4c2a',
  '#235f8c',
  '#a66808',
  '#5d41a8',
  '#2f7546',
  '#a8395b',
  '#1b7575',
];

export const HARNESS_COLOR: Record<string, string> = {
  Hermes: 'var(--g-moss, #315c4c)',
  Codex: 'var(--g-terracotta, #be6f50)',
  Claude: 'var(--g-amber, #9a6a12)',
  Antigravity: 'var(--g-blue, #2f6c94)',
};

export function parseTime(iso?: string | null): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

export function fmtDate(iso?: string | null): string {
  const t = parseTime(iso);
  if (!t) return 'sem data';
  const d = new Date(t);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtDelta(fromTs: number, toTs: number): string {
  if (!fromTs || !toTs) return 'sem data';
  const h = Math.round((fromTs - toTs) / 3_600_000);
  if (Math.abs(h) < 2) return 'mesmo momento';
  const sign = h < 0 ? '−' : '+';
  return Math.abs(h) < 48 ? `${sign}${Math.abs(h)}h` : `${sign}${Math.round(Math.abs(h) / 24)}d`;
}

export function trunc(s: string | undefined | null, n: number): string {
  const t = String(s || '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

export function normalizeHarness(raw?: string | null): string {
  const s = String(raw || '').toLowerCase();
  if (s.includes('codex')) return 'Codex';
  if (s.includes('claude')) return 'Claude';
  if (s.includes('antigravity')) return 'Antigravity';
  return 'Hermes';
}

export function isFactRevised(f: MemoryFact): boolean {
  if (f.supersededBy || f.contradictsId || f.kind === 'contradiction') return true;
  const hay = `${f.title} ${f.detail || ''}`.toLowerCase();
  return /\b(revis|corrig|substitu|abandon|mudan|troc|revert|migr)\w*/.test(hay);
}

export function buildUnifiedFacts(
  projects: Project[],
  memoryFacts: MemoryFact[],
): UnifiedFact[] {
  const pName = new Map(projects.map((p) => [p.id, p.name]));
  return memoryFacts
    .filter((f) => pName.has(f.projectId))
    .map((f) => {
      const at = f.validFrom || f.recordedAt;
      return {
        id: f.id,
        projectId: f.projectId,
        projectName: pName.get(f.projectId) || f.projectId,
        kind: f.kind,
        title: f.title,
        detail: f.detail || f.title,
        source: f.source,
        harness: normalizeHarness(f.source),
        revised: isFactRevised(f),
        at,
        ts: parseTime(at),
      };
    })
    .sort((a, b) => b.ts - a.ts);
}

export function buildRealConcepts(
  projects: Project[],
  constellations: Array<{ tag: string; name: string; state: string }> = [],
  memoryEdges: MemoryEdge[] = [],
  relations: Relation[] = [],
  snap?: Snapshot,
): ConceptCluster[] {
  const pMap = new Map(projects.map((p) => [p.id, p]));
  const clusters = new Map<string, { name: string; keywords: Set<string>; weights: Map<string, number> }>();

  const add = (key: string, name: string, pid: string, w: number, kw?: string) => {
    if (!pMap.has(pid)) return;
    let c = clusters.get(key);
    if (!c) {
      c = { name, keywords: new Set<string>(), weights: new Map<string, number>() };
      clusters.set(key, c);
    }
    if (kw) c.keywords.add(kw);
    c.weights.set(pid, (c.weights.get(pid) || 0) + w);
  };

  // 1. Real Atlas Constellations
  const constByTag = new Map(constellations.map((c) => [c.tag.toLowerCase(), c.name]));
  projects.forEach((p) => {
    (p.tags || []).forEach((tag) => {
      const clean = tag.trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      const label = constByTag.get(lower) || clean;
      add(`tag:${lower}`, label, p.id, 2, clean);
    });
  });

  // 2. Real Graphiti semantic links / memoryEdges / relations
  const semEdges = (snap?.semantic || []) as Array<{
    a?: string;
    b?: string;
    left?: { id?: string; projectId?: string };
    right?: { id?: string; projectId?: string };
    topic?: string;
    label?: string;
    weight?: number;
  }>;
  semEdges.forEach((e) => {
    const label = (e.topic || e.label || '').trim();
    const a = e.a || e.left?.projectId || e.left?.id;
    const b = e.b || e.right?.projectId || e.right?.id;
    if (!label || !a || !b) return;
    const key = `sem:${label.toLowerCase()}`;
    add(key, label, a, Math.max(1, Math.round(e.weight || 2)), label);
    add(key, label, b, Math.max(1, Math.round(e.weight || 2)), label);
  });

  memoryEdges.forEach((e) => {
    if (pMap.has(e.source) && pMap.has(e.target) && e.label) {
      const key = `edge:${e.label.toLowerCase()}`;
      add(key, e.label, e.source, 2, e.label);
      add(key, e.label, e.target, 2, e.label);
    }
  });

  relations.forEach((r) => {
    if (pMap.has(r.source_id) && pMap.has(r.target_id) && r.relation_type) {
      const key = `rel:${r.relation_type.toLowerCase()}`;
      add(key, r.relation_type, r.source_id, 1, r.relation_type);
      add(key, r.relation_type, r.target_id, 1, r.relation_type);
    }
  });

  // Fallback to project categories if very few cross-project tag clusters exist
  const multi = Array.from(clusters.entries())
    .map(([id, c]) => {
      const list = Array.from(c.weights.entries())
        .map(([projectId, strength]) => ({
          projectId,
          projectName: pMap.get(projectId)?.name || projectId,
          strength,
        }))
        .sort((a, b) => b.strength - a.strength);
      return {
        id,
        name: c.name,
        keywords: Array.from(c.keywords).slice(0, 6),
        projects: list,
        totalStrength: list.reduce((s, x) => s + x.strength, 0),
      };
    })
    .filter((c) => c.projects.length >= 2)
    .sort((a, b) => b.totalStrength - a.totalStrength)
    .slice(0, 8);

  if (multi.length >= 3) return multi;

  // Supplement with real project categories
  const byCat = new Map<string, Project[]>();
  projects.forEach((p) => {
    const cat = (p.category || 'Geral').trim();
    const arr = byCat.get(cat) || [];
    arr.push(p);
    byCat.set(cat, arr);
  });
  const catClusters: ConceptCluster[] = Array.from(byCat.entries())
    .filter(([, list]) => list.length >= 2)
    .map(([name, list]) => ({
      id: `cat:${name.toLowerCase()}`,
      name,
      keywords: [name],
      projects: list.slice(0, 12).map((p) => ({
        projectId: p.id,
        projectName: p.name,
        strength: Math.max(1, (p.activity14d || []).reduce((a, b) => a + b, 0)),
      })),
      totalStrength: list.length * 2,
    }))
    .sort((a, b) => b.totalStrength - a.totalStrength)
    .slice(0, 8);

  return multi.length ? [...multi, ...catClusters].slice(0, 8) : catClusters;
}

export function buildProjectBridges(concepts: ConceptCluster[]): ProjectBridge[] {
  const pairMap = new Map<string, ProjectBridge>();
  concepts.forEach((c) => {
    const list = c.projects || [];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i].projectId;
        const b = list[j].projectId;
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        let entry = pairMap.get(key);
        if (!entry) {
          entry = { a, b, weight: 0, concepts: [] };
          pairMap.set(key, entry);
        }
        entry.weight += Math.min(list[i].strength || 1, list[j].strength || 1);
        if (!entry.concepts.includes(c.name)) entry.concepts.push(c.name);
      }
    }
  });
  return Array.from(pairMap.values());
}

export function buildConeItems(
  projects: Project[],
  facts: UnifiedFact[],
  sessions: SessionRecord[],
): ConeItem[] {
  const pIndex = new Map(projects.map((p, i) => [p.id, { p, i }]));
  const items: ConeItem[] = [];

  facts.slice(0, 260).forEach((f) => {
    const meta = pIndex.get(f.projectId);
    if (!meta) return;
    items.push({
      id: `cf-${f.id}`,
      factId: f.id,
      projectId: f.projectId,
      projectName: meta.p.name,
      category: (meta.p.category || 'Outros').trim(),
      pIdx: meta.i,
      type: 'fato',
      title: f.title,
      detail: f.detail,
      revised: f.revised,
      harness: f.harness,
      at: f.at,
      ts: f.ts,
      ageDays: 0,
      stratum: '',
      bandIdx: 0,
    });
  });

  // Add up to 90 recent sessions so the cone shows active harness work alongside facts
  sessions
    .slice()
    .sort((a, b) => parseTime(b.updatedAt) - parseTime(a.updatedAt))
    .slice(0, 90)
    .forEach((s) => {
      const meta = pIndex.get(s.projectId);
      if (!meta) return;
      items.push({
        id: `cs-${s.uid}`,
        session: s,
        projectId: s.projectId,
        projectName: meta.p.name,
        category: (meta.p.category || 'Outros').trim(),
        pIdx: meta.i,
        type: 'sessão',
        title: s.title || s.preview || 'Sessão',
        detail: s.preview || s.title || '',
        revised: false,
        harness: normalizeHarness(s.tool),
        at: s.updatedAt,
        ts: parseTime(s.updatedAt),
        ageDays: 0,
        stratum: '',
        bandIdx: 0,
      });
    });

  items.sort((a, b) => b.ts - a.ts);
  const newest = items.length ? Math.max(...items.map((x) => x.ts || 0)) : Date.now();
  items.forEach((it) => {
    const d = it.ts ? Math.max(0, (newest - it.ts) / 86_400_000) : 45;
    it.ageDays = d;
    if (d <= 2) {
      it.stratum = 'Superfície · 48h';
      it.bandIdx = 0;
    } else if (d <= 7) {
      it.stratum = 'Recente · 2–7d';
      it.bandIdx = 1;
    } else if (d <= 30) {
      it.stratum = 'Intermediário · 7–30d';
      it.bandIdx = 2;
    } else {
      it.stratum = 'Subsolo · +30d';
      it.bandIdx = 3;
    }
  });
  return items;
}

export function buildBezierPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r1: number,
  r2: number,
  bend = 0.14,
): { sx: number; sy: number; ex: number; ey: number; d: string } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const sx = x1 + ux * (r1 + 2);
  const sy = y1 + uy * (r1 + 2);
  const ex = x2 - ux * (r2 + 2);
  const ey = y2 - uy * (r2 + 2);
  const offset = bend * dist;
  const nx = -uy;
  const ny = ux;
  const cx1 = sx + dx * 0.32 + nx * offset;
  const cy1 = sy + dy * 0.32 + ny * offset;
  const cx2 = sx + dx * 0.68 + nx * offset;
  const cy2 = sy + dy * 0.68 + ny * offset;
  return {
    sx,
    sy,
    ex,
    ey,
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`,
  };
}

export function tasksForProject(tasks: TaskItem[], projectId: string): TaskItem[] {
  return tasks.filter((t) => t.projectId === projectId);
}
