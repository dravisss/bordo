import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Brain,
  Ellipsis,
  History,
  ListFilter,
  X,
  Network,
  Compass,
  GitCommitHorizontal,
  List,
  MessageSquare,
  Mountain,
  Search,
  Trees,
} from 'lucide-react';
import type { DeliverableItem, EnvironmentSnapshot, MemoryEdge, MemoryFact, ProcessInfo, Project, SessionRecord, TaskItem } from '@bordo/domain';
import { AgentBadge, Badge, BordoPopover, Button, Frame, PillFilter, cx } from '@bordo/ui';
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
import { AtlasVilas } from './AtlasVilas';
import { FLUTUA, type Gaveta } from './vilas/estilo';
import type { Dentro } from './vilas/Interior';
import type { GuardaTerritorio } from './vilas/territorio';
import { AtlasMap } from './original/AtlasMap';
import { AtlasList } from './original/AtlasList';
import { AtlasLanes } from './original/AtlasLanes';
import { AtlasDock } from './original/AtlasDock';
import { hasFilters, indexGraph, type Filters } from './original/model';
import { LENSES, SHORTCUTS, type AtlasView, type Lens, type Shortcut } from './original/state';
import { WINDOWS, parseDay, playbackFrames, shortDay } from './original/time';
import './original/atlas.css';
import { AtlasEditor, verbs } from './AtlasEditor';
import { impactoNoMapa } from './vilas/impacto';
import { type AtlasComparison, impactOf, markAtlasDay, observeAtlas, relationsChanged } from './impact';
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

