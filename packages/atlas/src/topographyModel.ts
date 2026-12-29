import type { MemoryEdge, MemoryFact, Project, SessionRecord, TaskItem } from '@bordo/domain';
import type { ConstellationRecord, GraphResult, Relation } from './original/types';
import {
  buildProjectBridges,
  buildRealConcepts,
  buildUnifiedFacts,
  type ConceptCluster,
} from './graphitiGraphModel';

export type PulseTier = 'hot' | 'warm' | 'cool' | 'dormant';
export type TopoMetric = 'threads' | 'recency' | 'tasks' | 'memory';

export interface TopoProject {
  id: string;
  apiId?: string;
  title: string;
  subtitle: string;
  status: string;
  category: string;
  tags: string[];
  regionId: string;
  regionName: string;
  regionKind: 'constellation' | 'category' | 'other';
  regionTag?: string;
  threadsCount: number;
  tasksOpen: number;
  tasksDoing: number;
  tasksLate: number;
  quietDays: number;
  pulse: PulseTier;
  recencyLabel: string;
  factsCount: number;
  revisedFactsCount: number;
  activityScore: number;
  elevationNorm: number;
  gx: number;
  gz: number;
  plateauR: number;
  groundY: number;
  topY: number;
  currentMetricVal: number;
}

export interface TopoProvince {
  id: string;
  key: string;
  kind: 'constellation' | 'category' | 'other';
  name: string;
  rx: number;
  rz: number;
  radius: number;
  coast: Array<[number, number]>;
  projectIds: string[];
  projectCount: number;
  activeCount: number;
  hotCount: number;
  totalThreads: number;
  maxThreads: number;
}

export interface TopoArc {
  id: string;
  source: string;
  target: string;
  origin: 'declared' | 'derived' | 'graphiti';
  label: string;
  concepts: string[];
  weight: number;
}

export interface TopoSceneData {
  provinces: TopoProvince[];
  projects: TopoProject[];
  arcs: TopoArc[];
  concepts: ConceptCluster[];
  worldSpan: number;
}

const GOLDEN_ANGLE = 2.399963229728653;

function recencyInfo(quietDays: number): [PulseTier, string] {
  if (quietDays <= 0) return ['hot', 'hoje'];
  if (quietDays === 1) return ['hot', 'ontem'];
  if (quietDays <= 3) return ['hot', `${quietDays}d`];
  if (quietDays <= 14) return ['warm', `${quietDays}d`];
  if (quietDays <= 45) return ['cool', `${quietDays}d`];
  return ['dormant', `${quietDays}d`];
}

export function settlementTierLabel(threads: number): string {
  if (threads >= 36) return 'Metrópole';
  if (threads >= 19) return 'Cidadela';
  if (threads >= 6) return 'Vila ativa';
  if (threads >= 1) return 'Povoado';
  return 'Bosque quieto';
}

export function computeTopoMetric(p: TopoProject, metric: TopoMetric): number {
  if (metric === 'recency') {
    const rec = Math.exp(-Math.max(0, p.quietDays) / 14);
    const boost = Math.log1p(p.threadsCount + p.tasksOpen * 0.5) / 4.5;
    return Math.min(1, rec * (0.4 + 0.7 * boost));
  }
  if (metric === 'tasks') {
    const score = p.tasksDoing * 3 + p.tasksOpen * 1.4 + p.tasksLate * 2.2;
    return Math.min(1, Math.log1p(score) / Math.log1p(26));
  }
  if (metric === 'memory') {
    const score = p.factsCount * 1.5 + p.revisedFactsCount * 2.5;
    return Math.min(1, Math.log1p(score) / Math.log1p(28));
  }
  return p.elevationNorm;
}

/**
 * Recomputes non-overlapping local plateau coordinates and the 48-point organic
 * coastline hull for a single province (used both on initial build and live moves).
 */
