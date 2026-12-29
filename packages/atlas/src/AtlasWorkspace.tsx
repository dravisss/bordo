import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Brain,
  Network,
  Compass,
  GitCommitHorizontal,
  List,
  MessageSquare,
  Mountain,
  Search,
} from 'lucide-react';
import type { MemoryEdge, MemoryFact, ProcessInfo, Project, SessionRecord, TaskItem } from '@bordo/domain';
import { AgentBadge, Badge, Button, Frame, PillFilter, cx } from '@bordo/ui';
import { buildGraph, type ActivityEvent, type Point } from './original/graph';
import type {
  ActivityResult,
  GraphResult,
  LanesResult,
  Project as CoreProject,
  Relation as CoreRelation,
  Task as CoreTask,
} from './original/types';
import { Universe } from './Universe';
import { AtlasTopography } from './AtlasTopography';
import { AtlasMap } from './original/AtlasMap';
import { AtlasList } from './original/AtlasList';
import { AtlasLanes } from './original/AtlasLanes';
import { AtlasDock } from './original/AtlasDock';
import { hasFilters, indexGraph, type Filters } from './original/model';
import { LENSES, SHORTCUTS, type AtlasView, type Lens, type Shortcut } from './original/state';
import { WINDOWS, parseDay, playbackFrames } from './original/time';
import './original/atlas.css';
import { AtlasEditor, verbs } from './AtlasEditor';
import { type AtlasComparison, impactPaths, markAtlasDay, observeAtlas, relationsChanged } from './impact';
import { useAtlasApi, type AtlasRequest } from './atlasApi';
import { readMemoryFocus, resolveMemorySession, type MemoryFocus } from './memoryFocus';
import { useTopicLayer, type NeighborRequest } from './TopicConnections';

const LENS_LABEL: Record<Lens, string> = {
  eco: 'Ecossistema',
  work: 'Trabalho',
  theme: 'Temas',
  hist: 'História',
};
const LENS_QUESTION: Record<Lens, string> = {
  eco: 'Como meu universo está organizado?',
  work: 'O que precisa acontecer?',
  theme: 'Que temas emergem?',
  hist: 'Como chegamos até aqui?',
};
const SHORTCUT_LABEL: Record<Shortcut, string> = {
  late: 'Atrasado',
  doing: 'Em andamento',
  stalled: 'Parado',
  new: 'Novo',
};

const POS_STORAGE_KEY = 'bordo:atlas:positions:v1';

function loadPositions(): Map<string, Point> {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return new Map();
    const obj = JSON.parse(raw) as Record<string, Point>;
    return new Map(Object.entries(obj));
  } catch {
    return new Map();
  }
}

function savePositions(map: Map<string, Point>) {
  try {
    const obj: Record<string, Point> = {};
    map.forEach((v, k) => {
      obj[k] = v;
    });
    localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage errors
  }
}