/** Última vista aberta, para um pedido da conversa voltar a ela. */
let lastView: string = 'map';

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
  deliverables,
  territories,
  themes,
  onTerritory,
  onTheme,
  onAgents,
  environment,
  inside,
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
  deliverables?: DeliverableItem[];
  /** Território escolhido por projeto e tema escolhido por território. */
  territories?: Record<string, string>;
  themes?: Record<string, string>;
  onTerritory?: GuardaTerritorio;
  onTheme?: (territorio: string, tema: string | null) => Promise<void>;
  /** O que cada agente faz agora, para o mapa de vilas. */
  onAgents?: () => Promise<unknown>;
  environment?: EnvironmentSnapshot;
  /** Painéis do Bordo para a vila por dentro. */
  inside?: Dentro;
}) {
  const sessions = useMemo(() => catalog.filter(s => !s.archived && (!s.memoryKind || s.memoryKind === 'work')), [catalog]);
  const [global, setGlobal] = useState(false);
  const [view, setView] = useState<AtlasView>('map');
  useEffect(() => void (lastView = view), [view]);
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
  // --- nas vilas o mundo ocupa a tela: um painel por vez, sempre por cima
  const imerso = view === 'vilas' && !global;
  const [gaveta, setGaveta] = useState<Gaveta>(null);
  const [dentroDaVila, setDentroDaVila] = useState(false);
  // o menu de filtros sai da barra: só ele sabe se a busca coube lá em cima
  const barra = useRef<HTMLDivElement>(null);
  const [semBusca, setSemBusca] = useState(false);
  const abreGaveta = (g: Gaveta) => {
    setGaveta(g);
    setShowInspector(false);
    setEditor(null);
  };
  useEffect(() => {
    if (showInspector) setGaveta(null);
  }, [showInspector]);
  const api = useAtlasApi(onAtlasRequest, projects, tasks, atDay, playing);
  const [editor, setEditor] = useState<'tags' | 'relations' | null>(null);
  const [comparison,setComparison] = useState<AtlasComparison>();
  const [impactScope,setImpactScope] = useState<Set<string>>();
  const [group, setGroup] = useState<string[] | null>(null);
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
    setGlobal(false);
    // quem estava nas vilas continua nelas; vários projetos e territórios só existem lá
    const vilas = !!request.vilas || lastView === 'vilas';
    setView(vilas ? 'vilas' : 'map');
    setLens(vilas ? 'eco' : 'work');
    const wide = !!request.group || !!request.territory;
    setGroup(request.group ?? null);
    setEntity(wide ? null : request.id);
    setEdgeId(null);
    setFocus(request.territory ?? null);
    setQ('');
    setTagFilter('');
    setShortcut(null);
    setStatusFilter('all');
    setEditor(null);
    // nas vilas o cartão basta; a ficha só abre se houver algo a explicar
    setShowInspector(!wide && (!vilas || !!request.impact || !!request.comparison));
    setGaveta(null);
    setComparison(request.comparison);
    setImpactScope(request.impact ? new Set(request.allowed) : undefined);
    presentSelection.current = request.at && !wide ? {entity:request.id,edge:null,focus:null} : undefined;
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

  const chosen = useMemo(() => new Map(Object.entries(territories ?? {})), [territories]);
  // quem muda de território perde a posição antiga e entra na ilha nova do mapa plano
  const settled = useRef(chosen);
  if (settled.current !== chosen) {
    for (const id of new Set([...settled.current.keys(), ...chosen.keys()]))
      if (settled.current.get(id) !== chosen.get(id)) positionsRef.current.delete(id);
    settled.current = chosen;
  }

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
      territories: chosen,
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
  }, [coreData, declared, chosen]);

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
    const inside = graph.nodes.filter((n) => n.project_id === entity && n.id !== entity).map((n) => n.id);
    return impactOf(entity, inside, graph.edges, impactScope);
  }, [entity,graph,impactScope,idx]);
  const impactMap = useMemo(
    () => (impact && entity ? impactoNoMapa(entity, impact, (id) => idx.nodes.get(id)?.project_id ?? idx.nodes.get(id)?.id) : null),
    [impact, entity, idx],
  );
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
    showInspector && !editor && !playing && (view === 'map' || view === 'vilas') && selectedNode?.type === 'project'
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

  const vistas = (
          <div role="group" aria-label="Vista" className="inline-flex rounded-[5px] border border-line-control bg-paper p-0.5">
            {(
              [
                ['map', 'Mapa', Compass],
                ['vilas', 'Vilas', Trees],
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
                  'inline-flex items-center gap-1.5 px-2 @min-[860px]:px-2.5 py-1 rounded-[4px] text-[12.5px] font-medium cursor-pointer transition-colors',
                  (global ? v === 'universe' : view === v) ? 'bg-moss text-white' : 'text-ink-soft hover:text-ink',
                )}
              >
                <Icon className="hidden @min-[860px]:block w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
  );
  const lentes = (
            <div role="group" aria-label="Lente" className="flex gap-0.5">
              {LENSES.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={lens === l}
                  title={LENS_QUESTION[l]}
                  onClick={() => {
                    setLens(l);
                    // nas vilas, a lente escolhe a aba da lista: ela precisa estar à vista
                    if (view === 'vilas') abreGaveta('lista');
                  }}
                  className="px-2 py-1 rounded-[4px] text-[12.5px] text-ink-quiet hover:text-ink cursor-pointer aria-pressed:bg-moss-wash aria-pressed:text-moss-text aria-pressed:font-medium"
                >
                  {LENS_LABEL[l]}
                </button>
              ))}
            </div>
  );
  const atalhos = (
    <>
            {SHORTCUTS.map((sc) => (
              <button
                key={sc}
                type="button"
                aria-pressed={shortcut === sc}
                title={`Filtrar: ${SHORTCUT_LABEL[sc]}`}
                onClick={() => setShortcut((cur) => (cur === sc ? null : sc))}
                className="px-2 py-0.5 rounded-full border border-line-control text-[12px] text-ink-soft hover:text-ink hover:bg-paper-hover cursor-pointer aria-pressed:bg-moss aria-pressed:border-moss aria-pressed:text-white"
              >
                {SHORTCUT_LABEL[sc]}
              </button>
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
    </>
  );
  const busca = (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar…"
              aria-label="Buscar no Atlas"
              className="pl-8 pr-2 py-1 text-[12.5px] bg-paper border border-line-input rounded-[5px] text-ink w-32 @min-[860px]:w-56"
            />
          </div>
  );
  const tempo = (
    <>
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
    </>
  );
  useEffect(() => {
    if (!imerso || dentroDaVila) return;
    // Esc fecha o que está por cima, uma coisa por vez, até sobrar só o mundo
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (alvo?.closest?.('input,textarea,select,[contenteditable=true],[role=dialog],[data-bordo-assistant]')) return;
      if (document.querySelector('[role=dialog]')) return;
      if (showInspector) abreGaveta(null);
      else if (gaveta) setGaveta(null);
      else if (entity) setEntity(null);
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [imerso, dentroDaVila, showInspector, gaveta, entity]);
  const recortes = Number(hasFilters(filters));
  const menu =
    'flex w-full items-center gap-2 rounded-[5px] px-2 py-1.5 text-left text-[13px] text-ink cursor-pointer hover:bg-paper-hover';

  return (
    <div
      data-bordo-memory-ready="true"
      className={cx(
        'bordo-atlas flex flex-col min-h-[565px]',
        // nas vilas o mundo encosta nas bordas da janela, por cima do respiro da página
        imerso ? 'relative -m-5 h-[calc(100%+2.5rem)] overflow-hidden' : 'gap-3 h-full',
      )}
    >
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
      {imerso && !dentroDaVila && (
        <div ref={barra} className="@container absolute inset-x-3 top-3 z-20 pointer-events-none">
          <div className="flex items-center justify-between gap-2 [&>*]:pointer-events-auto">
            <div data-vilas-painel className={cx(FLUTUA, 'flex h-10 items-center gap-3 pl-3.5 pr-1')}>
              <h1 className="m-0 hidden font-editorial text-[19px] leading-none text-ink @min-[640px]:block">Atlas</h1>
              {vistas}
            </div>
            <div data-vilas-painel className={cx(FLUTUA, 'flex h-10 items-center gap-1 px-1')}>
              <div className="hidden @min-[760px]:block">{busca}</div>
              <BordoPopover.Root onOpenChange={() => setSemBusca((barra.current?.clientWidth ?? 0) < 760)}>
                <BordoPopover.Trigger asChild>
                  <Button size="sm" variant="ghost" aria-label="Filtrar">
                    <ListFilter className="w-3.5 h-3.5" />
                    <span className="hidden @min-[980px]:inline">Filtrar</span>
                    {recortes > 0 && <i className="h-1.5 w-1.5 rounded-full bg-terracotta" title="Há filtros ligados" />}
                  </Button>
                </BordoPopover.Trigger>
                <BordoPopover.Portal>
                  <BordoPopover.Content align="end" sideOffset={10} className="z-50 w-[320px] rounded-[10px] border border-line bg-card p-4">
                    {semBusca && <div className="mb-3">{busca}</div>}
                    <p className="m-0 mb-1.5 text-[12px] text-ink-quiet">O que acompanhar</p>
                    {lentes}
                    <p className="m-0 mb-1.5 mt-4 text-[12px] text-ink-quiet">Mostrar só projetos</p>
                    <div className="flex flex-wrap items-center gap-1.5">{atalhos}</div>
                  </BordoPopover.Content>
                </BordoPopover.Portal>
              </BordoPopover.Root>
              <BordoPopover.Root>
                <BordoPopover.Trigger asChild>
                  <Button size="sm" variant="ghost" aria-label="Mais do Atlas" title="Mais do Atlas">
                    <Ellipsis className="w-4 h-4" />
                  </Button>
                </BordoPopover.Trigger>
                <BordoPopover.Portal>
                  <BordoPopover.Content align="end" sideOffset={10} className="z-50 w-[210px] rounded-[10px] border border-line bg-card p-1.5">
                    <BordoPopover.Close asChild>
                      <button type="button" className={menu} onClick={() => { setEditor(null); setShowInspector(true); }}>Ficha do Atlas</button>
                    </BordoPopover.Close>
                    {onAtlasRequest && !atDay && (
                      <>
                        <BordoPopover.Close asChild>
                          <button type="button" className={menu} onClick={() => manage('relations')}>Editar relações</button>
                        </BordoPopover.Close>
                        <BordoPopover.Close asChild>
                          <button type="button" className={menu} onClick={() => manage('tags')}>Editar constelações</button>
                        </BordoPopover.Close>
                      </>
                    )}
                  </BordoPopover.Content>
                </BordoPopover.Portal>
              </BordoPopover.Root>
            </div>
          </div>
        </div>
      )}
      {!imerso && <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-line rounded-[8px] px-3 py-2">
        <div className={cx("@container min-w-0 w-full",global && "flex items-center flex-wrap justify-between gap-2")}>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-editorial text-[22px] leading-none text-ink m-0">Atlas</h1>
            <span className="hidden @min-[1080px]:inline text-[13px] text-ink-quiet font-editorial">{global ? 'Como os projetos se conectam hoje?' : LENS_QUESTION[lens]}</span>
          {vistas}
            {!global && <div className="ml-auto flex items-center flex-wrap gap-1.5">            <button
              type="button"
              aria-pressed={showInspector && !editor}
              className="text-xs px-2 h-7 rounded-[5px] border border-line-control hover:bg-paper-hover cursor-pointer"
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
          <div className={cx("flex flex-wrap items-center gap-1.5", !global && "mt-1.5")}>
            {!global && <>
            {lentes}
            <span className="self-stretch w-px bg-line mx-1" aria-hidden="true" />
            {atalhos}
            </>}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {!global && busca}
        </div>
          </div>
        </div>
      </div>}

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
        <div className={cx('flex-1 flex flex-col overflow-hidden min-h-[520px] min-w-0', imerso ? 'relative' : 'bg-card border border-line rounded-[8px]')}>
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
            {view === 'vilas' && (
              <AtlasVilas
                graph={currentGraph}
                dia={graph}
                corte={atDay ? Date.parse(`${atDay.slice(0, 10)}T23:59:59.999`) / 1000 : null}
                tocando={playing}
                relations={coreData.coreRelations}
                memoryEdges={memoryEdges}
                consulta={topicLayer.active ? topicLayer.projected.edges.filter((e) => e.type === 'tema_em_comum') : undefined}
                grupo={group}
                impacto={impactMap}
                aoLimpar={() => {
                  setGroup(null);
                  setImpactScope(undefined);
                  setComparison(undefined);
                }}
                onUniverse={onUniverse}
                onEdge={(id) => {
                  setEdgeId(id);
                  setShowInspector(true);
                  setEditor(null);
                  setEntity(null);
                }}
                onGraph={(id) => {
                  setRecoveredFocus(undefined);
                  setPlaying(false);
                  if (id) setEntity(id);
                  setGlobal(true);
                }}
                projects={projects}
                sessions={sessions}
                catalog={catalog}
                tasks={tasks}
                memoryFacts={memoryFacts}
                deliverables={deliverables}
                processes={processes}
                environment={environment}
                dentro={inside}
                aoEntrar={(id) => {
                  setDentroDaVila(!!id);
                  abreGaveta(null);
                }}
                gaveta={gaveta}
                aoGaveta={abreGaveta}
                coberto={showInspector}
                acoes={{
                  projeto: onOpenProject,
                  conversa: onOpenChat,
                  ficha: () => setShowInspector(true),
                  relacionar:
                    onAtlasRequest && !atDay && api.entities.some((e) => e.local === entity)
                      ? () => manage('relations')
                      : undefined,
                }}
                lens={lens}
                entity={entity}
                focus={focus}
                filters={filters}
                hits={hits}
                territorios={territories}
                temas={themes}
                onEntity={(id) => {
                  // o cartão sobre o mapa faz o papel da ficha
                  setEntity(id);
                  setEdgeId(null);
                  abreGaveta(null);
                }}
                onFocus={setFocus}
                onAgents={onAgents}
                onTerritory={onTerritory}
                onTheme={onTheme}
                onOpenSession={onOpenSession}
                onOpenTask={onOpenTask}
                onAtlasRequest={onAtlasRequest}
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

          {!imerso ? (
            tempo
          ) : dentroDaVila ? null : gaveta === 'tempo' ? (
            <div data-vilas-painel className={cx(FLUTUA, 'absolute inset-x-3 bottom-3 z-20 flex items-center overflow-hidden')}>
              <div className="min-w-0 flex-1">{tempo}</div>
              <button
                type="button"
                aria-label="Fechar a linha do tempo"
                onClick={() => setGaveta(null)}
                className="mr-2 rounded-[4px] p-1 text-ink-quiet hover:bg-paper-hover hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div data-vilas-painel className={cx(FLUTUA, 'absolute bottom-3 left-3 z-20 flex h-9 items-center overflow-hidden text-[13px]', atDay && 'border-terracotta')}>
              <button
                type="button"
                data-abre="tempo"
                title="Abrir a linha do tempo"
                onClick={() => abreGaveta('tempo')}
                className="inline-flex h-full items-center gap-2 px-3 font-medium text-ink cursor-pointer hover:bg-paper-hover"
              >
                <History className="w-3.5 h-3.5 text-ink-quiet" />
                {atDay ? shortDay(atDay) : 'Hoje'}
              </button>
              {atDay && (
                <button
                  type="button"
                  onClick={() => { setAtDay(null); setPlaying(false); }}
                  className="h-full border-l border-line px-3 text-moss-text cursor-pointer hover:bg-paper-hover"
                >
                  Voltar a hoje
                </button>
              )}
            </div>
          )}
        </div>

        {/* Ficha 360° com camadas operacionais (sessões, ambiente, decisões, relações) */}
        {showInspector && !dentroDaVila && (
          <Frame
            {...(imerso ? { 'data-vilas-painel': '' } : {})}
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
            className={cx(
              'max-w-full overflow-auto [overflow-wrap:anywhere]',
              imerso ? cx(FLUTUA, 'absolute right-3 top-[60px] z-20 max-h-[calc(100%-120px)] w-[380px] max-w-[calc(100%-24px)]') : 'w-[360px] shrink-0',
            )}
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
                          {Math.round(projProcs.reduce((acc, p) => acc + p.rssMiB, 0))} MiB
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
