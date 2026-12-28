import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  LoaderCircle,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { MemoryEdge, MemoryFact, Project, SessionRecord, TaskItem } from '@bordo/domain';
import type { Relation } from './original/types';
import { MemoryHealthPanel } from './MemoryHealthPanel';
import type { Snapshot } from './universeModel';
import {
  HARNESS_COLOR,
  buildBezierPath,
  buildConeItems,
  buildProjectBridges,
  buildRealConcepts,
  buildUnifiedFacts,
  fmtDate,
  fmtDelta,
  normalizeHarness,
  parseTime,
  tasksForProject,
  trunc,
  type ExploreLens,
  type ExploreWindow,
  type GraphMode,
} from './graphitiGraphModel';
import './universe.css';

const TemporalCone3D = lazy(() => import('./TemporalCone3D'));

export type UniverseProps = {
  recoveredFocus?: { projectId: string; sessionId: string; source: string };
  projects: Project[];
  sessions: SessionRecord[];
  memory: MemoryEdge[];
  relations: Relation[];
  load: () => Promise<unknown>;
  open: (id: string) => void;
  readRecovered?: (s: SessionRecord) => Promise<{ role: string; text: string }[] | null>;
  session?: (s: SessionRecord) => void;
  // Enhanced optional product props from AtlasWorkspace
  memoryFacts?: MemoryFact[];
  tasks?: TaskItem[];
  constellations?: Array<{ tag: string; name: string; state: string }>;
  initialProjectId?: string | null;
  onOpenChat?: (projectId: string) => void;
  onOpenMemory?: (projectId: string) => void;
  onOpenTask?: (taskId: string) => void;
};

const KIND_COLOR: Record<string, string> = {
  event: 'var(--accent)',
  decision: 'var(--accent)',
  fact: 'var(--accent)',
  session: '#6aa7ce',
  task: '#e4ac4e',
  concept: '#ae96e6',
  peer: '#75c9a8',
  revised: '#df8260',
};

