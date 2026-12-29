import type { Project, SessionRecord, MemoryEdge } from '@bordo/domain';
import type { Relation } from './original/types';
type Endpoint = { project: string; session: string; at: string };
type Evidence = { text: string; ordinal: number; role: string };
export type ReadingBlock = {
  at: string; ordinal: number; method: string; goal: string; decision: string; issue: string;
  concepts: string; quote: string; role: string; exactTime?: boolean;
};
export type Change = { a:string; b:string; first:number; last:number; start:string; end:string; kind:string; title:string; note:string };
export type Story = { uid: string; at: string; blocks: ReadingBlock[] };
export type MemoryHealth = {
  curation?: Record<string,number>;
  at: string;
  active: number;
  direct: number;
  recovered: number;
  unmatched: number;
  suggested?: number;
  vectorQueue?: number;
  queue: number;
  errors: number;
  excluded: number;
  spent: number | null;
  processed: number;
  sources: Record<string, number>;
  audit: { pid: string; name: string; reason: string; count: number }[];
};
export type Snapshot = {
  health?: MemoryHealth | null;
  recovered?: SessionRecord[];
  coverage?: Record<string, { terms: string[]; sessions: number; at: string; stories?: Story[]; changes?: Change[] }>;
  semantic?:
    | {
        left: Endpoint;
        right: Endpoint;
        label: string;
        question: string;
        evidence: Evidence[];
        reviewed?: boolean;
      }[]
    | null;
  projects: string[];
  mentions: {
    project: string;
    session: string;
    topics: string[];
    at: string;
  }[];
  engine: string;
};
export type Kind = 'semantic' | 'session' | 'tag' | 'declared' | 'derived';
export type Proof = {
  kind: Kind;
  label: string;
  from: string;
  to: string;
  sessions?: SessionRecord[];
  sources?: (SessionRecord | undefined)[];
  note?: string;
  evidence?: Evidence[];
  reviewed?: boolean;
};
export type Pair = { a: string; b: string; proofs: Proof[] };
export const kinds = {
  semantic: 'Afinidades da IA',
  session: 'Graphiti · sessões',
  tag: 'Tags comuns',
  declared: 'Declaradas',
  derived: 'Memória do Bordo',
};
export const key = (a: string, b: string) => JSON.stringify([a, b].sort());
export function network(
  data: Snapshot,
  projects: Project[],
  sessions: SessionRecord[],
  relations: Relation[],
  memory: MemoryEdge[],
) {
  const ids = new Set(data.projects);
  const unique = new Map<string, Project>();
  const duplicates = new Set<string>();
  for (const p of projects) {
    if (unique.has(p.id)) duplicates.add(p.id);
    unique.set(p.id, p);
  }
  const nodes = projects.filter(
    (p) =>
      ids.has(p.id) &&
      !duplicates.has(p.id) &&
      p.private === false &&
      p.status !== 'archived',
  );
  const visible = new Set(nodes.map((p) => p.id));
  const live = new Map<string, SessionRecord | undefined>();
  // The project sheet and Atlas can carry the same verified record.
  // Continue rejecting collisions across different identities.
  const restored = new Map(sessions.filter(s=>s.recovered).map(s=>[s.uid,s]));
  const additional = (data.recovered ?? []).filter(s=>{
    const prior=restored.get(s.uid);
    return !prior || prior.projectId!==s.projectId || prior.tool!==s.tool || prior.id!==s.id;
  });
  for (const s of [...sessions,...additional]) if (!s.memoryKind || s.memoryKind === "work") live.set(s.uid, live.has(s.uid) ? undefined : s);
  const rejected = new Set(
    relations
      .filter((r) => r.state === 'rejected')
      .map((r) => key(r.source_id, r.target_id)),
  );
  const pairs = new Map<string, Pair>();
  const add = (proof: Proof) => {
    const { from: a, to: b } = proof,
      k = key(a, b);
    if (
      a === b ||
      !visible.has(a) ||
      !visible.has(b) ||
      (proof.kind !== 'declared' && rejected.has(k))
    )
      return;
    const pair = pairs.get(k) ?? { a, b, proofs: [] as Proof[] };
    pair.proofs.push(proof);
    pairs.set(k, pair);
  };
  for (const r of relations)
    if (
      r.state === 'declared' &&
      r.source_type === 'project' &&
      r.target_type === 'project'
    )
      add({
        kind: 'declared',
        from: r.source_id,
        to: r.target_id,
        label: r.relation_type,
        note: Array.isArray(r.metadata?.evidence)
          ? r.metadata.evidence.join(' · ')
          : '',
      });
  for (const e of memory)
    if (e.origin === 'derived')
      add({
        kind: 'derived',
        from: e.source,
        to: e.target,
        label: e.label,
        note: e.evidence.join(' · '),
      });
  const threads = new Map<string, SessionRecord>();
  const threadPairs: Pair[] = [];
  for (const link of data.semantic ?? []) {
    const { left, right } = link;
    if (
      ![left, right].every(
        (e) =>
          visible.has(e.project) && unique.get(e.project)?.status === 'active',
      ) ||
      rejected.has(key(left.project, right.project))
    )
      continue;
    const proof: Proof = {
      kind: 'semantic',
      from: left.project,
      to: right.project,
      label: link.label,
      note: link.question,
      reviewed: link.reviewed,
      evidence: link.evidence,
    };
    const ends = [left, right];
    const sources = ends.map(e => e.session ? live.get(e.session) : undefined);
    if (ends.some((e, i) => {
      const s = sources[i];
      return e.session && (!s || s.archived || s.projectId !== e.project ||
        Date.parse(s.updatedAt) !== Date.parse(e.at));
    })) continue;
    proof.sources = sources;
    const [a,b] = sources;
    if (a && b) {
      if (a.uid === b.uid) continue;
      proof.sessions = [a, b];
      threads.set(a.uid, a);
      threads.set(b.uid, b);
      threadPairs.push({ a: a.uid, b: b.uid, proofs: [proof] });
    }
    add(proof);
  }
  const groups = new Map<string, Map<string, SessionRecord | undefined>>();
  function group(label: string, id: string, s?: SessionRecord) {
    const members = groups.get(label) ?? new Map();
    if (
      !members.has(id) ||
      (s && Date.parse(s.updatedAt) > Date.parse(members.get(id)?.updatedAt))
    )
      members.set(id, s);
    groups.set(label, members);
  }
  for (const m of data.mentions) {
    const s = live.get(m.session);
    if (
      !s ||
      s.archived ||
      !visible.has(m.project) ||
      s.projectId !== m.project ||
      Date.parse(s.updatedAt) !== Date.parse(m.at)
    )
      continue;
    for (const t of m.topics) group('s' + t, m.project, s);
  }
  for (const p of nodes)
    for (const tag of p.tags)
      if (tag.trim()) group('t' + tag.trim().toLowerCase(), p.id);
  for (const [label, members] of groups) {
    const entries = [...members];
    entries.forEach(([from, s], i) => {
      for (const [to, t] of entries.slice(i + 1))
        add({
          from,
          to,
          label: label.slice(1),
          kind: s ? 'session' : 'tag',
          sessions: s && t ? [s, t] : undefined,
        });
    });
  }
  return { nodes, pairs: [...pairs.values()], threads, threadPairs };
}