export function AtlasWorkspace({
  projects,
  tasks,
  sessions: catalog,
  memoryFacts,
  memoryEdges,
  positions,
  constellations,
  processes = [],
  selectedProjectId,
  onOpenProject,
  onOpenChat,
  onOpenMemory,
  onOpenSession,
  onNeighbors,
  onUniverse, readRecovered,
  onAtlasRequest,
  onOpenTask,
}: {
  projects: Project[];
  tasks: TaskItem[];
  sessions: SessionRecord[];
  memoryFacts: MemoryFact[];
  memoryEdges: MemoryEdge[];
  positions?: Record<string, Point>;
  constellations?: Array<{ tag: string; name: string; state: string }>;
  processes?: ProcessInfo[];
  selectedProjectId?: string | null;
  onOpenProject: (projectId: string) => void;
  onOpenChat: (projectId: string) => void;
  onOpenMemory: (projectId: string) => void;
  onOpenSession?: (session: SessionRecord) => void;
  onNeighbors?: NeighborRequest;
  readRecovered?: (s: SessionRecord) => Promise<{role: string; text: string}[] | null>;
  onUniverse?: () => Promise<unknown>;
  onAtlasRequest?: AtlasRequest;
  onOpenTask?: (taskId: string) => void;
}) {
  const sessions = useMemo(() => catalog.filter(s => !s.archived && (!s.memoryKind || s.memoryKind === 'work')), [catalog]);
  const [global, setGlobal] = useState(false);
  const [view, setView] = useState<AtlasView>('map');
  const [lens, setLens] = useState<Lens>('eco');
  const [entity, setEntity] = useState<string | null>(selectedProjectId ?? null);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused' | 'completed'>('all');
  const [shortcut, setShortcut] = useState<Shortcut | null>(null);
  const [tagFilter, setTagFilter] = useState('');
  const [winIdx, setWinIdx] = useState(0);
  const [atDay, setAtDay] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [q, setQ] = useState('');
  const [showInspector, setShowInspector] = useState(false);
  const api = useAtlasApi(onAtlasRequest, projects, tasks, atDay, playing);
  const [editor, setEditor] = useState<'tags' | 'relations' | null>(null);
  const [comparison,setComparison] = useState<AtlasComparison>();
  const [impactScope,setImpactScope] = useState<Set<string>>();
  const [recoveredFocus, setRecoveredFocus] = useState<MemoryFocus>();
  const [evidence, setEvidence] = useState<MemoryFocus>();
  const [missingEvidence, setMissingEvidence] = useState(false);
  const presentSelection = useRef<{entity:string|null;edge:string|null;focus:string|null}|undefined>(undefined);
  const previousDay = useRef<string|null>(null);
  useEffect(() => () => markAtlasDay(null), []);
  useEffect(() => observeAtlas((request) => {
    setEvidence(undefined);
    setMissingEvidence(false);
    setPlaying(false);
    setGlobal(false); setView('map');
    setLens('work');
    setEntity(request.id);
    setEdgeId(null);
    setFocus(null);
    setQ('');
    setTagFilter('');
    setShortcut(null);
    setStatusFilter('all');
    setEditor(null);
    setShowInspector(true);
    setComparison(request.comparison);
    setImpactScope(request.impact ? new Set(request.allowed) : undefined);
    presentSelection.current = request.at ? {entity:request.id,edge:null,focus:null} : undefined;
    setAtDay(request.at);
  }), []);
  React.useLayoutEffect(() => {
    const receive = (event: Event) => {
      const request = readMemoryFocus((event as CustomEvent<unknown>).detail);
      if (request && (event as CustomEvent).detail?.recovered === true && onUniverse &&
          projects.some(p=>p.id===request.projectId && p.private===false && p.status==='active')) {
        setPlaying(false); setAtDay(null); setEvidence(undefined); setMissingEvidence(false);
        setGlobal(true); setRecoveredFocus(request);
        return;
      }
      setRecoveredFocus(undefined);
      if (!request || !resolveMemorySession(request, projects, sessions)) {
        setEvidence(undefined);
        setMissingEvidence(true);
        return;
      }
      presentSelection.current = undefined;
      setMissingEvidence(false);
      setEvidence(request);
      setPlaying(false);
      setAtDay(null);
      setGlobal(false); setView('map');
      setFocus(null);
      setEdgeId(null);
      setEntity(request.projectId);
      setEditor(null);
      setComparison(undefined);
      setImpactScope(undefined);
      setShowInspector(true);
    };
    window.addEventListener('bordo:memory-focus', receive);
    return () => window.removeEventListener('bordo:memory-focus', receive);
  }, [projects, sessions]);
  useEffect(() => {
    markAtlasDay(atDay);
    if (atDay && !previousDay.current && !presentSelection.current)
      presentSelection.current={entity,edge:edgeId,focus};
    if (!atDay && previousDay.current && presentSelection.current) {
      setEntity(presentSelection.current.entity);
      setEdgeId(presentSelection.current.edge);
      setFocus(presentSelection.current.focus);
      presentSelection.current=undefined;
    }
    previousDay.current=atDay;
  }, [atDay]);
  const manage = (mode: 'tags' | 'relations') => {
    if(editor === mode && showInspector){setEditor(null);setShowInspector(false);return;}
    setEditor(mode);
    setShowInspector(true);
  };
  const [positionCache] = useState(() => new Map([...loadPositions(), ...Object.entries(positions ?? {})]));
  const positionsRef = useRef<Map<string, Point>>(positionCache);
  const declared = useMemo(
    () =>
      api.records?.constellations ??
      (constellations ?? [])
        .filter((c) => c.state === 'declared')
        .map((c) => ({
          tag: c.tag,
          name: c.name,
          state: 'declared' as const,
          created_at: '',
          updated_at: '',
        })),
    [constellations, api.records],
  );

  // Converte projetos, tarefas, sessões e relações do Bordo para o motor original do Atlas (`buildGraph`)
  const coreData = useMemo(() => {
    const coreProjects: CoreProject[] = projects.map((p) => ({
      id: p.id,
      name: p.name,
      subtitle: p.nextStep || null,
      description: p.context || null,
      status: p.status === 'done' || p.status === 'archived' ? 'completed' : p.status,
      category: p.category || null,
      tags: p.tags,
      metadata: p.client ? { client: p.client } : {},
      created_at: p.createdAt,
      updated_at: p.updatedAt,
      archived_at: p.status === 'archived' ? p.updatedAt : null,
      first_observed_at: p.createdAt,
    }));

    const coreTasks: CoreTask[] = tasks.map((t) => ({
      id: t.id,
      project_id: t.projectId,
      title: t.title,
      description: null,
      status: t.status,
      priority: null,
      due_date: t.dueDate ?? null,
      category: null,
      tags: t.tags,
      metadata: {},
      created_at: t.createdAt,
      updated_at: t.updatedAt,
      completed_at: t.status === 'completed' ? t.updatedAt : null,
      archived_at: null,
      first_observed_at: t.createdAt,
    }));

    // Projeta decisões da Memória Temporal como tarefas/marcos vinculáveis ou mantém nas fichas
    const taskIds = new Map(
      coreTasks.filter((t) => t.id.startsWith('api-task-')).map((t) => [t.id.slice(9), t.id]),
    );
    const coreRelations: CoreRelation[] =
      api.relations ??
      memoryEdges
        .filter((e) => e.origin === 'declared')
        .map((e) => ({
          id: e.id,
          source_type: taskIds.has(e.source) ? 'task' : 'project',
          source_id: taskIds.get(e.source) ?? e.source,
          target_type: taskIds.has(e.target) ? 'task' : 'project',
          target_id: taskIds.get(e.target) ?? e.target,
          relation_type:
            e.type === 'relates_to' && /^[a-z][a-z_]{1,39}$/.test(e.label)
                ? e.label
                : e.type,
          state: 'declared',
          origin: e.origin === 'declared' ? 'user' : 'agent',
          metadata: { evidence: e.evidence.length ? e.evidence : [e.label] },
          created_at: e.createdAt,
          updated_at: e.createdAt,
        }));

    const lastActivity = new Map<string, string>();
    const recentEvents: ActivityEvent[] = [];
    for (const p of projects) {
      lastActivity.set(p.id, p.lastActivityAt);
    }
    for (const s of sessions) {
      const t = Date.parse(s.updatedAt);
      if (!Number.isNaN(t)) {
        recentEvents.push({ project_id: s.projectId, agent: s.tool, t });
      }
    }

    return { coreProjects, coreTasks, coreRelations, lastActivity, recentEvents };
  }, [projects, tasks, sessions, memoryEdges, api.relations]);

  const currentGraph: GraphResult = useMemo(() => {
    const now = new Date();
    const built = buildGraph({
      projects: coreData.coreProjects,
      tasks: coreData.coreTasks,
      relations: coreData.coreRelations,
      constellations: declared,
      last_activity: coreData.lastActivity,
      recent_events: coreData.recentEvents,
      positions: positionsRef.current,
      now,
      today: now.toISOString().slice(0, 10),
      options: { tasks: 'open' },
    });
    if (built.new_positions.length > 0) {
      for (const np of built.new_positions) {
        positionsRef.current.set(np.id, { x: np.x, y: np.y });
      }
      savePositions(positionsRef.current);
    }
    return built;
  }, [coreData, declared]);

  const graph: GraphResult = useMemo(() => {
    if (!atDay) return currentGraph;
    if (api.historical) return api.historical;
    const now = new Date(`${atDay.slice(0, 10)}T23:59:59.999`);
    const cutoff = now.getTime();
    return buildGraph({
      projects: coreData.coreProjects.filter((p) => Date.parse(p.created_at) <= cutoff),
      tasks: coreData.coreTasks.filter((t) => Date.parse(t.created_at) <= cutoff),
      relations: coreData.coreRelations.filter((r) => Date.parse(r.updated_at) <= cutoff),
      constellations: declared.filter((c) => !!c.created_at && Date.parse(c.updated_at) <= cutoff),
      last_activity: new Map([...coreData.lastActivity].filter(([, t]) => Date.parse(t) <= cutoff)),
      recent_events: coreData.recentEvents.filter((e) => e.t <= cutoff),
      positions: positionsRef.current,
      now,
      today: atDay.slice(0, 10),
      options: { tasks: 'open' },
      history: { at: now, approximate: true },
    });
  }, [atDay, currentGraph, coreData, declared, api.historical]);

  const ghosts = useMemo(() => {
    if (!atDay) return undefined;
    const present = new Set(graph.nodes.map((n) => n.id));
    return currentGraph.nodes.filter((n) => !present.has(n.id));
  }, [atDay, graph, currentGraph]);

  const activity: ActivityResult = useMemo(() => {
    const dates = [
      ...projects.map((p) => p.createdAt),
      ...tasks.map((t) => t.createdAt),
      ...sessions.map((s) => s.updatedAt),
      ...memoryFacts.map((f) => f.validFrom),
    ]
      .filter((iso) => Number.isFinite(Date.parse(iso)) && Date.parse(iso) > 0)
      .sort();
    const start = dates[0] ?? new Date(Date.now() - 30 * 86_400_000).toISOString();
    const end = new Date().toISOString();
    const startMs = Date.parse(start);
    const bucketsMap = new Map<string, { start: string; count: number; mine: number }>();

    const addBucket = (iso: string, projectId: string) => {
      const t = Date.parse(iso);
      if (Number.isNaN(t) || t <= 0) return;
      const week = Math.max(0, Math.floor((t - startMs) / (7 * 86_400_000)));
      const key = new Date(startMs + week * 7 * 86_400_000).toISOString().slice(0, 10);
      const cur = bucketsMap.get(key) ?? { start: `${key}T00:00:00Z`, count: 0, mine: 0 };
      cur.count += 1;
      if (entity && projectId === entity) cur.mine += 1;
      bucketsMap.set(key, cur);
    };

    tasks.forEach((t) => addBucket(t.createdAt, t.projectId ?? ''));
    sessions.forEach((s) => addBucket(s.updatedAt, s.projectId));
    memoryFacts.forEach((f) => addBucket(f.validFrom, f.projectId));

    return {
      bucket: 'week',
      domain: { start, end },
      buckets: [...bucketsMap.values()].sort((a, b) => a.start.localeCompare(b.start)),
      coverage: { observed_from: start, registered_from: start, partial: true },
    };
  }, [projects, tasks, sessions, memoryFacts, entity]);

  const lanesData: LanesResult = useMemo(() => {
    return {
      from: activity.domain.start,
      to: activity.domain.end,
      lanes: projects.map((p) => ({
        project_id: p.id,
        marks: [
          ...sessions
            .filter((s) => !!s.updatedAt && s.projectId === p.id)
            .map((s) => ({
              t: s.updatedAt,
              recorded_at: s.updatedAt,
              k: 'observed' as const,
              text: s.title,
              source: s.tool,
            })),
          ...memoryFacts
            .filter((f) => f.projectId === p.id)
            .map((f) => ({
              t: f.validFrom,
              recorded_at: f.recordedAt,
              k: f.kind === 'decision' ? ('done' as const) : ('e' as const),
              text: f.title,
              source: f.source,
            })),
        ],
      })),
    };
  }, [projects, sessions, memoryFacts, activity.domain]);

  useEffect(() => {
    if (!playing) return;
    const start = new Date(activity.domain.start);
    const end = new Date(activity.domain.end);
    const from = parseDay(atDay)?.getTime() ?? start.getTime();
    const frames = playbackFrames(
      new Date(from < end.getTime() - 86_400_000 ? from : start.getTime()),
      end,
      7,
    );
    let i = 0;
    const timer = window.setInterval(() => {
      const day = frames[i++];
      if (day === undefined) {
        setPlaying(false);
        return;
      }
      setAtDay(day);
      if (day === null) setPlaying(false);
    }, 850);
    return () => window.clearInterval(timer);
  }, [playing, activity.domain.start, activity.domain.end]);

  const idx = useMemo(() => indexGraph(graph), [graph]);
  const windowDays = (WINDOWS[winIdx] ?? WINDOWS[0]!).days;
  const filters: Filters = useMemo(
    () => ({ status: statusFilter, shortcut, tag: tagFilter, windowDays }),
    [statusFilter, shortcut, tagFilter, windowDays],
  );
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return null;
    return new Set(
      graph.nodes
        .filter((n) => n.title.toLowerCase().includes(t) || (n.subtitle ?? '').toLowerCase().includes(t))
        .map((n) => n.id),
    );
  }, [q, graph]);

  const selectedNode = entity ? (idx.nodes.get(entity) ?? null) : null;
  const impact = useMemo(() => {
    if (!entity || !impactScope?.has(entity) || !idx.nodes.has(entity)) return undefined;
    return impactPaths(entity,graph.edges,impactScope);
  }, [entity,graph,impactScope,idx]);
  const selectedEdge = edgeId ? (idx.edges.get(edgeId) ?? null) : null;
  const selectedProjectIdResolved = selectedNode?.project_id ?? selectedNode?.id ?? null;
  const selectedProject = selectedProjectIdResolved
    ? (projects.find((p) => p.id === selectedProjectIdResolved) ?? null)
    : null;
  const projSessions = selectedProject ? sessions.filter((s) => s.projectId === selectedProject.id) : [];
  const projDecisions = selectedProject
    ? memoryFacts.filter((f) => f.projectId === selectedProject.id && f.kind === 'decision')
    : [];
  const projProcs = selectedProject ? processes.filter((pr) => pr.projectId === selectedProject.id) : [];
  const evidenceSession = evidence && resolveMemorySession(evidence, projects, sessions);
  const topicLayer = useTopicLayer(
    JSON.stringify([entity, atDay, view, lens, focus, q, filters, showInspector, editor, playing]),
    showInspector && !editor && !playing && view === 'map' && selectedNode?.type === 'project'
      ? selectedNode.id : undefined,
    atDay ? new Date(atDay.slice(0, 10) + 'T23:59:59.999').toISOString() : undefined,
    graph, projects, sessions, onNeighbors, onOpenSession,
  );
  React.useLayoutEffect(() => {
    if (evidence && !evidenceSession) {
      setEvidence(undefined);
      setMissingEvidence(true);
    }
  }, [evidence, evidenceSession]);

  return (
    <div data-bordo-memory-ready="true" className="bordo-atlas flex flex-col gap-3 h-full min-h-[565px]">
      {(missingEvidence || (evidence && !evidenceSession)) && (
        <div role="status" className="flex items-center justify-between gap-2 text-xs text-ink-soft">
          A fonte não está disponível no acervo atual. Confira o acesso e a sessão de origem.
          <Button size="sm" variant="ghost" onClick={() => {
            setMissingEvidence(false);
            setEvidence(undefined);
          }}>Dispensar</Button>
        </div>
      )}
      {/* Cabeçalho com o Design System Bordo + controles originais do Atlas */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-line rounded-[8px] px-4 py-3">
        <div className={cx("min-w-0 w-full",global && "flex items-center flex-wrap justify-between gap-2")}>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-editorial text-[24px] leading-none text-ink m-0">Atlas</h1>
            <span className="text-[13px] text-ink-lede font-editorial">{global ? 'Como os projetos se conectam hoje?' : LENS_QUESTION[lens]}</span>
            {!global && <div className="ml-auto flex items-center flex-wrap gap-1.5">            <button
              type="button"
              aria-pressed={showInspector && !editor}
              className="text-xs px-2 py-1 rounded border border-line hover:bg-paper-hover cursor-pointer"
              onClick={() => {
                setEditor(null);
                setShowInspector((v) => !!editor || !v);
              }}
            >
              {showInspector && !editor ? 'Ocultar ficha' : 'Ficha'}
            </button>
            {onAtlasRequest && !atDay && (
              <>
                <Button
                  size="sm"
                  className="aria-pressed:bg-moss-wash aria-pressed:text-moss aria-pressed:border-moss"
                  onClick={() => manage('relations')}
                  aria-pressed={editor === 'relations' && showInspector}
                >
                  Relações
                </Button>
                <Button
                  size="sm"
                  className="aria-pressed:bg-moss-wash aria-pressed:text-moss aria-pressed:border-moss"
                  onClick={() => manage('tags')}
                  aria-pressed={editor === 'tags' && showInspector}
                >
                  Constelações
                </Button>
              </>
            )}
</div>}
          </div>
          <div className={cx("flex flex-wrap items-center gap-1.5", !global && "mt-2")}>
            {!global && <>
            {LENSES.map((l) => (
              <PillFilter key={l} active={lens === l} onClick={() => setLens(l)}>
                {LENS_LABEL[l]}
              </PillFilter>
            ))}
            <span className="text-xs ml-2 pl-3 border-l border-line text-ink-quiet">Filtrar</span>
            {SHORTCUTS.map((sc) => (
              <PillFilter
                key={sc}
                active={shortcut === sc}
                onClick={() => setShortcut((cur) => (cur === sc ? null : sc))}
              >
                {SHORTCUT_LABEL[sc]}
              </PillFilter>
            ))}
            {hasFilters(filters) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setStatusFilter('all');
                  setShortcut(null);
                  setTagFilter('');
                }}
              >
                Limpar filtros
              </Button>
            )}
            </>}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {!global && <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar no Atlas…"
              aria-label="Buscar no Atlas"
              className="pl-8 pr-3 py-1.5 text-[13px] bg-paper border border-line-input rounded-[5px] text-ink w-48"
            />
          </div>}
          <div className="inline-flex rounded-[5px] border border-line-control bg-paper p-0.5">
            {(
              [
                ['map', 'Mapa', Compass],
                ['topo', 'Topografia', Mountain],
                ['universe', 'Grafo', Network],
                ['list', 'Lista', List],
                ['lanes', 'Linhas', GitCommitHorizontal],
              ] as const
            ).map(([v, label, Icon]) => (
              <button
                key={v}
                type="button"
                aria-pressed={global ? v === 'universe' : view === v}
                onClick={() => {
                  setRecoveredFocus(undefined); setGlobal(v === 'universe');
                  if (v === 'universe') setPlaying(false);
                  else setView(v);
                }}
                className={cx(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] text-[12.5px] font-medium cursor-pointer transition-colors',
                  (global ? v === 'universe' : view === v) ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink',
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
          </div>
        </div>
      </div>

      {global && (
        <Universe
          key={recoveredFocus?.revision}
          recoveredFocus={recoveredFocus}
          projects={projects}
          sessions={sessions}
          relations={coreData.coreRelations}
          memory={memoryEdges}
          memoryFacts={memoryFacts}
          tasks={tasks}
          constellations={constellations}
          initialProjectId={entity}
          load={onUniverse ?? (async () => null)}
          readRecovered={readRecovered}
          open={onOpenProject}
          session={onOpenSession}
          onOpenChat={onOpenChat}
          onOpenMemory={onOpenMemory}
          onOpenTask={onOpenTask}
        />
      )}
      {/* Palco original do Atlas + Ficha 360° integrada */}
      <div inert={global || undefined} style={global ? {position:"absolute", visibility:"hidden",pointerEvents:"none",inset:0} : undefined} className="atlas-split flex gap-3 flex-1 min-h-[540px]">
        <div className="bg-card border border-line rounded-[8px] flex-1 flex flex-col overflow-hidden min-h-[520px] min-w-0">
          <div className="flex-1 min-h-[440px] flex flex-col relative">
            {view === 'map' && (
              <AtlasMap
                graph={topicLayer.projected}
                revealNeighbors={topicLayer.active}
                lens={lens}
                entity={entity}
                edge={topicLayer.highlight ?? edgeId}
                focus={focus}
                filters={filters}
                hits={hits}
                ghosts={ghosts}
                onEntity={(id) => {
                  setEntity(id);
                  setShowInspector(!!id);
                  setEditor(null);
                  setEdgeId(null);
                }}
                onEdge={(id) => {
                  if (topicLayer.select(id)) return;
                  setEdgeId(id);
                  setShowInspector(!!id);
                  setEditor(null);
                  setEntity(null);
                }}
                onFocus={setFocus}
              />
            )}
            {view === 'topo' && (
              <AtlasTopography
                graph={topicLayer.projected}
                projects={projects}
                sessions={sessions}
                tasks={tasks}
                memoryFacts={memoryFacts}
                memoryEdges={memoryEdges}
                constellations={constellations ?? []}
                relations={coreData.coreRelations}
                lens={lens}
                entity={entity}
                focus={focus}
                filters={filters}
                hits={hits}
                onEntity={(id) => {
                  setEntity(id);
                  setShowInspector(!!id);
                  setEditor(null);
                  setEdgeId(null);
                }}
                onFocus={setFocus}
                onMoveProjectRegion={
                  onAtlasRequest
                    ? async (proj, target) => {
                        if (!proj.apiId) return;
                        if (target.kind === 'constellation') {
                          const nextTags = Array.from(
                            new Set([
                              ...proj.tags.filter((t) => t.toLowerCase() !== proj.regionTag?.toLowerCase()),
                              target.key,
                            ]),
                          );
                          await onAtlasRequest('updateProject', { tags: nextTags }, proj.apiId);
                        } else if (target.kind === 'category') {
                          await onAtlasRequest('updateProject', { category: target.name }, proj.apiId);
                        }
                      }
                    : undefined
                }
              />
            )}
            {view === 'list' && (
              <div className="flex-1 overflow-auto p-3">
                <AtlasList
                  graph={graph}
                  entity={entity}
                  focus={focus}
                  filters={filters}
                  hits={hits}
                  names={new Map(graph.constellations.map((c) => [c.tag, c.name]))}
                  onEntity={(id) => {
                    setEntity(id);
                    setShowInspector(!!id);
                    setEditor(null);
                    setEdgeId(null);
                  }}
                  onClear={() => {
                    setStatusFilter('all');
                    setShortcut(null);
                    setTagFilter('');
                  }}
                  onUniverse={() => setFocus(null)}
                />
              </div>
            )}
            {view === 'lanes' && (
              <div className="flex-1 overflow-auto p-3">
                <AtlasLanes
                  graph={graph}
                  domain={activity.domain}
                  at={atDay}
                  entity={entity}
                  filters={filters}
                  hits={hits}
                  lanesData={lanesData}
                  onEntity={(id) => {
                    setEntity(id);
                    setShowInspector(!!id);
                    setEditor(null);
                    setEdgeId(null);
                  }}
                />
              </div>
            )}
          </div>

          {atDay && (
            <div className="flex items-center gap-2 justify-between px-3 py-1.5 border-t border-line text-xs text-ink-quiet">
              <span role="status">
                {api.historical
                  ? graph.meta.approximate ? 'Reconstrução aproximada da API' : 'Histórico da API · apenas registros do Bordo'
                  : api.loadingDay
                    ? 'Consultando histórico…'
                    : playing
                      ? 'Prévia local · pause para consultar o histórico'
                      : 'Estimativa local · histórico da API indisponível'}{' '}
                · Somente leitura
              </span>
              <Button
                size="sm"
                onClick={() => {
                  setAtDay(null);
                  setPlaying(false);
                }}
              >
                Voltar a hoje
              </Button>
            </div>
          )}
          <AtlasDock
            activity={activity}
            at={atDay}
            win={winIdx}
            playing={playing}
            approximate={graph.meta.approximate}
            onAt={(next) => {
              setPlaying(false);
              setEditor(null);
              setAtDay(next);
            }}
            onWin={setWinIdx}
            onPlay={() => {
              setEditor(null);
              setPlaying((p) => !p);
            }}
          />
        </div>

        {/* Ficha 360° com camadas operacionais (sessões, ambiente, decisões, relações) */}
        {showInspector && (
          <Frame
            key={editor ?? edgeId ?? entity ?? 'overview'}
            title={
              editor === 'relations'
                ? 'Relações'
                : editor === 'tags'
                  ? 'Constelações'
                  : (selectedNode?.title ?? (selectedEdge ? 'Relação no Atlas' : 'Ficha do Atlas'))
            }
            action={
              <button
                className="cursor-pointer px-1 text-lg"
                aria-label="Fechar ficha do Atlas"
                onClick={() => {
                  setShowInspector(false);
                  setEditor(null);
                }}
              >
                ×
              </button>
            }
            subtitle={
              editor
                ? undefined
                : selectedNode
                  ? (selectedNode.type === 'task' ? 'Tarefa' : (selectedNode.category ?? 'Projeto')) +
                    ' · ' +
                    (
                      {
                        open: 'Aberta',
                        doing: 'Em andamento',
                        completed: 'Concluído',
                        active: 'Ativo',
                        paused: 'Pausado',
                      } as Record<string, string>
                    )[selectedNode.status]
                  : selectedEdge
                    ? undefined
                    : 'Selecione um projeto, tarefa ou relação'
            }
            className="w-[360px] shrink-0 max-w-full overflow-auto [overflow-wrap:anywhere]"
          >
            {!editor && !atDay && evidence && evidenceSession && entity === evidence.projectId && (
              <section key={evidence.sessionId + ':' + evidence.revision} aria-label="Evidência da memória"
                className="mb-3 space-y-2 border-b border-line pb-3 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-ink">Fonte da resposta</strong>
                  <AgentBadge agent={evidenceSession.tool} />
                </div>
                <p className="text-xs text-ink-quiet">{evidenceSession.title}</p>
                <blockquote className="m-0 max-h-44 overflow-auto whitespace-pre-wrap border-l-2 border-moss pl-3 leading-relaxed text-ink" tabIndex={0}>
                  {evidence.excerpt}
                </blockquote>
                <p className="text-xs text-ink-quiet">{evidence.source} · Revisão {evidence.revision}</p>
                {onOpenSession && (
                  <Button size="sm" variant="primary" onClick={() => onOpenSession(evidenceSession)}>
                    Abrir sessão no Bordo <ArrowUpRight className="w-3.5 h-3.5" />
                  </Button>
                )}
              </section>
            )}
            {topicLayer.panel}
            {!editor && comparison && comparison.id===entity && comparison.at===atDay && (
              <section className="mb-3 space-y-1 border-b border-line pb-3 text-xs" aria-label="Comparação de datas">
                <strong>Impacto nas duas datas</strong>
                <p className="whitespace-pre-wrap leading-relaxed">{comparison.text}</p>
              </section>
            )}
            {!editor && impact && !(comparison && comparison.id===entity && comparison.at===atDay) && (
              <section className="space-y-2 mb-3 pb-3 border-b border-line text-xs" aria-label="Impacto no Atlas">
                <strong>Bloqueios declarados</strong>
                {!impact.paths.length && <p>Nenhum bloqueio declarado neste recorte.</p>}
                {impact.paths.map((path,i) => (
                  <div key={i}>
                    {path.ids.map((id,j) => (
                      <React.Fragment key={j}>
                        {j>0 && ' → '}
                        <button type="button" className="cursor-pointer hover:underline text-moss"
                          title={path.evidence[j-1] || idx.nodes.get(id)?.title}
                          onClick={()=>setEntity(id)}>{idx.nodes.get(id)?.title}</button>
                      </React.Fragment>
                    ))}
                    {path.cycle && ' · ciclo interrompido'}
                    {path.truncated && ' · limite de profundidade'}
                  </div>
                ))}
                {impact.clipped && <p>Há outras cadeias fora desta amostra.</p>}
                {!!impact.inferred.length && <p>Sinais sem bloqueio comprovado · {impact.inferred.map(id=>idx.nodes.get(id)?.title).join(', ')}</p>}
              </section>
            )}
            {!editor && atDay && !selectedNode && entity && !api.loadingDay && <p className="text-xs">Item ausente neste recorte. Volte a hoje para recuperar a seleção.</p>}
            {editor && onAtlasRequest && !atDay ? (
              <AtlasEditor
                api={api}
                mode={editor}
                request={onAtlasRequest}
                entity={entity}
                edge={selectedEdge}
                focus={focus}
                onDone={() => {setFocus(null);relationsChanged()}}
              />
            ) : atDay && selectedNode ? (
              <div className="text-[13px] space-y-2">
                <p>{selectedNode.subtitle || 'Estado da entidade na data selecionada.'}</p>
                {selectedNode.due_date && <p>Prazo · {selectedNode.due_date}</p>}
                {selectedNode.signals && (
                  <p>
                    {selectedNode.signals.open} abertas · {selectedNode.signals.doing} em andamento ·{' '}
                    {selectedNode.signals.done} concluídas
                  </p>
                )}
                <p className="text-ink-quiet">Volte a hoje para ver a ficha atual ou fazer alterações.</p>
              </div>
            ) : (
              <>
                {selectedNode?.type === 'task' && onOpenTask && selectedNode.id.startsWith('api-task-') && (
                  <Button
                    size="sm"
                    variant="primary"
                    className="mb-3"
                    onClick={() => onOpenTask(selectedNode.id)}
                  >
                    Abrir ficha da tarefa
                  </Button>
                )}
                {onAtlasRequest &&
                  !atDay &&
                  selectedNode &&
                  (api.entities.some((e) => e.local === entity) ? (
                    <Button size="sm" className="mb-3" onClick={() => manage('relations')}>
                      Relacionar a outro item
                    </Button>
                  ) : (
                    <p className="text-xs text-ink-quiet">
                      Item local. Para criar vínculos, cadastre-o no Bordo.
                    </p>
                  ))}
                {selectedProject ? (
                  <div className="space-y-4">
                    {selectedProject.nextStep && (
                      <p className="text-[13px] text-ink-soft m-0">{selectedProject.nextStep}</p>
                    )}

                    <div className="grid grid-cols-2 gap-2 text-[12px]">
                      <div className="rounded-[5px] bg-paper-sunk px-2.5 py-2">
                        <div className="font-semibold text-ink tabular-nums">{projSessions.length}</div>
                        <div className="text-ink-quiet">Sessões</div>
                      </div>
                      <div className="rounded-[5px] bg-paper-sunk px-2.5 py-2">
                        <div className="font-semibold text-ink tabular-nums">{projDecisions.length}</div>
                        <div className="text-ink-quiet">Decisões</div>
                      </div>
                      <div className="rounded-[5px] bg-paper-sunk px-2.5 py-2">
                        <div className="font-semibold text-ink tabular-nums">{projProcs.length}</div>
                        <div className="text-ink-quiet">Processos</div>
                      </div>
                      <div className="rounded-[5px] bg-paper-sunk px-2.5 py-2">
                        <div className="font-semibold text-ink tabular-nums">
                          {projProcs.reduce((acc, p) => acc + p.rssMiB, 0)} MiB
                        </div>
                        <div className="text-ink-quiet">RAM ativa</div>
                      </div>
                    </div>

                    {projDecisions.length > 0 && (
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-terracotta mb-1.5">
                          Decisões na Memória ({projDecisions.length})
                        </div>
                        <ul className="space-y-1.5 list-none p-0 m-0">
                          {projDecisions.slice(0, 5).map((d) => (
                            <li
                              key={d.id}
                              className="rounded-[5px] border border-line-soft bg-paper p-2 text-[12.5px]"
                            >
                              <div className="font-medium text-ink">{d.title}</div>
                              <div className="text-[11px] text-muted mt-0.5">
                                {d.validFrom.slice(0, 10)} · {d.source}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {projSessions.length > 0 && (
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-quiet mb-1.5">
                          Sessões recentes
                        </div>
                        <div className="space-y-1.5">
                          {projSessions.slice(0, 4).map((s) => (
                            <div
                              key={s.uid}
                              className="flex items-center justify-between gap-2 text-[12px]"
                            >
                              <span className="truncate text-ink-soft">{s.title}</span>
                              <AgentBadge agent={s.tool} />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col gap-1.5 pt-2 border-t border-line-soft">
                      <Button variant="primary" size="sm" onClick={() => onOpenProject(selectedProject.id)}>
                        Abrir projeto <ArrowUpRight className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => onOpenChat(selectedProject.id)}>
                        <MessageSquare className="w-3.5 h-3.5" /> Conversar sobre este projeto
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onOpenMemory(selectedProject.id)}>
                        <Brain className="w-3.5 h-3.5" /> Ver na Memória Temporal
                      </Button>
                    </div>
                  </div>
                ) : selectedEdge ? (
                  <div className="space-y-3 text-[13px]">
                    <Badge tone={selectedEdge.origin === 'declared' ? 'terracotta' : 'neutral'}>
                      {selectedEdge.origin === 'declared' ? 'Relação declarada (fato)' : 'Sinal derivado'}
                    </Badge>
                    <p className="text-ink-soft m-0">
                      {idx.nodes.get(selectedEdge.source)?.title ?? selectedEdge.source}{' '}
                      <strong>
                        {selectedEdge.origin === 'derived'
                          ? 'pode ter relação com'
                          : (verbs[selectedEdge.type] ?? selectedEdge.type.replaceAll('_', ' '))}
                      </strong>{' '}
                      {idx.nodes.get(selectedEdge.target)?.title ?? selectedEdge.target}
                    </p>
                    {onAtlasRequest &&
                      !atDay &&
                      api.entities.some((e) => e.local === selectedEdge.source) &&
                      api.entities.some((e) => e.local === selectedEdge.target) && (
                        <Button size="sm" onClick={() => manage('relations')}>
                          {selectedEdge.origin === 'declared' ? 'Editar relação' : 'Avaliar sinal'}
                        </Button>
                      )}
                    {selectedEdge.evidence.length > 0 && (
                      <ul className="pl-4 m-0 text-[12px] text-ink-quiet space-y-1">
                        {selectedEdge.evidence.map((ev, i) => (
                          <li key={i}>{ev}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5 text-[13px] text-ink-soft">
                    <p className="m-0">
                      Universo com <strong>{graph.meta.counts.projects} projetos</strong>,{' '}
                      <strong>{graph.constellations.length} constelações</strong> e{' '}
                      <strong>{graph.edges.length} relações</strong>, com posições persistidas neste Mac.
                    </p>
                    <p className="m-0 text-[12px] text-ink-quiet">
                      Clique em uma constelação para focar, use a roda do mouse para zoom semântico e a
                      linha do tempo para consultar o histórico.
                    </p>
                  </div>
                )}
              </>
            )}
          </Frame>
        )}
      </div>
    </div>
  );
}