export function Universe({
  projects,
  sessions,
  memory,
  relations,
  load,
  open,
  session: openSession,
  readRecovered,
  recoveredFocus,
  memoryFacts = [],
  tasks = [],
  constellations = [],
  initialProjectId,
  onOpenChat,
  onOpenMemory,
  onOpenTask,
}: UniverseProps) {
  const [snap, setSnap] = useState<Snapshot>();
  const [loading, setLoading] = useState(false);
  const [version, reload] = useState(0);
  const [healthOpen, setHealthOpen] = useState(false);
  const healthTrigger = useRef<HTMLButtonElement>(null);

  // Recovered session reader (preserved from original Universe)
  const [reading, setReading] = useState<SessionRecord>();
  const [history, setHistory] = useState<{ role: string; text: string }[] | null>();
  const readerRef = useRef(readRecovered);
  readerRef.current = readRecovered;

  useEffect(() => {
    const readFn = readerRef.current;
    setHistory(undefined);
    if (!reading || !readFn) return;
    let alive = true;
    readFn(reading)
      .then((x) => {
        if (alive) setHistory(x);
      })
      .catch(() => {
        if (alive) setHistory(null);
      });
    return () => {
      alive = false;
    };
  }, [reading]);

  const handleOpenSession = openSession
    ? (s: SessionRecord) => {
        if (snap?.recovered?.some((x) => x.uid === s.uid)) setReading(s);
        else openSession(s);
      }
    : undefined;

  // Fetch Graphiti universe snapshot (with visibility-aware polling)
  const requestRef = useRef(load);
  requestRef.current = load;
  useEffect(() => {
    let live = true;
    setLoading(true);
    Promise.resolve(requestRef.current())
      .then((res) => {
        if (!live) return;
        if (res && typeof res === 'object') setSnap(res as Snapshot);
      })
      .catch(() => {
        // Gracefully work with local projects/facts/sessions if Graphiti snapshot is unavailable
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [version]);

  // Unified Graph State
  const [mode, setMode] = useState<GraphMode>('explore');
  const [askQuery, setAskQuery] = useState('');
  const [askOnlyLit, setAskOnlyLit] = useState(false);
  const [askSelectedId, setAskSelectedId] = useState<string | null>(null);

  // Mode 1: Explorar (Level 0 <-> Level 1)
  const [exploreLevel, setExploreLevel] = useState<0 | 1>(() =>
    recoveredFocus?.projectId || initialProjectId ? 1 : 0,
  );
  const [exploreWindow, setExploreWindow] = useState<ExploreWindow>('30d');
  const [exploreProjectId, setExploreProjectId] = useState<string>(
    () => recoveredFocus?.projectId || initialProjectId || projects[0]?.id || '',
  );
  const [exploreHoverId, setExploreHoverId] = useState<string | null>(null);
  const [exploreLens, setExploreLens] = useState<ExploreLens>('type');
  const [exploreTimePct, setExploreTimePct] = useState(100);
  const [exploreSelectedId, setExploreSelectedId] = useState<string | null>(null);
  const [explorePlaying, setExplorePlaying] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);

  // Mode 2: Conceitos
  const [conceptFocus, setConceptFocus] = useState<string>('all');
  const [conceptMinWeight, setConceptMinWeight] = useState<number>(1);
  const [conceptSelected, setConceptSelected] = useState<{ type: 'concept' | 'project'; id: string } | null>(null);

  // Mode 3: Decisões (Anatomia Causal)
  const [decisionProjectId, setDecisionProjectId] = useState<string>(
    () => recoveredFocus?.projectId || initialProjectId || projects[0]?.id || '',
  );
  const [decisionFactId, setDecisionFactId] = useState<string | null>(null);
  const [decisionOnlyRevised, setDecisionOnlyRevised] = useState(false);

  // Keep selected project valid when projects load
  useEffect(() => {
    if (!projects.length) return;
    if (!projects.some((p) => p.id === exploreProjectId)) setExploreProjectId(projects[0].id);
    if (!projects.some((p) => p.id === decisionProjectId)) setDecisionProjectId(projects[0].id);
  }, [projects, exploreProjectId, decisionProjectId]);

  // Playback timer for Explore timeline scrubber
  useEffect(() => {
    if (!explorePlaying) return;
    const id = window.setInterval(() => {
      setExploreTimePct((prev) => {
        if (prev >= 100) {
          setExplorePlaying(false);
          return 100;
        }
        return Math.min(100, prev + 5);
      });
    }, 340);
    return () => window.clearInterval(id);
  }, [explorePlaying]);

  // Derived real data structures
  const visibleProjects = useMemo(
    () => projects.filter((p) => !p.portfolioHidden && !p.private),
    [projects],
  );

  const unifiedFacts = useMemo(
    () => buildUnifiedFacts(visibleProjects, memoryFacts),
    [visibleProjects, memoryFacts],
  );

  const concepts = useMemo(
    () => buildRealConcepts(visibleProjects, constellations, memory, relations, snap),
    [visibleProjects, constellations, memory, relations, snap],
  );

  const projectBridges = useMemo(() => buildProjectBridges(concepts), [concepts]);

  const coneItems = useMemo(
    () => buildConeItems(visibleProjects, unifiedFacts, sessions),
    [visibleProjects, unifiedFacts, sessions],
  );

  const topTwoNames = useMemo(() => {
    const scored = visibleProjects
      .map((p) => ({
        name: p.name,
        score:
          unifiedFacts.filter((f) => f.projectId === p.id).length +
          sessions.filter((s) => s.projectId === p.id).length,
      }))
      .sort((a, b) => b.score - a.score);
    return [scored[0]?.name || 'Bordo', scored[1]?.name || 'Cardus'];
  }, [visibleProjects, unifiedFacts, sessions]);

  const quickPrompts = useMemo(
    () => [
      `O que mudou recentemente em ${topTwoNames[0]} e ${topTwoNames[1]}?`,
      'Quais decisões foram revisadas nos últimos dias?',
      concepts[0] ? `Onde estamos trabalhando em ${concepts[0].name}?` : 'Quais projetos estão mais ativos?',
    ],
    [topTwoNames, concepts],
  );

  const hasAsk = askQuery.trim().length > 0;

  const jumpToExplore = (projectId: string) => {
    setAskQuery('');
    setMode('explore');
    setExploreProjectId(projectId);
    setExploreLevel(1);
    setExploreHoverId(null);
    setExploreSelectedId(null);
  };

  const jumpToDecision = (projectId: string, factId?: string) => {
    setAskQuery('');
    setMode('decisions');
    setDecisionProjectId(projectId);
    setDecisionFactId(factId || null);
  };

  // =========================================================================
  // SUBGRAPH: CONVERSATIONAL EVIDENCE MODE (WHEN USER TYPES A QUESTION)
  // =========================================================================
  const askData = useMemo(() => {
    if (!hasAsk) return null;
    const stop = new Set([
      'o', 'a', 'os', 'as', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'e', 'ou',
      'que', 'foi', 'foram', 'quais', 'onde', 'estamos', 'com', 'para', 'por', 'um', 'uma',
      'nos', 'recentemente', 'ultimos', 'últimos', 'dias', 'mais', 'ativos', 'trabalhando',
    ]);
    const tokens = askQuery
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !stop.has(w));
    const wantsRev = tokens.some((t) => t.startsWith('revis') || t.startsWith('mud') || t.startsWith('decis'));

    const scoreText = (text: string) => {
      if (!tokens.length) return 1;
      const hay = text.toLowerCase();
      let s = 0;
      tokens.forEach((t) => {
        if (hay.includes(t)) s += 1;
      });
      return s;
    };

    const evidence: Array<{
      id: string;
      factId?: string;
      session?: SessionRecord;
      projectId: string;
      projectName: string;
      kind: string;
      revised: boolean;
      title: string;
      detail: string;
      at: string;
      score: number;
    }> = [];
    const litIds = new Set<string>();

    visibleProjects.forEach((p) => {
      let pHit = scoreText(`${p.name} ${p.category || ''} ${(p.tags || []).join(' ')}`);
      unifiedFacts
        .filter((f) => f.projectId === p.id)
        .forEach((f) => {
          let s = scoreText(`${f.title} ${f.detail} ${p.name}`);
          if (wantsRev && f.revised) s += 3;
          if (s > 0) {
            pHit += s;
            evidence.push({
              id: `ev-${f.id}`,
              factId: f.id,
              projectId: p.id,
              projectName: p.name,
              kind: f.revised ? 'revisão' : f.kind,
              revised: f.revised,
              title: f.title,
              detail: f.detail,
              at: f.at,
              score: s,
            });
          }
        });
      if (!wantsRev) {
        sessions
          .filter((s) => s.projectId === p.id)
          .slice(0, 12)
          .forEach((sObj) => {
            const s = scoreText(`${sObj.title} ${sObj.preview} ${p.name} ${sObj.tool}`);
            if (s > 0) {
              pHit += s;
              evidence.push({
                id: `se-${sObj.uid}`,
                session: sObj,
                projectId: p.id,
                projectName: p.name,
                kind: `sessão · ${sObj.tool}`,
                revised: false,
                title: sObj.title || sObj.preview || 'Sessão',
                detail: sObj.preview || sObj.title || '',
                at: sObj.updatedAt,
                score: s,
              });
            }
          });
      }
      if (pHit > 0) litIds.add(p.id);
    });

    evidence.sort((a, b) => b.score - a.score);
    const topEv = evidence.slice(0, 14).map((e, i) => ({ ...e, num: i + 1 }));
    const litProjects = visibleProjects.filter((p) => litIds.has(p.id)).slice(0, 10);
    const dimProjects = askOnlyLit ? [] : visibleProjects.filter((p) => !litIds.has(p.id)).slice(0, 12);

    return { evidence, topEv, litIds, litProjects, dimProjects };
  }, [hasAsk, askQuery, askOnlyLit, visibleProjects, unifiedFacts, sessions]);

  // =========================================================================
  // MODE 1 DATA: EXPLORAR LEVEL 0 (SCALES TO 268+ PROJECTS!)
  // =========================================================================
  const exploreL0Data = useMemo(() => {
    if (hasAsk || mode !== 'explore' || exploreLevel !== 0) return null;
    const now = Date.now();
    const winDays = exploreWindow === '14d' ? 14 : exploreWindow === '30d' ? 30 : 3650;
    const minCutoff = now - winDays * 86_400_000;

    const factsByProj = new Map<string, typeof unifiedFacts>();
    unifiedFacts.forEach((f) => {
      const arr = factsByProj.get(f.projectId) || [];
      arr.push(f);
      factsByProj.set(f.projectId, arr);
    });
    const sessByProj = new Map<string, SessionRecord[]>();
    sessions.forEach((s) => {
      const arr = sessByProj.get(s.projectId) || [];
      arr.push(s);
      sessByProj.set(s.projectId, arr);
    });

    const scored = visibleProjects
      .map((p) => {
        const pf = factsByProj.get(p.id) || [];
        const ps = sessByProj.get(p.id) || [];
        const lastTs = Math.max(parseTime(p.lastActivityAt), pf[0]?.ts || 0, parseTime(ps[0]?.updatedAt));
        const revCount = pf.filter((f) => f.revised).length;
        const hCounts: Record<string, number> = {};
        ps.forEach((s) => {
          const h = normalizeHarness(s.tool);
          hCounts[h] = (hCounts[h] || 0) + 1;
        });
        const domHarness = Object.entries(hCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Hermes';
        return {
          ...p,
          factsVis: pf,
          sessVis: ps,
          revCount,
          domHarness,
          lastTs,
          weight: pf.length + ps.length,
        };
      })
      .sort((a, b) => b.weight - a.weight || b.lastTs - a.lastTs);

    // If user chose 'all' and there are > 20 projects and no expanded category, group by Category/Constellation!
    const useCategoryGrouping = exploreWindow === 'all' && scored.length > 20 && !expandedCategory;
    if (useCategoryGrouping) {
      const catMap = new Map<string, typeof scored>();
      scored.forEach((p) => {
        const cat = (p.category || 'Outros').trim();
        const arr = catMap.get(cat) || [];
        arr.push(p);
        catMap.set(cat, arr);
      });
      const categories = Array.from(catMap.entries())
        .map(([name, list]) => ({
          name,
          projects: list,
          totalFacts: list.reduce((s, p) => s + p.factsVis.length, 0),
          totalRev: list.reduce((s, p) => s + p.revCount, 0),
          totalWeight: list.reduce((s, p) => s + p.weight, 0),
        }))
        .sort((a, b) => b.projects.length - a.projects.length)
        .slice(0, 12);
      return { kind: 'categories' as const, categories, totalProjects: scored.length };
    }

    let pool = expandedCategory
      ? scored.filter((p) => (p.category || 'Outros').trim() === expandedCategory)
      : scored.filter((p) => p.lastTs >= minCutoff || p.weight > 0);
    if (!pool.length) pool = scored;
    const shown = pool.slice(0, 12);

    const W = 880;
    const H = 550;
    const cols = 4;
    const rows = 3;
    const padX = 118;
    const padY = 92;
    const cellW = (W - padX * 2) / (cols - 1);
    const cellH = (H - padY * 2) / (rows - 1);
    const slotOrder = [5, 6, 1, 2, 9, 10, 4, 7, 0, 3, 8, 11];

    const pNodes = shown.map((p, idx) => {
      const slot = slotOrder[idx % slotOrder.length];
      const col = slot % cols;
      const row = Math.floor(slot / cols);
      const x = padX + col * cellW + (row % 2 === 1 ? 18 : -14) + ((idx % 3) - 1) * 10;
      const y = padY + row * cellH + (col % 2 === 1 ? -14 : 14);
      const r = 6.5 + Math.min(8.5, Math.sqrt(Math.max(1, p.weight)) * 1.4);
      return { ...p, x, y, r };
    });

    const idSet = new Set(pNodes.map((p) => p.id));
    const pEdges = projectBridges
      .filter((e) => idSet.has(e.a) && idSet.has(e.b))
      .map((e) => ({
        ...e,
        source: pNodes.find((p) => p.id === e.a)!,
        target: pNodes.find((p) => p.id === e.b)!,
      }));

    return { kind: 'projects' as const, pNodes, pEdges, totalProjects: scored.length };
  }, [hasAsk, mode, exploreLevel, exploreWindow, expandedCategory, visibleProjects, unifiedFacts, sessions, projectBridges]);

  // =========================================================================
  // MODE 1 DATA: EXPLORAR LEVEL 1 (EGO SEMÂNTICO 4 QUADRANTES)
  // =========================================================================
  const exploreL1Data = useMemo(() => {
    if (hasAsk || mode !== 'explore' || exploreLevel !== 1) return null;
    const project = visibleProjects.find((p) => p.id === exploreProjectId) || visibleProjects[0];
    if (!project) return null;

    const factsAll = unifiedFacts
      .filter((f) => f.projectId === project.id)
      .slice(0, 18)
      .map((f) => ({
        id: `fact-${f.id}`,
        factId: f.id,
        quad: 'facts' as const,
        kind: f.revised ? 'revised' : 'event',
        title: f.title,
        detail: f.detail,
        harness: f.harness,
        revised: f.revised,
        at: f.at,
        ts: f.ts,
      }));

    const sessionsAll = sessions
      .filter((s) => s.projectId === project.id)
      .sort((a, b) => parseTime(b.updatedAt) - parseTime(a.updatedAt))
      .slice(0, 10)
      .map((s) => ({
        id: `sess-${s.uid}`,
        session: s,
        quad: 'sessions' as const,
        kind: 'session',
        title: s.title || s.preview || 'Sessão',
        detail: s.preview || s.title || '',
        harness: normalizeHarness(s.tool),
        revised: false,
        at: s.updatedAt,
        ts: parseTime(s.updatedAt),
      }));

    const temporalAll = [...factsAll, ...sessionsAll].sort((a, b) => a.ts - b.ts);
    const tsList = temporalAll.map((x) => x.ts).filter(Boolean);
    const minTs = tsList.length ? Math.min(...tsList) : Date.now() - 86_400_000 * 14;
    const maxTs = tsList.length ? Math.max(...tsList) : Date.now();
    const cutoffTs = minTs + (maxTs - minTs) * (exploreTimePct / 100);

    const factsVis = factsAll.filter((n) => !n.ts || n.ts <= cutoffTs + 1000);
    const sessionsVis = sessionsAll.filter((n) => !n.ts || n.ts <= cutoffTs + 1000);

    const outputs = tasksForProject(tasks, project.id)
      .slice(0, 8)
      .map((t) => ({
        id: `task-${t.id}`,
        taskId: t.id,
        quad: 'outputs' as const,
        kind: 'task',
        title: t.title,
        detail: `Tarefa (${t.status})`,
        harness: 'Hermes',
        revised: false,
        at: t.updatedAt || project.lastActivityAt,
        ts: maxTs,
      }));

    const projConcepts = concepts
      .filter((c) => c.projects.some((cp) => cp.projectId === project.id))
      .slice(0, 5)
      .map((c) => ({
        id: `concept-${c.id}`,
        quad: 'concepts' as const,
        kind: 'concept',
        title: c.name,
        detail: `Tema compartilhado (${c.totalStrength}×) · ${c.keywords.join(', ')}`,
        harness: 'Hermes',
        revised: false,
        peers: c.projects.filter((cp) => cp.projectId !== project.id),
        at: project.lastActivityAt,
        ts: maxTs,
      }));

    const peerMap = new Map<
      string,
      {
        id: string;
        peerProjectId: string;
        quad: 'peers';
        kind: 'peer';
        title: string;
        detail: string;
        viaConceptIds: string[];
        harness: string;
        revised: boolean;
        at: string;
        ts: number;
      }
    >();
    projConcepts.forEach((cn) => {
      cn.peers.slice(0, 3).forEach((peer) => {
        const ex = peerMap.get(peer.projectId);
        if (!ex) {
          peerMap.set(peer.projectId, {
            id: `peer-${peer.projectId}`,
            peerProjectId: peer.projectId,
            quad: 'peers',
            kind: 'peer',
            title: peer.projectName,
            detail: `Conectado via "${cn.title}" (${peer.strength}×).`,
            viaConceptIds: [cn.id],
            harness: 'Hermes',
            revised: false,
            at: project.lastActivityAt,
            ts: maxTs,
          });
        } else {
          ex.viaConceptIds.push(cn.id);
        }
      });
    });
    const peerNodes = Array.from(peerMap.values()).slice(0, 6);

    const cx = 440;
    const cy = 275;
    type Placed = {
      id: string;
      quad: string;
      kind: string;
      title: string;
      detail: string;
      harness: string;
      revised: boolean;
      at: string;
      ts: number;
      factId?: string;
      taskId?: string;
      peerProjectId?: string;
      viaConceptIds?: string[];
      session?: SessionRecord;
      x: number;
      y: number;
      rad: number;
    };

    const placeArc = <T extends { id: string }>(
      list: T[],
      startDeg: number,
      endDeg: number,
      rIn: number,
      rOut: number,
    ): Array<T & { x: number; y: number; rad: number }> =>
      list.map((n, i) => {
        const frac = list.length <= 1 ? 0.5 : i / (list.length - 1);
        const rad = ((startDeg + frac * (endDeg - startDeg)) * Math.PI) / 180;
        const r = list.length > 6 ? (i % 2 === 0 ? rIn : rOut) : (rIn + rOut) / 2;
        return { ...n, x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r, rad };
      });

    const pFacts = placeArc(factsVis, -78, -10, 124, 172);
    const pSessions = placeArc(sessionsVis, 16, 76, 128, 170);
    const pOutputs = placeArc(outputs, 108, 166, 128, 166);
    const pConcepts = placeArc(projConcepts, 200, 252, 132, 146);
    const pPeers = placeArc(peerNodes, 192, 260, 222, 232);

    const allNodes: Placed[] = [...pFacts, ...pSessions, ...pOutputs, ...pConcepts, ...pPeers];

    // Sparkline buckets
    const buckets = Array.from({ length: 24 }, () => ({ count: 0, rev: false }));
    temporalAll.forEach((item) => {
      const i = Math.min(23, Math.max(0, Math.floor(((item.ts - minTs) / Math.max(1, maxTs - minTs)) * 24)));
      buckets[i].count += 1;
      if (item.revised) buckets[i].rev = true;
    });
    const maxB = Math.max(1, ...buckets.map((b) => b.count));

    return {
      project,
      cx,
      cy,
      pFacts,
      pSessions,
      pOutputs,
      pConcepts,
      pPeers,
      allNodes,
      buckets,
      maxB,
      cutoffTs,
    };
  }, [hasAsk, mode, exploreLevel, visibleProjects, exploreProjectId, unifiedFacts, sessions, tasks, concepts, exploreTimePct]);

  // =========================================================================
  // MODE 2 DATA: CONCEITOS (FORCE-DIRECTED)
  // =========================================================================
  const conceptsLayout = useMemo(() => {
    if (hasAsk || mode !== 'concepts') return null;
    const W = 880;
    const H = 550;
    const cx = W / 2;
    const cy = H / 2;

    type CNode = {
      type: 'concept';
      id: string;
      data: (typeof concepts)[number];
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
    };
    type PNode = {
      type: 'project';
      id: string;
      data: Project;
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      linkedCount: number;
    };

    const cNodes: CNode[] = concepts.map((c, i) => {
      const a = (i / Math.max(concepts.length, 1)) * Math.PI * 2 - Math.PI / 2;
      return {
        type: 'concept',
        id: c.id,
        data: c,
        x: cx + Math.cos(a) * 190,
        y: cy + Math.sin(a) * 140,
        vx: 0,
        vy: 0,
        r: 20 + Math.min(10, Math.sqrt(c.totalStrength || 1) * 1.8),
      };
    });

    const connectedProjIds = new Set<string>();
    concepts.forEach((c) =>
      c.projects.forEach((cp) => {
        if (cp.strength >= conceptMinWeight) connectedProjIds.add(cp.projectId);
      }),
    );

    const pPool = visibleProjects.filter((p) => connectedProjIds.has(p.id)).slice(0, 22);
    const pNodes: PNode[] = pPool.map((p, i) => {
      const linked = cNodes.filter((cn) =>
        cn.data.projects.some((cp) => cp.projectId === p.id && cp.strength >= conceptMinWeight),
      );
      const sx = linked.length
        ? linked.reduce((acc, n) => acc + n.x, 0) / linked.length + ((i % 3) - 1) * 36
        : cx + Math.cos((i / Math.max(pPool.length, 1)) * Math.PI * 2) * 310;
      const sy = linked.length
        ? linked.reduce((acc, n) => acc + n.y, 0) / linked.length + (((i + 1) % 3) - 1) * 32
        : cy + Math.sin((i / Math.max(pPool.length, 1)) * Math.PI * 2) * 195;
      return { type: 'project', id: p.id, data: p, x: sx, y: sy, vx: 0, vy: 0, r: 10, linkedCount: linked.length };
    });

    const nodes: Array<CNode | PNode> = [...cNodes, ...pNodes];
    const edges: Array<{ source: CNode; target: PNode; strength: number }> = [];
    cNodes.forEach((cn) => {
      cn.data.projects.forEach((cp) => {
        if (cp.strength < conceptMinWeight) return;
        const pn = pNodes.find((x) => x.id === cp.projectId);
        if (pn) edges.push({ source: cn, target: pn, strength: cp.strength });
      });
    });

    for (let it = 0; it < 75; it++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const minD =
            a.type === 'concept' && b.type === 'concept'
              ? 185
              : a.type === 'concept' || b.type === 'concept'
                ? 82
                : 70;
          if (d < minD) {
            const f = ((minD - d) / d) * 0.22;
            a.vx -= dx * f;
            a.vy -= dy * f;
            b.vx += dx * f;
            b.vy += dy * f;
          }
        }
      }
      edges.forEach((e) => {
        const dx = e.target.x - e.source.x;
        const dy = e.target.y - e.source.y;
        const d = Math.hypot(dx, dy) || 1;
        const pull = ((d - Math.max(74, 124 - e.strength * 8)) / d) * 0.05;
        e.source.vx += dx * pull * 0.25;
        e.source.vy += dy * pull * 0.25;
        e.target.vx -= dx * pull * 0.85;
        e.target.vy -= dy * pull * 0.85;
      });
      nodes.forEach((n) => {
        n.vx += (cx - n.x) * 0.004;
        n.vy += (cy - n.y) * 0.004;
        n.x = Math.max(82, Math.min(W - 82, n.x + n.vx));
        n.y = Math.max(54, Math.min(H - 54, n.y + n.vy));
        n.vx *= 0.65;
        n.vy *= 0.65;
      });
    }

    return { W, H, cNodes, pNodes, edges };
  }, [hasAsk, mode, concepts, visibleProjects, conceptMinWeight]);

  // =========================================================================
  // RENDER
  // =========================================================================
  return (
    <div className="flex flex-1 flex-col gap-3">
      {/* Unified Command & Mode Bar */}
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex min-w-[260px] flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-accent" />
            <input
              type="text"
              value={askQuery}
              onChange={(e) => {
                setAskQuery(e.target.value);
                setAskSelectedId(null);
              }}
              placeholder="Pergunte ao Graphiti ou procure um projeto, tema ou decisão…"
              className="w-full rounded-lg border border-line bg-background py-1.5 pl-8 pr-8 text-xs text-foreground outline-none focus:border-accent"
            />
            {hasAsk && (
              <button
                type="button"
                onClick={() => {
                  setAskQuery('');
                  setAskSelectedId(null);
                }}
                className="absolute right-2 rounded-full p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                title="Limpar pergunta"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex rounded-lg border border-line bg-background p-0.5">
            {(
              [
                ['explore', 'Explorar'],
                ['concepts', 'Conceitos'],
                ['decisions', 'Decisões'],
                ['cone3d', 'Cone 3D'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setAskQuery('');
                  setMode(id);
                }}
                className={`rounded-md px-2.5 py-1 text-xs transition ${
                  !hasAsk && mode === id
                    ? 'bg-accent text-white font-medium'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            ref={healthTrigger}
            type="button"
            onClick={() => setHealthOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-background px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground"
            title="Saúde e sincronização do Graphiti"
          >
            {loading ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5 text-accent" />}
            <span>Saúde</span>
          </button>

          <button
            type="button"
            onClick={() => reload((v) => v + 1)}
            className="rounded-lg border border-line bg-background p-1.5 text-muted-foreground hover:text-foreground"
            title="Atualizar grafo"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Quick prompts */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Perguntas rápidas
          </span>
          {quickPrompts.map((qText) => (
            <button
              key={qText}
              type="button"
              onClick={() => {
                setAskQuery(qText);
                setAskSelectedId(null);
              }}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                askQuery === qText
                  ? 'border-accent bg-accent/15 text-foreground'
                  : 'border-line bg-background text-muted-foreground hover:border-accent/50 hover:text-foreground'
              }`}
            >
              {qText}
            </button>
          ))}
        </div>
      </div>

      {/* Preserved MemoryHealthPanel popover */}
      {healthOpen && snap?.health && (
        <div className="rounded-xl border border-line bg-card p-3">
          <MemoryHealthPanel
            health={snap.health}
            names={new Map(projects.map((p) => [p.id, p.name]))}
            close={() => setHealthOpen(false)}
            choose={(pid) => {
              setHealthOpen(false);
              jumpToExplore(pid);
            }}
          />
        </div>
      )}

      {/* =================================================================
          ACTIVE VIEW: CONVERSATIONAL EVIDENCE SUBGRAPH
          ================================================================= */}
      {hasAsk && askData && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line bg-card px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
              {askData.evidence.length} evidências em {askData.litIds.size} projeto(s)
            </span>
            <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
              <button
                type="button"
                onClick={() => setAskOnlyLit(false)}
                className={`rounded-md px-2.5 py-1 text-xs ${!askOnlyLit ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground'}`}
              >
                Com contexto
              </button>
              <button
                type="button"
                onClick={() => setAskOnlyLit(true)}
                className={`rounded-md px-2.5 py-1 text-xs ${askOnlyLit ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground'}`}
              >
                Só evidências
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAskQuery('')}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Voltar
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_350px]">
            <div className="overflow-hidden rounded-xl border border-line bg-card">
              {(() => {
                const W = 880;
                const H = 540;
                const cx = 440;
                const cy = 270;
                const pPlaced: Array<Project & { x: number; y: number; lit: boolean }> = [];
                askData.litProjects.forEach((p, i) => {
                  const a = (i / Math.max(askData.litProjects.length, 1)) * Math.PI * 2 - Math.PI / 4;
                  const rx = askData.litProjects.length === 1 ? 0 : askData.litProjects.length <= 3 ? 165 : 195;
                  const ry = askData.litProjects.length === 1 ? 0 : askData.litProjects.length <= 3 ? 108 : 126;
                  pPlaced.push({ ...p, x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, lit: true });
                });
                askData.dimProjects.forEach((p, i) => {
                  const a = (i / Math.max(askData.dimProjects.length, 1)) * Math.PI * 2;
                  pPlaced.push({ ...p, x: cx + Math.cos(a) * 370, y: cy + Math.sin(a) * 232, lit: false });
                });

                const evByProj = new Map<string, typeof askData.topEv>();
                askData.topEv.forEach((ev) => {
                  const arr = evByProj.get(ev.projectId) || [];
                  arr.push(ev);
                  evByProj.set(ev.projectId, arr);
                });

                const evPlaced: Array<(typeof askData.topEv)[number] & { px: number; py: number; x: number; y: number }> = [];
                evByProj.forEach((list, pid) => {
                  const parent = pPlaced.find((x) => x.id === pid);
                  if (!parent) return;
                  const baseA = Math.atan2(parent.y - cy, parent.x - cx);
                  list.forEach((ev, i) => {
                    const spread = list.length <= 1 ? 0 : (i / (list.length - 1) - 0.5) * 1.9;
                    const ang = baseA + spread;
                    const dist = 76 + (i % 2) * 30;
                    evPlaced.push({
                      ...ev,
                      px: parent.x,
                      py: parent.y,
                      x: Math.max(66, Math.min(W - 66, parent.x + Math.cos(ang) * dist)),
                      y: Math.max(44, Math.min(H - 44, parent.y + Math.sin(ang) * dist)),
                    });
                  });
                });

                const selEv = askData.topEv.find((e) => e.id === askSelectedId) || askData.topEv[0] || null;

                return (
                  <svg viewBox={`0 0 ${W} ${H}`} className="block h-[540px] w-full select-none">
                    <defs>
                      {evPlaced.map((ev, idx) => {
                        const col = ev.revised ? '#df8260' : ev.kind.startsWith('sessão') ? '#6aa7ce' : 'var(--accent)';
                        const isSel = selEv?.id === ev.id;
                        const op = isSel ? 0.95 : 0.56;
                        return (
                          <linearGradient key={ev.id} id={`ask-g-${idx}`} gradientUnits="userSpaceOnUse" x1={ev.px} y1={ev.py} x2={ev.x} y2={ev.y}>
                            <stop offset="0%" stopColor="var(--accent)" stopOpacity={op * 0.9} />
                            <stop offset="100%" stopColor={col} stopOpacity={op} />
                          </linearGradient>
                        );
                      })}
                    </defs>

                    {evPlaced.map((ev, idx) => {
                      const isSel = selEv?.id === ev.id;
                      const col = ev.revised ? '#df8260' : ev.kind.startsWith('sessão') ? '#6aa7ce' : 'var(--accent)';
                      const b = buildBezierPath(ev.px, ev.py, ev.x, ev.y, 18, 11, idx % 2 === 0 ? 0.16 : -0.16);
                      return (
                        <g key={`e-${ev.id}`}>
                          <path
                            d={b.d}
                            fill="none"
                            stroke={`url(#ask-g-${idx})`}
                            strokeWidth={isSel ? 2.4 : 1.5}
                            strokeLinecap="round"
                            strokeDasharray={ev.revised ? '4 4' : undefined}
                          />
                          <circle cx={b.ex} cy={b.ey} r={2.2} fill={col} />
                        </g>
                      );
                    })}

                    {pPlaced.filter((p) => !p.lit).map((p) => (
                      <g key={p.id} opacity={0.18} className="cursor-pointer" onClick={() => jumpToExplore(p.id)}>
                        <circle cx={p.x} cy={p.y} r={6.5} fill="var(--bg-subtle)" stroke="var(--text-dim)" strokeWidth={1.2} />
                        <text x={p.x} y={p.y + 16} fontSize={9.5} textAnchor="middle" fill="currentColor">
                          {trunc(p.name, 16)}
                        </text>
                      </g>
                    ))}

                    {evPlaced.map((ev) => {
                      const isSel = selEv?.id === ev.id;
                      const col = ev.revised ? '#df8260' : ev.kind.startsWith('sessão') ? '#6aa7ce' : 'var(--accent)';
                      return (
                        <g key={ev.id} className="cursor-pointer" onClick={() => setAskSelectedId(ev.id)}>
                          {isSel && <circle cx={ev.x} cy={ev.y} r={16} fill={col} fillOpacity={0.2} stroke={col} strokeWidth={1.5} />}
                          <circle cx={ev.x} cy={ev.y} r={10.5} fill="var(--card)" stroke={col} strokeWidth={2} />
                          <text x={ev.x} y={ev.y + 3.5} fontSize={9} fontWeight={600} textAnchor="middle" fill={col}>
                            {ev.num}
                          </text>
                        </g>
                      );
                    })}

                    {pPlaced.filter((p) => p.lit).map((p) => (
                      <g key={p.id} className="cursor-pointer" onClick={() => jumpToExplore(p.id)}>
                        <circle cx={p.x} cy={p.y} r={24} fill="var(--accent)" fillOpacity={0.12} />
                        <circle cx={p.x} cy={p.y} r={16.5} fill="var(--card)" stroke="var(--accent)" strokeWidth={2.2} />
                        <text x={p.x} y={p.y + 29} fontSize={11.5} fontWeight={600} textAnchor="middle" fill="currentColor" style={{ fontFamily: 'var(--font-serif)' }}>
                          {trunc(p.name.replace(/ · .*$/, ''), 20)}
                        </text>
                      </g>
                    ))}
                  </svg>
                );
              })()}
            </div>

            <aside className="flex max-h-[560px] flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-card p-3.5">
              <div className="rounded-lg border border-accent/30 border-l-2 border-l-accent bg-background/60 p-2.5 text-xs leading-relaxed">
                Encontrei <strong>{askData.evidence.length} evidências</strong> em{' '}
                <strong>{askData.litIds.size} projeto(s)</strong>.{' '}
                {askData.topEv.slice(0, 5).map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setAskSelectedId(ev.id)}
                    className="mx-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-400"
                  >
                    [{ev.num}] {trunc(ev.projectName, 10)}
                  </button>
                ))}
              </div>

              {(() => {
                const selEv = askData.topEv.find((e) => e.id === askSelectedId) || askData.topEv[0] || null;
                if (!selEv) return <p className="text-xs text-muted-foreground">Nenhuma evidência encontrada.</p>;
                return (
                  <>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Evidência [{selEv.num}] · {selEv.projectName}
                    </div>
                    <h3 className="font-serif text-base font-medium text-foreground">{selEv.title}</h3>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] text-accent">
                        {selEv.kind}
                      </span>
                      <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {fmtDate(selEv.at)}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">{selEv.detail}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {selEv.factId && (
                        <button
                          type="button"
                          onClick={() => jumpToDecision(selEv.projectId, selEv.factId)}
                          className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Ver anatomia causal →
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => jumpToExplore(selEv.projectId)}
                        className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                      >
                        Explorar projeto
                      </button>
                      {onOpenChat && (
                        <button
                          type="button"
                          onClick={() => onOpenChat(selEv.projectId)}
                          className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                        >
                          <Sparkles className="h-3 w-3 text-accent" /> Aprofundar com Hermes
                        </button>
                      )}
                    </div>
                  </>
                );
              })()}

              <div className="flex flex-col gap-1.5">
                {askData.topEv.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setAskSelectedId(ev.id)}
                    className={`rounded-lg border p-2 text-left ${
                      (askSelectedId || askData.topEv[0]?.id) === ev.id
                        ? 'border-accent bg-accent/10'
                        : 'border-line bg-background/50 hover:border-foreground/20'
                    }`}
                  >
                    <div className="text-xs font-medium text-foreground">
                      [{ev.num}] {trunc(ev.title, 62)}
                    </div>
                    <div className="mt-0.5 flex justify-between font-mono text-[10px] text-muted-foreground">
                      <span>{ev.projectName}</span>
                      <span>{fmtDate(ev.at)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* =================================================================
          MODE 1: EXPLORAR — LEVEL 0 (PANORAMA EDITORIAL)
          ================================================================= */}
      {!hasAsk && mode === 'explore' && exploreLevel === 0 && exploreL0Data && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {expandedCategory && (
              <button
                type="button"
                onClick={() => setExpandedCategory(null)}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Todas as categorias
              </button>
            )}
            <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
              {(
                [
                  ['14d', 'Ativos 14d'],
                  ['30d', 'Ativos 30d'],
                  ['all', `Todos (${exploreL0Data.totalProjects})`],
                ] as const
              ).map(([w, label]) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    setExploreWindow(w);
                    setExpandedCategory(null);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs ${
                    exploreWindow === w ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {exploreL0Data.kind === 'projects' && (
              <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
                {(
                  [
                    ['type', 'Atividade'],
                    ['harness', 'Harness'],
                    ['tension', 'Revisões'],
                  ] as const
                ).map(([l, label]) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setExploreLens(l)}
                    className={`rounded-md px-2.5 py-1 text-xs ${
                      exploreLens === l ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {exploreL0Data.kind === 'categories' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {exploreL0Data.categories.map((cat) => (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setExpandedCategory(cat.name)}
                  className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4 text-left transition hover:border-accent"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-serif text-base font-medium text-foreground">{cat.name}</span>
                    <span className="rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] text-accent">
                      {cat.projects.length} projetos
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {cat.totalFacts} fatos · {cat.totalRev} revisões
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {cat.projects
                      .slice(0, 4)
                      .map((p) => p.name)
                      .join(', ')}
                    {cat.projects.length > 4 ? ` +${cat.projects.length - 4}` : ''}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="overflow-hidden rounded-xl border border-line bg-card">
                <svg
                  viewBox="0 0 880 550"
                  className="block h-[550px] w-full select-none"
                  onMouseLeave={() => setExploreHoverId(null)}
                >
                  <defs>
                    {exploreL0Data.pEdges.map((e, idx) => {
                      const lit = exploreHoverId && (e.a === exploreHoverId || e.b === exploreHoverId);
                      const op = exploreHoverId ? (lit ? 0.72 : 0.03) : 0.11;
                      return (
                        <linearGradient key={`${e.a}-${e.b}`} id={`l0g-${idx}`} gradientUnits="userSpaceOnUse" x1={e.source.x} y1={e.source.y} x2={e.target.x} y2={e.target.y}>
                          <stop offset="0%" stopColor={lit ? 'var(--accent)' : 'currentColor'} stopOpacity={op} />
                          <stop offset="100%" stopColor={lit ? '#ae96e6' : 'currentColor'} stopOpacity={op} />
                        </linearGradient>
                      );
                    })}
                  </defs>

                  <circle cx={440} cy={275} r={140} fill="none" stroke="currentColor" strokeOpacity={0.07} strokeDasharray="2 8" />
                  <circle cx={440} cy={275} r={264} fill="none" stroke="currentColor" strokeOpacity={0.05} strokeDasharray="2 10" />

                  {exploreL0Data.pEdges.map((e, idx) => {
                    const lit = exploreHoverId && (e.a === exploreHoverId || e.b === exploreHoverId);
                    const b = buildBezierPath(e.source.x, e.source.y, e.target.x, e.target.y, e.source.r, e.target.r, 0.14);
                    return (
                      <path
                        key={`${e.a}-${e.b}`}
                        d={b.d}
                        fill="none"
                        stroke={`url(#l0g-${idx})`}
                        strokeWidth={lit ? 1.9 : 1}
                        strokeLinecap="round"
                      />
                    );
                  })}

                  {exploreL0Data.pNodes.map((p) => {
                    const isHov = exploreHoverId === p.id;
                    const isNeigh =
                      !exploreHoverId ||
                      exploreHoverId === p.id ||
                      exploreL0Data.pEdges.some(
                        (e) =>
                          (e.a === exploreHoverId && e.b === p.id) ||
                          (e.b === exploreHoverId && e.a === p.id),
                      );
                    const lensDim = exploreLens === 'tension' && p.revCount === 0 ? 0.24 : 1;
                    const op = (isNeigh ? 1 : 0.22) * lensDim;
                    const accent =
                      exploreLens === 'harness'
                        ? HARNESS_COLOR[p.domHarness] || 'var(--accent)'
                        : exploreLens === 'tension'
                          ? p.revCount > 0
                            ? '#df8260'
                            : 'var(--muted-foreground)'
                          : 'var(--accent)';
                    const sub =
                      exploreLens === 'tension' && p.revCount > 0
                        ? `${p.revCount} revisões`
                        : `${p.factsVis.length} fatos · ${p.sessVis.length} sess.`;

                    return (
                      <g
                        key={p.id}
                        opacity={op}
                        className="cursor-pointer"
                        onMouseEnter={() => setExploreHoverId(p.id)}
                        onClick={() => jumpToExplore(p.id)}
                      >
                        <circle cx={p.x} cy={p.y} r={p.r + (isHov ? 14 : 9)} fill={accent} fillOpacity={isHov ? 0.22 : 0.09} />
                        {p.revCount > 0 && (
                          <circle cx={p.x} cy={p.y} r={p.r + 4.5} fill="none" stroke="#df8260" strokeOpacity={isHov ? 0.9 : 0.52} strokeWidth={1.2} />
                        )}
                        <circle cx={p.x} cy={p.y} r={p.r} fill={isHov ? accent : 'currentColor'} stroke="var(--card)" strokeWidth={2} />
                        <text
                          x={p.x}
                          y={p.y + p.r + 18}
                          textAnchor="middle"
                          fontSize={13}
                          fontWeight={isHov ? 600 : 400}
                          fill="currentColor"
                          style={{ fontFamily: 'var(--font-serif)', paintOrder: 'stroke', stroke: 'var(--card)', strokeWidth: 3.5 }}
                        >
                          {trunc(p.name.replace(/ · .*$/, ''), 22)}
                        </text>
                        <text x={p.x} y={p.y + p.r + 31} textAnchor="middle" fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                          {sub}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <aside className="flex max-h-[560px] flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-card p-3.5">
                {(() => {
                  const preview =
                    exploreL0Data.pNodes.find((p) => p.id === (exploreHoverId || exploreProjectId)) ||
                    exploreL0Data.pNodes[0];
                  if (!preview) return null;
                  return (
                    <>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Panorama · Prévia
                      </div>
                      <h3 className="font-serif text-base font-medium text-foreground">{preview.name}</h3>
                      <div className="rounded-lg border border-accent/30 border-l-2 border-l-accent bg-background/60 p-2.5 text-xs leading-relaxed">
                        <strong>{preview.factsVis.length} fatos</strong> e <strong>{preview.sessVis.length} sessões</strong>
                        {preview.revCount > 0 ? `, com ${preview.revCount} revisões de rumo` : ''}.
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => jumpToExplore(preview.id)}
                          className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Explorar no grafo →
                        </button>
                        <button
                          type="button"
                          onClick={() => open(preview.id)}
                          className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                        >
                          Abrir ficha
                        </button>
                        {onOpenChat && (
                          <button
                            type="button"
                            onClick={() => onOpenChat(preview.id)}
                            className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                          >
                            Chat
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}

                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Projetos no recorte ({exploreL0Data.pNodes.length})
                </div>
                <div className="flex flex-col gap-1.5">
                  {exploreL0Data.pNodes.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => jumpToExplore(p.id)}
                      className={`rounded-lg border p-2 text-left ${
                        p.id === (exploreHoverId || exploreProjectId)
                          ? 'border-accent bg-accent/10'
                          : 'border-line bg-background/50 hover:border-foreground/20'
                      }`}
                    >
                      <div className="text-xs font-medium text-foreground">{p.name}</div>
                      <div className="mt-0.5 flex justify-between font-mono text-[10px] text-muted-foreground">
                        <span>
                          {p.factsVis.length} fatos · {p.sessVis.length} sess.
                        </span>
                        <span>{p.revCount > 0 ? `${p.revCount} revisões` : p.domHarness}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          MODE 1: EXPLORAR — LEVEL 1 (EGO SEMÂNTICO 4 QUADRANTES)
          ================================================================= */}
      {!hasAsk && mode === 'explore' && exploreLevel === 1 && exploreL1Data && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setExploreLevel(0);
                setExploreSelectedId(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Todos os projetos
            </button>

            <select
              value={exploreL1Data.project.id}
              onChange={(e) => {
                setExploreProjectId(e.target.value);
                setExploreSelectedId(null);
              }}
              className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground"
            >
              {visibleProjects.slice(0, 120).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
              {(
                [
                  ['type', 'Por tipo'],
                  ['harness', 'Por harness'],
                  ['tension', 'Revisões'],
                ] as const
              ).map(([l, label]) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setExploreLens(l)}
                  className={`rounded-md px-2.5 py-1 text-xs ${
                    exploreLens === l ? 'bg-secondary text-foreground font-medium' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_350px]">
            <div className="overflow-hidden rounded-xl border border-line bg-card">
              {(() => {
                const { cx, cy, pFacts, pSessions, pOutputs, pConcepts, pPeers, allNodes, project } = exploreL1Data;
                const selected = allNodes.find((n) => n.id === exploreSelectedId) || pFacts[pFacts.length - 1] || allNodes[0] || null;
                const nodeColor = (n: (typeof allNodes)[number]) => {
                  if (exploreLens === 'harness') return HARNESS_COLOR[n.harness] || 'var(--accent)';
                  if (exploreLens === 'tension') return n.revised ? '#df8260' : n.kind === 'concept' || n.kind === 'peer' ? '#ae96e6' : 'var(--muted-foreground)';
                  return KIND_COLOR[n.kind] || 'var(--accent)';
                };
                const r1 = [...pFacts, ...pSessions, ...pOutputs, ...pConcepts];
                const activeB = Math.floor((exploreTimePct / 100) * 24);

                return (
                  <>
                    <svg viewBox="0 0 880 550" className="block h-[520px] w-full select-none">
                      <defs>
                        {r1.map((n, idx) => {
                          const col = nodeColor(n);
                          const isSel = selected?.id === n.id;
                          const op = exploreLens === 'tension' && !n.revised && n.kind !== 'concept' && !isSel ? 0.14 : isSel ? 0.92 : 0.44;
                          return (
                            <linearGradient key={n.id} id={`eg1-${idx}`} gradientUnits="userSpaceOnUse" x1={cx} y1={cy} x2={n.x} y2={n.y}>
                              <stop offset="0%" stopColor="var(--accent)" stopOpacity={op * 0.9} />
                              <stop offset="100%" stopColor={col} stopOpacity={op} />
                            </linearGradient>
                          );
                        })}
                      </defs>

                      <line x1={cx} y1={32} x2={cx} y2={518} stroke="currentColor" strokeOpacity={0.08} strokeDasharray="3 6" />
                      <line x1={44} y1={cy} x2={836} y2={cy} stroke="currentColor" strokeOpacity={0.08} strokeDasharray="3 6" />
                      <circle cx={cx} cy={cy} r={148} fill="none" stroke="currentColor" strokeOpacity={0.08} strokeDasharray="2 6" />
                      <circle cx={cx} cy={cy} r={226} fill="none" stroke="currentColor" strokeOpacity={0.05} strokeDasharray="2 8" />

                      <text x={820} y={28} textAnchor="end" fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                        FATOS &amp; DECISÕES ({pFacts.length})
                      </text>
                      <text x={820} y={534} textAnchor="end" fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                        SESSÕES ({pSessions.length})
                      </text>
                      <text x={58} y={534} textAnchor="start" fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                        TAREFAS ({pOutputs.length})
                      </text>
                      <text x={58} y={28} textAnchor="start" fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                        CONCEITOS &amp; VIZINHOS ({pPeers.length})
                      </text>

                      {r1.map((n, idx) => {
                        const isSel = selected?.id === n.id;
                        const col = nodeColor(n);
                        const b = buildBezierPath(cx, cy, n.x, n.y, 42, n.kind === 'concept' ? 9 : 7, idx % 2 === 0 ? 0.14 : -0.14);
                        return (
                          <g key={`l-${n.id}`}>
                            <path
                              d={b.d}
                              fill="none"
                              stroke={`url(#eg1-${idx})`}
                              strokeWidth={isSel ? 2.4 : n.revised ? 1.8 : 1.3}
                              strokeLinecap="round"
                              strokeDasharray={n.revised ? '4 4' : undefined}
                            />
                            <circle cx={b.ex} cy={b.ey} r={2} fill={col} />
                          </g>
                        );
                      })}

                      {pPeers.map((p) =>
                        (p.viaConceptIds || []).map((cid) => {
                          const cn = pConcepts.find((x) => x.id === cid);
                          if (!cn) return null;
                          const b = buildBezierPath(cn.x, cn.y, p.x, p.y, 10, 11, 0.12);
                          return (
                            <path
                              key={`${cid}-${p.id}`}
                              d={b.d}
                              fill="none"
                              stroke="#ae96e6"
                              strokeOpacity={0.52}
                              strokeWidth={1.5}
                              strokeLinecap="round"
                            />
                          );
                        }),
                      )}

                      {allNodes.map((n, idx) => {
                        const col = nodeColor(n);
                        const isSel = selected?.id === n.id;
                        const op = exploreLens === 'tension' && !n.revised && n.kind !== 'concept' && n.kind !== 'peer' && !isSel ? 0.22 : 1;
                        const r = n.kind === 'peer' ? 10 : n.kind === 'concept' ? 9 : n.revised ? 8.5 : 6.5;
                        const showLabel = isSel || n.kind === 'concept' || n.kind === 'peer' || n.revised || idx % 2 === 0;
                        const side = Math.cos(n.rad) < -0.15 ? -1 : 1;
                        return (
                          <g key={n.id} opacity={op} className="cursor-pointer" onClick={() => setExploreSelectedId(n.id)}>
                            {isSel && <circle cx={n.x} cy={n.y} r={r + 7} fill={col} fillOpacity={0.18} stroke={col} strokeWidth={1.5} />}
                            <circle cx={n.x} cy={n.y} r={r} fill={n.kind === 'peer' ? 'var(--card)' : col} stroke={n.kind === 'peer' ? 'var(--accent)' : 'var(--card)'} strokeWidth={2} />
                            {showLabel && (
                              <text
                                x={n.x + side * (r + 7)}
                                y={n.y + 3.5}
                                fontSize={n.kind === 'peer' || isSel ? 11 : 10}
                                fontWeight={isSel || n.kind === 'peer' ? 600 : 400}
                                textAnchor={side < 0 ? 'end' : 'start'}
                                fill="currentColor"
                                style={{ paintOrder: 'stroke', stroke: 'var(--card)', strokeWidth: 3.5 }}
                              >
                                {trunc(n.title, isSel ? 26 : 19)}
                              </text>
                            )}
                          </g>
                        );
                      })}

                      <g>
                        <circle cx={cx} cy={cy} r={41} fill="var(--card)" stroke="var(--accent)" strokeWidth={2.4} />
                        <text x={cx} y={cy - 3} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="currentColor" style={{ fontFamily: 'var(--font-serif)' }}>
                          {trunc(project.name, 14)}
                        </text>
                        <text x={cx} y={cy + 13} textAnchor="middle" fontSize={9} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                          {project.category || 'projeto'}
                        </text>
                      </g>
                    </svg>

                    <div className="flex flex-col gap-1.5 border-t border-line bg-card px-3.5 py-2.5">
                      <div className="flex h-5 items-end gap-0.5">
                        {exploreL1Data.buckets.map((b, i) => (
                          <div
                            key={i}
                            className="flex-1 rounded-t-sm"
                            style={{
                              height: `${Math.max(15, Math.round((b.count / exploreL1Data.maxB) * 100))}%`,
                              backgroundColor: b.rev ? '#df8260' : 'var(--accent)',
                              opacity: i <= activeB ? 0.85 : 0.22,
                            }}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (explorePlaying) setExplorePlaying(false);
                            else {
                              if (exploreTimePct >= 100) setExploreTimePct(12);
                              setExplorePlaying(true);
                            }
                          }}
                          className="rounded-md border border-line px-2 py-0.5 text-xs text-foreground hover:bg-secondary"
                        >
                          {explorePlaying ? '❚❚ Pausar' : '▶ Evolução'}
                        </button>
                        <input
                          type="range"
                          min={8}
                          max={100}
                          value={exploreTimePct}
                          onChange={(e) => {
                            setExplorePlaying(false);
                            setExploreTimePct(Number(e.target.value) || 100);
                          }}
                          className="flex-1 accent-[var(--accent)]"
                        />
                        <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {fmtDate(new Date(exploreL1Data.cutoffTs).toISOString())}
                        </span>
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            <aside className="flex max-h-[600px] flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-card p-3.5">
              {(() => {
                const { project, pFacts, pSessions, pPeers, allNodes } = exploreL1Data;
                const selected: (typeof allNodes)[number] | null =
                  allNodes.find((n) => n.id === exploreSelectedId) ||
                  allNodes.find((n) => n.id === pFacts[pFacts.length - 1]?.id) ||
                  allNodes[0] ||
                  null;
                const revInProj = pFacts.filter((f) => f.revised).length;
                return (
                  <>
                    <div className="rounded-lg border border-accent/30 border-l-2 border-l-accent bg-background/60 p-2.5 text-xs leading-relaxed">
                      <strong>{project.name}</strong>: {pFacts.length} fatos ({revInProj} revisões) e {pSessions.length} sessões.
                      {pPeers.length ? ` Conecta-se a ${pPeers.slice(0, 2).map((p) => p.title).join(' e ')}.` : ''}
                    </div>
                    {selected && (
                      <>
                        <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                          Selecionado · {selected.kind}
                        </div>
                        <h3 className="font-serif text-base font-medium text-foreground">{selected.title}</h3>
                        <p className="text-xs leading-relaxed text-muted-foreground">{selected.detail}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {selected.factId && (
                            <button
                              type="button"
                              onClick={() => jumpToDecision(project.id, selected.factId)}
                              className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Ver anatomia causal →
                            </button>
                          )}
                          {selected.peerProjectId && (
                            <button
                              type="button"
                              onClick={() => jumpToExplore(selected.peerProjectId!)}
                              className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Abrir {trunc(selected.title, 14)} →
                            </button>
                          )}
                          {selected.session && handleOpenSession && (
                            <button
                              type="button"
                              onClick={() => handleOpenSession(selected.session!)}
                              className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Abrir sessão ↗
                            </button>
                          )}
                          {selected.taskId && onOpenTask && (
                            <button
                              type="button"
                              onClick={() => onOpenTask(selected.taskId!)}
                              className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                            >
                              Abrir tarefa
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => open(project.id)}
                            className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                          >
                            Ficha do projeto
                          </button>
                          {onOpenChat && (
                            <button
                              type="button"
                              onClick={() => onOpenChat(project.id)}
                              className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                            >
                              Perguntar ao Hermes
                            </button>
                          )}
                          {onOpenMemory && (
                            <button
                              type="button"
                              onClick={() => onOpenMemory(project.id)}
                              className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
                            >
                              Memória
                            </button>
                          )}
                        </div>
                      </>
                    )}
                    <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Fatos recentes
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {pFacts.slice(-5).reverse().map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setExploreSelectedId(f.id)}
                          className={`rounded-lg border p-2 text-left ${
                            selected?.id === f.id ? 'border-accent bg-accent/10' : 'border-line bg-background/50'
                          }`}
                        >
                          <div className="text-xs font-medium text-foreground">{trunc(f.title, 62)}</div>
                          <div className="mt-0.5 flex justify-between font-mono text-[10px] text-muted-foreground">
                            <span>{f.revised ? 'revisão' : f.harness}</span>
                            <span>{fmtDate(f.at)}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                );
              })()}
            </aside>
          </div>
        </div>
      )}

      {/* =================================================================
          MODE 2: CONCEITOS (CONSTELAÇÕES FORCE-DIRECTED)
          ================================================================= */}
      {!hasAsk && mode === 'concepts' && conceptsLayout && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={conceptFocus}
              onChange={(e) => setConceptFocus(e.target.value)}
              className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground"
            >
              <option value="all">Todos os {conceptsLayout.cNodes.length} temas transversais</option>
              {conceptsLayout.cNodes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.data.name} ({c.data.totalStrength}×)
                </option>
              ))}
            </select>
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Força mínima: {conceptMinWeight}×
            </span>
            <input
              type="range"
              min={1}
              max={5}
              value={conceptMinWeight}
              onChange={(e) => setConceptMinWeight(Number(e.target.value) || 1)}
              className="w-28 accent-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="overflow-hidden rounded-xl border border-line bg-card">
              {(() => {
                const { W, H, cNodes, pNodes, edges } = conceptsLayout;
                const activeC = conceptFocus === 'all' ? null : cNodes.find((c) => c.id === conceptFocus);
                const sel = conceptSelected || (cNodes[0] ? { type: 'concept' as const, id: cNodes[0].id } : null);
                return (
                  <svg viewBox={`0 0 ${W} ${H}`} className="block h-[550px] w-full select-none">
                    <defs>
                      {edges.map((e, idx) => {
                        const hi = !activeC || activeC.id === e.source.id || (sel && (sel.id === e.source.id || sel.id === e.target.id));
                        return (
                          <linearGradient key={`${e.source.id}-${e.target.id}`} id={`ccg-${idx}`} gradientUnits="userSpaceOnUse" x1={e.source.x} y1={e.source.y} x2={e.target.x} y2={e.target.y}>
                            <stop offset="0%" stopColor="#ae96e6" stopOpacity={hi ? 0.72 : 0.08} />
                            <stop offset="100%" stopColor="var(--accent)" stopOpacity={hi ? 0.72 : 0.08} />
                          </linearGradient>
                        );
                      })}
                    </defs>

                    {cNodes.map((cn) => {
                      const members = edges.filter((e) => e.source.id === cn.id).map((e) => e.target);
                      const rad = Math.min(144, (members.length ? Math.max(...members.map((p) => Math.hypot(p.x - cn.x, p.y - cn.y))) : 40) + 28);
                      const vis = !activeC || activeC.id === cn.id;
                      return (
                        <circle
                          key={`h-${cn.id}`}
                          cx={cn.x}
                          cy={cn.y}
                          r={rad}
                          fill="#ae96e6"
                          fillOpacity={vis ? 0.055 : 0.01}
                          stroke="#ae96e6"
                          strokeOpacity={vis ? 0.22 : 0.04}
                          strokeDasharray="4 6"
                        />
                      );
                    })}

                    {edges.map((e, idx) => {
                      const b = buildBezierPath(e.source.x, e.source.y, e.target.x, e.target.y, e.source.r, 10, idx % 2 === 0 ? 0.14 : -0.14);
                      return (
                        <path
                          key={`ed-${e.source.id}-${e.target.id}`}
                          d={b.d}
                          fill="none"
                          stroke={`url(#ccg-${idx})`}
                          strokeWidth={Math.min(4, 1.3 + Math.sqrt(e.strength) * 0.85)}
                          strokeLinecap="round"
                        />
                      );
                    })}

                    {pNodes.map((pn) => {
                      const vis = !activeC || edges.some((e) => e.source.id === activeC.id && e.target.id === pn.id);
                      const isSel = sel?.type === 'project' && sel.id === pn.id;
                      return (
                        <g key={pn.id} opacity={vis ? 1 : 0.16} className="cursor-pointer" onClick={() => setConceptSelected({ type: 'project', id: pn.id })}>
                          <circle cx={pn.x} cy={pn.y} r={7 + Math.min(5, pn.linkedCount * 1.4)} fill="var(--card)" stroke={isSel ? '#e4ac4e' : 'var(--accent)'} strokeWidth={2} />
                          <text x={pn.x} y={pn.y + 20} fontSize={10.5} textAnchor="middle" fill="currentColor" style={{ paintOrder: 'stroke', stroke: 'var(--card)', strokeWidth: 3.5 }}>
                            {trunc(pn.data.name.replace(/ · .*$/, ''), 20)}
                          </text>
                        </g>
                      );
                    })}

                    {cNodes.map((cn) => {
                      const vis = !activeC || activeC.id === cn.id;
                      const isSel = sel?.type === 'concept' && sel.id === cn.id;
                      return (
                        <g key={cn.id} opacity={vis ? 1 : 0.18} className="cursor-pointer" onClick={() => setConceptSelected({ type: 'concept', id: cn.id })}>
                          <circle cx={cn.x} cy={cn.y} r={cn.r} fill="var(--card)" stroke={isSel ? '#e4ac4e' : '#ae96e6'} strokeWidth={isSel ? 2.6 : 2} />
                          <text x={cn.x} y={cn.y + 3.5} fontSize={10} fontWeight={600} textAnchor="middle" fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                            {cn.data.totalStrength}×
                          </text>
                          <text x={cn.x} y={cn.y - cn.r - 7} fontSize={11.5} fontWeight={600} textAnchor="middle" fill="currentColor" style={{ fontFamily: 'var(--font-serif)', paintOrder: 'stroke', stroke: 'var(--card)', strokeWidth: 3.5 }}>
                            {cn.data.name}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                );
              })()}
            </div>

            <aside className="flex max-h-[560px] flex-col gap-3 overflow-y-auto rounded-xl border border-line bg-card p-3.5">
              {(() => {
                const sel = conceptSelected || (conceptsLayout.cNodes[0] ? { type: 'concept' as const, id: conceptsLayout.cNodes[0].id } : null);
                const selC = sel?.type === 'concept' ? conceptsLayout.cNodes.find((c) => c.id === sel.id) : null;
                const selP = sel?.type === 'project' ? conceptsLayout.pNodes.find((p) => p.id === sel.id) : null;
                if (selC) {
                  return (
                    <>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Tema transversal</div>
                      <h3 className="font-serif text-base font-medium text-foreground">{selC.data.name}</h3>
                      <div className="flex flex-col gap-1.5">
                        {selC.data.projects.slice(0, 10).map((cp) => {
                          const sampleFact = unifiedFacts.find((f) => f.projectId === cp.projectId);
                          return (
                            <button
                              key={cp.projectId}
                              type="button"
                              onClick={() => jumpToExplore(cp.projectId)}
                              className="rounded-lg border border-line bg-background/50 p-2 text-left hover:border-accent"
                            >
                              <div className="flex justify-between font-mono text-[10px] text-accent">
                                <span>{cp.projectName}</span>
                                <span>{cp.strength}×</span>
                              </div>
                              <div className="mt-0.5 text-xs text-foreground">
                                {sampleFact ? trunc(sampleFact.title, 76) : 'Abrir projeto no grafo →'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  );
                }
                if (selP) {
                  return (
                    <>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Projeto</div>
                      <h3 className="font-serif text-base font-medium text-foreground">{selP.data.name}</h3>
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => jumpToExplore(selP.id)} className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white">
                          Explorar no grafo →
                        </button>
                        <button type="button" onClick={() => open(selP.id)} className="rounded-md border border-line px-2.5 py-1 text-xs text-foreground">
                          Abrir ficha
                        </button>
                      </div>
                    </>
                  );
                }
                return <p className="text-xs text-muted-foreground">Nenhum conceito transversal encontrado ainda.</p>;
              })()}
            </aside>
          </div>
        </div>
      )}

      {/* =================================================================
          MODE 3: DECISÕES (ANATOMIA CAUSAL UNIFICADA EM SVG)
          ================================================================= */}
      {!hasAsk && mode === 'decisions' && (() => {
        const project = visibleProjects.find((p) => p.id === decisionProjectId) || visibleProjects[0];
        if (!project) return null;
        let facts = unifiedFacts.filter((f) => f.projectId === project.id).sort((a, b) => (b.revised ? 1 : 0) - (a.revised ? 1 : 0));
        if (decisionOnlyRevised && facts.some((f) => f.revised)) facts = facts.filter((f) => f.revised);
        const activeIdx = Math.max(0, facts.findIndex((f) => f.id === decisionFactId));
        const activeFact = facts[activeIdx] || facts[0] || null;
        const t0 = activeFact?.ts || Date.now();

        const causes = sessions
          .filter((s) => s.projectId === project.id)
          .map((s) => ({ ...s, ts: parseTime(s.updatedAt) }))
          .sort((a, b) => Math.abs(t0 - a.ts) - Math.abs(t0 - b.ts))
          .slice(0, 5);
        const projTasks = tasksForProject(tasks, project.id).slice(0, 5);

        const BW = 1160;
        const BH = 490;
        const leftX = 16;
        const leftW = 304;
        const leftPortX = leftX + leftW;
        const coreX = 416;
        const coreW = 328;
        const coreY = 98;
        const coreH = 296;
        const coreLeftX = coreX;
        const coreRightX = coreX + coreW;
        const rightX = 840;
        const rightW = 304;
        const rightPortX = rightX;

        const leftList = causes.length ? causes : [];
        const rightList = projTasks.length ? projTasks : [];
        const lCount = Math.max(1, leftList.length);
        const rCount = Math.max(1, rightList.length);
        const lCardH = Math.min(76, Math.floor((BH - 62) / lCount) - 10);
        const lGap = 10;
        const lStartY = Math.round((BH - (lCount * lCardH + (lCount - 1) * lGap)) / 2) + 12;
        const rCardH = Math.min(72, Math.floor((BH - 62) / rCount) - 10);
        const rGap = 10;
        const rStartY = Math.round((BH - (rCount * rCardH + (rCount - 1) * rGap)) / 2) + 12;
        const coreCol = activeFact?.revised ? '#df8260' : 'var(--accent)';

        const ripples = projectBridges
          .filter((b) => b.a === project.id || b.b === project.id)
          .map((b) => {
            const peerId = b.a === project.id ? b.b : b.a;
            const peer = visibleProjects.find((p) => p.id === peerId);
            return peer ? { projectId: peer.id, projectName: peer.name, concept: b.concepts[0] || 'Tema' } : null;
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x))
          .slice(0, 6);

        return (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={project.id}
                onChange={(e) => {
                  setDecisionProjectId(e.target.value);
                  setDecisionFactId(null);
                }}
                className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground"
              >
                {visibleProjects.slice(0, 120).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                value={activeFact?.id || ''}
                onChange={(e) => setDecisionFactId(e.target.value)}
                className="min-w-[220px] flex-1 rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground"
              >
                {facts.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.revised ? '[Revisada] ' : ''}
                    {trunc(f.title, 76)}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  if (!facts.length) return;
                  setDecisionFactId(facts[(activeIdx - 1 + facts.length) % facts.length].id);
                }}
                className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
              >
                ← Anterior
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!facts.length) return;
                  setDecisionFactId(facts[(activeIdx + 1) % facts.length].id);
                }}
                className="rounded-lg border border-line bg-card px-2.5 py-1 text-xs text-foreground hover:bg-secondary"
              >
                Próxima →
              </button>
              <button
                type="button"
                onClick={() => {
                  setDecisionOnlyRevised((v) => !v);
                  setDecisionFactId(null);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs ${decisionOnlyRevised ? 'border-accent bg-accent text-white' : 'border-line bg-card text-foreground'}`}
              >
                Só revisões
              </button>
            </div>

            <div className="overflow-hidden rounded-xl border border-line bg-card p-4">
              <svg viewBox={`0 0 ${BW} ${BH}`} className="block h-[490px] w-full select-none">
                <defs>
                  {leftList.map((s, i) => {
                    const cy1 = lStartY + i * (lCardH + lGap) + lCardH / 2;
                    const cy2 = coreY + 46 + ((i + 0.5) / lCount) * (coreH - 92);
                    const hCol = HARNESS_COLOR[normalizeHarness(s.tool)] || '#6aa7ce';
                    return (
                      <linearGradient key={`dl-${s.uid}`} id={`dl-${i}`} gradientUnits="userSpaceOnUse" x1={leftPortX} y1={cy1} x2={coreLeftX} y2={cy2}>
                        <stop offset="0%" stopColor={hCol} stopOpacity={0.88} />
                        <stop offset="100%" stopColor={coreCol} stopOpacity={0.78} />
                      </linearGradient>
                    );
                  })}
                  {rightList.map((t, i) => {
                    const cy1 = coreY + 46 + ((i + 0.5) / rCount) * (coreH - 92);
                    const cy2 = rStartY + i * (rCardH + rGap) + rCardH / 2;
                    const oCol = t.status === 'completed' ? 'var(--accent)' : '#e4ac4e';
                    return (
                      <linearGradient key={`dr-${t.id}`} id={`dr-${i}`} gradientUnits="userSpaceOnUse" x1={coreRightX} y1={cy1} x2={rightPortX} y2={cy2}>
                        <stop offset="0%" stopColor={coreCol} stopOpacity={0.82} />
                        <stop offset="100%" stopColor={oCol} stopOpacity={0.9} />
                      </linearGradient>
                    );
                  })}
                </defs>

                <text x={leftX + 4} y={22} fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                  T− · SESSÕES &amp; CONTEXTO ANTERIOR ({leftList.length})
                </text>
                <text x={coreX + coreW / 2} y={22} textAnchor="middle" fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                  T0 · DECISÃO / FATO CENTRAL ({activeFact ? fmtDate(activeFact.at) : ''})
                </text>
                <text x={rightX + rightW - 4} y={22} textAnchor="end" fontSize={9.5} fill="var(--muted-foreground)" style={{ fontFamily: 'var(--font-mono)' }}>
                  T+ · TAREFAS &amp; SAÍDAS ({rightList.length})
                </text>

                {leftList.map((s, i) => {
                  const cy1 = lStartY + i * (lCardH + lGap) + lCardH / 2;
                  const cy2 = coreY + 46 + ((i + 0.5) / lCount) * (coreH - 92);
                  const hCol = HARNESS_COLOR[normalizeHarness(s.tool)] || '#6aa7ce';
                  const isClose = Math.abs(t0 - s.ts) < 86_400_000 * 3;
                  return (
                    <g key={`fl-${s.uid}`}>
                      <path
                        d={`M ${leftPortX} ${cy1.toFixed(1)} C ${(leftPortX + 46).toFixed(1)} ${cy1.toFixed(1)}, ${(coreLeftX - 46).toFixed(1)} ${cy2.toFixed(1)}, ${coreLeftX} ${cy2.toFixed(1)}`}
                        fill="none"
                        stroke={`url(#dl-${i})`}
                        strokeWidth={2.1}
                        strokeLinecap="round"
                        strokeDasharray={isClose ? undefined : '4 4'}
                      />
                      <circle cx={leftPortX} cy={cy1} r={3.4} fill={hCol} />
                      <circle cx={coreLeftX} cy={cy2} r={3.1} fill={coreCol} />
                    </g>
                  );
                })}

                {rightList.map((t, i) => {
                  const cy1 = coreY + 46 + ((i + 0.5) / rCount) * (coreH - 92);
                  const cy2 = rStartY + i * (rCardH + rGap) + rCardH / 2;
                  const oCol = t.status === 'completed' ? 'var(--accent)' : '#e4ac4e';
                  const direct = Boolean(activeFact && t.decisionId === activeFact.id);
                  return (
                    <g key={`fr-${t.id}`}>
                      <path
                        d={`M ${coreRightX} ${cy1.toFixed(1)} C ${(coreRightX + 46).toFixed(1)} ${cy1.toFixed(1)}, ${(rightPortX - 46).toFixed(1)} ${cy2.toFixed(1)}, ${rightPortX} ${cy2.toFixed(1)}`}
                        fill="none"
                        stroke={`url(#dr-${i})`}
                        strokeWidth={2.1}
                        strokeLinecap="round"
                        strokeDasharray={direct ? undefined : '4 4'}
                      />
                      <circle cx={coreRightX} cy={cy1} r={3.1} fill={coreCol} />
                      <circle cx={rightPortX} cy={cy2} r={3.4} fill={oCol} />
                    </g>
                  );
                })}

                {leftList.map((s, i) => (
                  <foreignObject key={`cl-${s.uid}`} x={leftX} y={lStartY + i * (lCardH + lGap)} width={leftW} height={lCardH}>
                    <button
                      type="button"
                      onClick={() => handleOpenSession?.(s)}
                      className="flex h-full w-full flex-col justify-center rounded-lg border border-line bg-background/80 px-2.5 py-1.5 text-left hover:border-accent"
                    >
                      <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
                        <span className="text-sky-400">{s.tool}</span>
                        <span>{fmtDelta(s.ts, t0)}</span>
                      </div>
                      <div className="truncate text-xs font-medium text-foreground">{trunc(s.title || s.preview, 46)}</div>
                    </button>
                  </foreignObject>
                ))}

                <foreignObject x={coreX} y={coreY} width={coreW} height={coreH}>
                  <div
                    className={`flex h-full w-full flex-col justify-between rounded-xl border p-4 shadow-md ${
                      activeFact?.revised ? 'border-[#df8260] bg-[#df8260]/10' : 'border-accent bg-accent/10'
                    }`}
                  >
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {project.name} · {activeFact?.revised ? 'Revisão de rumo' : 'Fato vigente'}
                      </div>
                      {activeFact ? (
                        <>
                          <h3 className="mt-1 font-serif text-base font-medium leading-snug text-foreground">
                            {trunc(activeFact.title, 108)}
                          </h3>
                          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                            {trunc(activeFact.detail, 170)}
                          </p>
                        </>
                      ) : (
                        <p className="mt-2 text-xs text-muted-foreground">Nenhum fato registrado para este projeto.</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => jumpToExplore(project.id)}
                        className="rounded-md bg-accent px-2.5 py-1 text-xs font-medium text-white"
                      >
                        Explorar projeto
                      </button>
                      {onOpenChat && (
                        <button
                          type="button"
                          onClick={() => onOpenChat(project.id)}
                          className="rounded-md border border-line bg-card px-2.5 py-1 text-xs text-foreground"
                        >
                          Perguntar ao Hermes
                        </button>
                      )}
                    </div>
                  </div>
                </foreignObject>

                {rightList.map((t, i) => (
                  <foreignObject key={`cr-${t.id}`} x={rightX} y={rStartY + i * (rCardH + rGap)} width={rightW} height={rCardH}>
                    <button
                      type="button"
                      onClick={() => onOpenTask?.(t.id)}
                      className="flex h-full w-full flex-col justify-center rounded-lg border border-line bg-background/80 px-2.5 py-1.5 text-left hover:border-accent"
                    >
                      <div className="font-mono text-[10px] text-amber-400">tarefa · {t.status}</div>
                      <div className="truncate text-xs font-medium text-foreground">{trunc(t.title, 46)}</div>
                    </button>
                  </foreignObject>
                ))}
              </svg>

              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Ecos em outros projetos:
                </span>
                {ripples.length ? (
                  ripples.map((r) => (
                    <button
                      key={r.projectId}
                      type="button"
                      onClick={() => {
                        setDecisionProjectId(r.projectId);
                        setDecisionFactId(null);
                      }}
                      className="rounded-md border border-line bg-background px-2 py-0.5 text-xs text-foreground hover:border-accent"
                    >
                      ↗ {r.projectName} <span className="text-muted-foreground">({trunc(r.concept, 16)})</span>
                    </button>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground">Sem ecos cruzados registrados.</span>
                )}
                <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                  Linha sólida = ligação direta · Tracejada = proximidade temporal
                </span>
              </div>
            </div>
          </div>
        );
      })()}

      {/* =================================================================
          MODE 4: CONE 3D (LAZY-LOADED THREE.JS)
          ================================================================= */}
      {!hasAsk && mode === 'cone3d' && (
        <Suspense
          fallback={
            <div className="flex h-[520px] items-center justify-center gap-2 rounded-xl border border-line bg-card text-xs text-muted-foreground">
              <LoaderCircle className="h-4 w-4 animate-spin text-accent" />
              Carregando Cone Temporal 3D…
            </div>
          }
        >
          <TemporalCone3D
            items={coneItems}
            projects={visibleProjects}
            onExploreProject={jumpToExplore}
            onInspectDecision={jumpToDecision}
            onOpenProject={open}
            onOpenSession={handleOpenSession}
          />
        </Suspense>
      )}

      {/* Preserved recovered conversation reader */}
      {reading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setReading(undefined)}>
          <div
            className="flex max-h-[80vh] w-full max-w-2xl flex-col gap-3 overflow-hidden rounded-xl border border-line bg-card p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line pb-2">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Sessão recuperada · {reading.tool}
                </div>
                <h3 className="font-serif text-base font-medium text-foreground">{reading.title || reading.preview}</h3>
              </div>
              <button
                type="button"
                onClick={() => setReading(undefined)}
                className="rounded-md border border-line p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto text-xs">
              {history === undefined ? (
                <p className="text-muted-foreground">Carregando histórico…</p>
              ) : !history || !history.length ? (
                <p className="text-muted-foreground">Nenhum trecho recuperado disponível para esta sessão.</p>
              ) : (
                history.map((m, idx) => (
                  <div key={idx} className="rounded-lg border border-line bg-background/60 p-2.5">
                    <div className="mb-1 font-mono text-[10px] uppercase text-muted-foreground">{m.role}</div>
                    <div className="whitespace-pre-wrap text-foreground">{m.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