export function layoutProvinceProjects(
  province: TopoProvince,
  provinceProjects: TopoProject[],
): void {
  const sorted = [...provinceProjects].sort(
    (a, b) => b.activityScore - a.activityScore || a.quietDays - b.quietDays || a.title.localeCompare(b.title),
  );

  province.projectIds = sorted.map((p) => p.id);
  province.projectCount = sorted.length;
  province.activeCount = sorted.filter((p) => p.threadsCount > 0 || p.tasksOpen > 0).length;
  province.hotCount = sorted.filter((p) => p.pulse === 'hot').length;
  province.totalThreads = sorted.reduce((s, p) => s + p.threadsCount, 0);
  province.maxThreads = sorted.reduce((m, p) => Math.max(m, p.threadsCount), 0);

  const local: Array<[number, number, number, TopoProject]> = sorted.map((p, i) => {
    const isActive = p.threadsCount > 0 || p.tasksOpen > 0;
    const pr = isActive ? 3.2 + p.elevationNorm * 2.2 : 1.85;
    if (i === 0) return [0, 0, pr, p];
    const rr = (isActive ? 5.8 : 6.8) * Math.sqrt(i);
    return [rr * Math.cos(i * GOLDEN_ANGLE), rr * Math.sin(i * GOLDEN_ANGLE), pr, p];
  });

  for (let it = 0; it < 120; it++) {
    for (let i = 0; i < local.length; i++) {
      for (let j = i + 1; j < local.length; j++) {
        const dx = local[j][0] - local[i][0];
        const dz = local[j][1] - local[i][1];
        const dist = Math.hypot(dx, dz) + 1e-6;
        const activePair = local[i][3].threadsCount > 0 || local[j][3].threadsCount > 0;
        const pad = activePair ? 2.6 : 1.5;
        const minD = local[i][2] + local[j][2] + pad;
        if (dist < minD) {
          const push = (minD - dist) * 0.52;
          const nx = dx / dist;
          const nz = dz / dist;
          if (i === 0) {
            local[j][0] += nx * push * 2;
            local[j][1] += nz * push * 2;
          } else {
            local[i][0] -= nx * push;
            local[i][1] -= nz * push;
            local[j][0] += nx * push;
            local[j][1] += nz * push;
          }
        }
      }
    }
    if (local.length) {
      const cx = local.reduce((s, pt) => s + pt[0], 0) / local.length;
      const cz = local.reduce((s, pt) => s + pt[1], 0) / local.length;
      for (const pt of local) {
        pt[0] -= cx * 0.14;
        pt[1] -= cz * 0.14;
      }
    }
  }

  province.radius = local.length
    ? Math.max(...local.map((pt) => Math.hypot(pt[0], pt[1]) + pt[2] + 3.0))
    : 8.0;

  const N_ANG = 48;
  let hull: number[] = [];
  for (let k = 0; k < N_ANG; k++) {
    const ang = (k / N_ANG) * Math.PI * 2;
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);
    let bestR = 6.5;
    for (const [lx, lz, pr] of local) {
      const proj = lx * ux + lz * uz;
      const perp = Math.abs(-lx * uz + lz * ux);
      const reach = pr + 3.4;
      if (perp < reach * 1.45) {
        const infl = proj + Math.sqrt(Math.max(0, (reach * 1.45) ** 2 - perp ** 2)) * 0.85;
        if (infl > bestR) bestR = infl;
      }
    }
    hull.push(bestR);
  }
  for (let s = 0; s < 5; s++) {
    hull = hull.map(
      (_, k) => 0.25 * hull[(k - 1 + N_ANG) % N_ANG] + 0.5 * hull[k] + 0.25 * hull[(k + 1) % N_ANG],
    );
  }

  province.coast = hull.map((rad, k) => {
    const ang = (k / N_ANG) * Math.PI * 2;
    return [province.rx + Math.cos(ang) * rad, province.rz + Math.sin(ang) * rad];
  });

  for (const [lx, lz, pr, p] of local) {
    p.gx = province.rx + lx;
    p.gz = province.rz + lz;
    p.plateauR = pr;
  }
}