// Deterministic equilibrium, recomputed only on topology changes. Isolates keep a separate orbit.
export function position(ids: string[], edges: Pair[]) {
  const degree = new Map(ids.map((id) => [id, 0]));
  for (const { a, b } of edges)
    for (const id of [a, b]) degree.set(id, degree.get(id)! + 1);
  const order = [...ids].sort(
    (a, b) => degree.get(b)! - degree.get(a)! || a.localeCompare(b),
  );
  const n = order.filter((id) => degree.get(id)).length;
  const pts = order.map((id, i) => {
    const angle =
      i < n ? i * 2.39996 : ((i - n) * Math.PI * 2) / (order.length - n);
    const r = i < n ? Math.sqrt((i + 1) / n) * 245 : 320;
    return {
      id,
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
      d: degree.get(id)!,
      vx: 0,
      vy: 0,
    };
  });
  const byId = new Map(pts.map((p) => [p.id, p]));
  const links = edges.map((e) => [byId.get(e.a)!, byId.get(e.b)!]);
  for (let step = 0; step < 170; step++) {
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      p.vx -= p.x * 0.008;
      p.vy -= p.y * 0.008;
      for (let j = 0; j < i; j++) {
        const q = pts[j],
          dx = p.x - q.x,
          dy = p.y - q.y,
          l = Math.max(0.01, Math.hypot(dx, dy));
        const f = (15 / l + Math.max(0, 23 - l) * 0.45) / l;
        p.vx += dx * f;
        p.vy += dy * f;
        q.vx -= dx * f;
        q.vy -= dy * f;
      }
    }
    for (const [p, q] of links) {
      const dx = p.x - q.x,
        dy = p.y - q.y,
        f = 0.055 * (1 - 44 / Math.max(0.1, Math.hypot(dx, dy)));
      p.vx -= dx * f;
      p.vy -= dy * f;
      q.vx += dx * f;
      q.vy += dy * f;
    }
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      p.x += p.vx *= 0.59;
      p.y += p.vy *= 0.59;
    }
  }
  // Compress the empty gap between dense communities and peripheral pairs.
  const radius = (p: (typeof pts)[number]) => Math.hypot(p.x, p.y);
  const ranked = pts.slice(0, n).sort((a, b) => radius(a) - radius(b));
  ranked.forEach((p, i) => {
    const f = (266 * Math.sqrt((i + 0.25) / n)) / Math.max(0.001, radius(p));
    p.x *= f;
    p.y *= f;
  });
  for (let round = 0; round < 30; round++) {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < i; j++) {
        const p = pts[i],
          q = pts[j],
          x = p.x - q.x,
          y = p.y - q.y,
          r = Math.max(0.001, Math.hypot(x, y));
        if (r >= 27) continue;
        const delta = ((27 - r) / r) * 0.5;
        p.x += x * delta;
        p.y += y * delta;
        q.x -= x * delta;
        q.y -= y * delta;
      }
  }
  pts.forEach((p) => {
    p.x *= 1.26;
  });
  return { pts, byId };
}