export interface BuildTopoInput {
  graph: GraphResult;
  projects: Project[];
  sessions: SessionRecord[];
  tasks: TaskItem[];
  memoryFacts: MemoryFact[];
  memoryEdges: MemoryEdge[];
  constellations: Array<{ tag: string; name: string; state: string }>;
  relations: Relation[];
  regionOverrides?: Record<string, string>;
}

export function buildTopographyScene(input: BuildTopoInput): TopoSceneData {
  const {
    graph,
    projects,
    sessions,
    tasks,
    memoryFacts,
    memoryEdges,
    constellations,
    relations,
    regionOverrides = {},
  } = input;

  const projectById = new Map(projects.map((p) => [p.id, p]));
  const groupByKey = new Map(graph.groups.map((g) => [g.key, g]));

  // Count real sessions/threads per project
  const sessionsByProject = new Map<string, number>();
  for (const s of sessions) {
    if (!s.projectId) continue;
    sessionsByProject.set(s.projectId, (sessionsByProject.get(s.projectId) ?? 0) + 1);
  }

  // Count Graphiti / memory facts & revised tensions per project
  const unifiedFacts = buildUnifiedFacts(projects, memoryFacts);
  const factsByProject = new Map<string, { total: number; revised: number }>();
  for (const f of unifiedFacts) {
    const entry = factsByProject.get(f.projectId) ?? { total: 0, revised: 0 };
    entry.total += 1;
    if (f.revised) entry.revised += 1;
    factsByProject.set(f.projectId, entry);
  }

  // Build TopoProject list from Atlas graph project nodes
  const projectNodes = graph.nodes.filter((n) => n.type === 'project');
  const topoProjects: TopoProject[] = [];

  for (const node of projectNodes) {
    const domainProj = projectById.get(node.id) as (Project & { apiId?: string }) | undefined;
    const rawGroupKey = node.group || '~outros';
    const grp = groupByKey.get(rawGroupKey);
    const regionKey = regionOverrides[node.id] ?? rawGroupKey;
    const targetGrp = groupByKey.get(regionKey) ?? grp;

    const regionKind: TopoProject['regionKind'] =
      targetGrp?.kind === 'constellation'
        ? 'constellation'
        : regionKey.startsWith('cat:')
          ? 'category'
          : 'other';

    const regionName =
      targetGrp?.name ??
      (regionKey.startsWith('cat:') ? regionKey.slice(4) : regionKey === '~outros' ? 'Outros' : regionKey);

    const threadsCount = sessionsByProject.get(node.id) ?? 0;
    const openT = node.signals?.open ?? 0;
    const doingT = node.signals?.doing ?? 0;
    const lateT = node.signals?.late ?? 0;
    const quietDays = node.signals?.quiet_days ?? 90;
    const [pulse, recencyLabel] = recencyInfo(quietDays);
    const factInfo = factsByProject.get(node.id) ?? { total: 0, revised: 0 };

    const activityScore =
      threadsCount +
      doingT * 2 +
      openT * 0.45 +
      factInfo.total * 0.35 +
      (quietDays <= 3 ? 1.2 : 0);

    topoProjects.push({
      id: node.id,
      apiId: domainProj?.apiId,
      title: node.title,
      subtitle: node.subtitle || '',
      status: node.status,
      category: node.category || domainProj?.category || 'Geral',
      tags: node.tags || domainProj?.tags || [],
      regionId: regionKey,
      regionName,
      regionKind,
      regionTag: regionKind === 'constellation' ? regionKey : undefined,
      threadsCount,
      tasksOpen: openT,
      tasksDoing: doingT,
      tasksLate: lateT,
      quietDays,
      pulse,
      recencyLabel,
      factsCount: factInfo.total,
      revisedFactsCount: factInfo.revised,
      activityScore,
      elevationNorm: 0,
      gx: 0,
      gz: 0,
      plateauR: 2.4,
      groundY: 0,
      topY: 0,
      currentMetricVal: 0,
    });
  }

  const maxLog = Math.max(...topoProjects.map((p) => Math.log1p(p.activityScore)), 1);
  for (const p of topoProjects) {
    p.elevationNorm = Math.log1p(p.activityScore) / maxLog;
    p.currentMetricVal = p.elevationNorm;
  }

  // Group into geographic provinces
  const byRegion = new Map<string, TopoProject[]>();
  for (const p of topoProjects) {
    const arr = byRegion.get(p.regionId) ?? [];
    arr.push(p);
    byRegion.set(p.regionId, arr);
  }

  const sortedRegions = Array.from(byRegion.entries()).sort((a, b) => {
    const evA = a[1].reduce((s, p) => s + p.threadsCount + p.activityScore, 0);
    const evB = b[1].reduce((s, p) => s + p.threadsCount + p.activityScore, 0);
    return evB - evA || b[1].length - a[1].length;
  });

  const provinces: TopoProvince[] = sortedRegions.map(([key, projs], idx) => {
    const first = projs[0];
    const rr = idx === 0 ? 0 : 17.5 * Math.sqrt(idx);
    const ang = idx * GOLDEN_ANGLE + 0.5;
    const prov: TopoProvince = {
      id: key,
      key,
      kind: first.regionKind,
      name: first.regionName,
      rx: idx === 0 ? 0 : rr * Math.cos(ang),
      rz: idx === 0 ? 0 : rr * Math.sin(ang),
      radius: 10,
      coast: [],
      projectIds: [],
      projectCount: projs.length,
      activeCount: 0,
      hotCount: 0,
      totalThreads: 0,
      maxThreads: 0,
    };
    layoutProvinceProjects(prov, projs);
    return prov;
  });

  // Relax province macro positions so valleys cleanly separate every island
  for (let it = 0; it < 200; it++) {
    for (let i = 0; i < provinces.length; i++) {
      for (let j = i + 1; j < provinces.length; j++) {
        const dx = provinces[j].rx - provinces[i].rx;
        const dz = provinces[j].rz - provinces[i].rz;
        const dist = Math.hypot(dx, dz) + 1e-6;
        const minD = provinces[i].radius + provinces[j].radius + 8.5;
        if (dist < minD) {
          const push = (minD - dist) * 0.52;
          const nx = dx / dist;
          const nz = dz / dist;
          provinces[i].rx -= nx * push;
          provinces[i].rz -= nz * push;
          provinces[j].rx += nx * push;
          provinces[j].rz += nz * push;
        }
      }
    }
    for (const r of provinces) {
      r.rx *= 0.996;
      r.rz *= 0.996;
    }
  }

  // Center entire archipelago
  let worldSpan = 260;
  if (provinces.length > 0) {
    const minX = Math.min(...provinces.map((r) => r.rx - r.radius));
    const maxX = Math.max(...provinces.map((r) => r.rx + r.radius));
    const minZ = Math.min(...provinces.map((r) => r.rz - r.radius));
    const maxZ = Math.max(...provinces.map((r) => r.rz + r.radius));
    const offX = (minX + maxX) / 2;
    const offZ = (minZ + maxZ) / 2;
    worldSpan = Math.max(240, maxX - minX + 48, maxZ - minZ + 48);

    for (const r of provinces) {
      r.rx -= offX;
      r.rz -= offZ;
      layoutProvinceProjects(r, byRegion.get(r.id) ?? []);
    }
  }

  // Build rich transversal Concepts directly (without buildRealConcepts's 8-item pre-slice)
  const GENERIC_VERBS = new Set([
    'related_to',
    'relates_to',
    'uses',
    'blocks',
    'inspired_by',
    'originated_from',
    'depends_on',
    'part_of',
    'mentions',
  ]);
  const provinceNameSet = new Set(provinces.map((r) => r.name.trim().toLowerCase()));
  const constByTag = new Map(constellations.map((c) => [c.tag.toLowerCase(), c.name]));
  const topoById = new Map(topoProjects.map((p) => [p.id, p]));

  const conceptMap = new Map<
    string,
    { name: string; keywords: Set<string>; weights: Map<string, number> }
  >();
  const addConcept = (key: string, name: string, pid: string, w: number, kw?: string) => {
    if (!topoById.has(pid)) return;
    const cleanName = name.trim();
    const lower = cleanName.toLowerCase();
    if (!lower || GENERIC_VERBS.has(lower) || provinceNameSet.has(lower)) return;
    let entry = conceptMap.get(key);
    if (!entry) {
      entry = { name: cleanName, keywords: new Set(), weights: new Map() };
      conceptMap.set(key, entry);
    }
    if (kw) entry.keywords.add(kw);
    entry.weights.set(pid, (entry.weights.get(pid) ?? 0) + w);
  };

  // 1. Project tags & secondary constellations
  for (const p of topoProjects) {
    for (const rawTag of p.tags) {
      const clean = rawTag.trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      const label = constByTag.get(lower) ?? clean;
      addConcept(`tag:${lower}`, label, p.id, 2, clean);
    }
  }

  // 2. Graphiti / memoryEdges semantic labels (excluding generic relation verbs)
  for (const e of memoryEdges) {
    if (!e.label) continue;
    const label = e.label.trim();
    const key = `edge:${label.toLowerCase()}`;
    if (topoById.has(e.source)) addConcept(key, label, e.source, 2, label);
    if (topoById.has(e.target)) addConcept(key, label, e.target, 2, label);
  }

  // 3. Also pull any extra clusters from buildRealConcepts (e.g. semantic links)
  for (const c of buildRealConcepts(projects, constellations, memoryEdges, relations)) {
    if (c.id.startsWith('rel:')) continue;
    for (const cp of c.projects) {
      addConcept(c.id, c.name, cp.projectId, cp.strength, c.keywords[0]);
    }
  }

  const concepts: ConceptCluster[] = Array.from(conceptMap.entries())
    .map(([id, c]) => {
      const list = Array.from(c.weights.entries())
        .map(([projectId, strength]) => ({
          projectId,
          projectName: topoById.get(projectId)?.title ?? projectId,
          strength,
        }))
        .sort((a, b) => b.strength - a.strength);
      const distinctProvinces = new Set(
        list.map((x) => topoById.get(x.projectId)?.regionId).filter(Boolean),
      ).size;
      return {
        id,
        name: c.name,
        keywords: Array.from(c.keywords).slice(0, 6),
        projects: list,
        totalStrength: list.reduce((s, x) => s + x.strength, 0) + distinctProvinces * 3,
      };
    })
    .filter((c) => c.projects.length >= 2)
    .sort((a, b) => b.totalStrength - a.totalStrength || b.projects.length - a.projects.length)
    .slice(0, 28);

  const bridges = buildProjectBridges(concepts);

  // Merge Atlas edges + Graphiti semantic bridges into TopoArcs
  const projIdSet = new Set(topoProjects.map((p) => p.id));
  const arcMap = new Map<string, TopoArc>();
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  for (const e of graph.edges) {
    if (!projIdSet.has(e.source) || !projIdSet.has(e.target)) continue;
    const pk = pairKey(e.source, e.target);
    arcMap.set(pk, {
      id: e.id,
      source: e.source,
      target: e.target,
      origin: e.origin === 'declared' ? 'declared' : 'derived',
      label: e.origin === 'declared' ? 'Relação declarada' : e.evidence?.[0] ?? 'Conexão derivada',
      concepts: [],
      weight: e.weight || 1,
    });
  }

  for (const br of bridges) {
    if (!projIdSet.has(br.a) || !projIdSet.has(br.b)) continue;
    const pk = pairKey(br.a, br.b);
    const existing = arcMap.get(pk);
    if (existing) {
      existing.concepts = br.concepts.slice(0, 4);
      existing.weight += br.weight;
    } else {
      arcMap.set(pk, {
        id: `graphiti:${pk}`,
        source: br.a,
        target: br.b,
        origin: 'graphiti',
        label: `Graphiti · ${br.concepts.slice(0, 3).join(', ')}`,
        concepts: br.concepts.slice(0, 4),
        weight: br.weight,
      });
    }
  }

  return {
    provinces,
    projects: topoProjects,
    arcs: Array.from(arcMap.values()),
    concepts,
    worldSpan,
  };
}
