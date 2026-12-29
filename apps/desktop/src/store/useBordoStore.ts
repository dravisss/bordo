import { mergeCodex, type ExternalRow } from '../features/chat/codexLive';
import { attentionPatch, captureEvent, informational, resolve, tomorrow } from '../features/core/triageModel';
import { mapaEmTexto } from '@bordo/atlas';
import { assistantId, dispatchRound, newAssistant, scopedRoom } from '../features/chat/turns';
import { validModel, harnesses, type SessionRecord } from '@bordo/domain';
import { create } from 'zustand';
import type {
  AppPreferences,
  BordoDataset,
  ChatMessage,
  ChatRoom,
  EffortLevel,
  HarnessId,
  MemoryFact,
  ProjectTabId,
  ViewId,
} from '@bordo/domain';
import { SEED_DATASET } from '../data/seedDataset';
import {
  checkClientHealth,
  invokeNative,
  isNativeHost,
  loadRealDataset,
  loadSessionTranscript,
  refreshMacIndex,
  summarizeSessionOnDemand,
  type RealDatasetPayload,
  type SidebarConfig,
} from '../bridge/client';

export const DEFAULT_SIDEBAR_CONFIG: SidebarConfig = {
  groupOrder: ['pinned', 'work', 'agents', 'archive', 'system'],
  itemOrder: {
    work: ['now', 'projects', 'atlas', 'attention'],
    agents: ['chat', 'skills'],
    archive: ['deliverables', 'diary', 'memory', 'notes'],
    system: ['environment', 'settings'],
  },
  collapsed: {},
  leftWidth: 224,
  rightWidth: 296,
  leftOpen: true,
  rightOpen: false,
};

const RETIRED_SIDEBAR_ITEMS = new Set(['resume']);

function sanitizeSidebar(raw: Partial<SidebarConfig>): SidebarConfig {
  const merged: SidebarConfig = {
    ...DEFAULT_SIDEBAR_CONFIG,
    ...raw,
    itemOrder: {
      ...DEFAULT_SIDEBAR_CONFIG.itemOrder,
      ...(raw.itemOrder ?? {}),
    },
  };
  const cleanOrder: Record<string, string[]> = {};
  for (const [group, items] of Object.entries(merged.itemOrder)) {
    cleanOrder[group] = (items ?? []).filter((id) => !RETIRED_SIDEBAR_ITEMS.has(id));
  }
  if (!Object.values(cleanOrder).some(items=>items.includes('sessions'))) {
    const agents=cleanOrder.agents ?? [];
    agents.splice(agents.indexOf('chat')+1,0,'sessions');
    cleanOrder.agents=agents;
  }
  return { ...merged, itemOrder: cleanOrder };
}

function loadLocalSidebar(): SidebarConfig {
  try {
    const raw = localStorage.getItem('bordo:sidebar:v1');
    if (raw) return sanitizeSidebar(JSON.parse(raw));
  } catch {}
  return DEFAULT_SIDEBAR_CONFIG;
}

export function saveLocalSidebar(cfg: SidebarConfig) {
  try {
    localStorage.setItem('bordo:sidebar:v1', JSON.stringify(cfg));
  } catch {}
}

type SessionFilter={tool:string;project:string;origin:string;period:string;allowed?:string[]};
interface NavEntry {
  filter?:SessionFilter;
  session?:string|null;
  search?:string;
  scroll?:number;
  view: ViewId;
  projectId: string | null;
  projectTab: ProjectTabId;
}

const EMPTY_DATASET: BordoDataset = {
  generatedAt: new Date().toISOString(),
  projects: [],
  tasks: [],
  sessions: [],
  deliverables: [],
  environment: {
    sampledAt: new Date().toISOString(),
    diskFreeGiB: 0,
    diskTotalGiB: 0,
    totalCpuPercent: 0,
    totalRssMiB: 0,
    processes: [],
    worktrees: [],
  },
  skills: [],
  memoryFacts: [],
  memoryEdges: [],
  attention: [],
  hermesRecs: [],
  diary: [],
};

function createDefaultRoom(): ChatRoom {
  return {
    id: 'room-global',
    title: 'Conversa global',
    scopeMode: 'all',
    projectIds: [],
    participants: ['Hermes'],
    mode: 'sequential',
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

interface BordoState {
  dataset: BordoDataset;
  loading: boolean;
  refreshing: boolean;
  view: ViewId;
  selectedProjectId: string | null;
  projectTab: ProjectTabId;
  history: NavEntry[];
  sessionFilter?:SessionFilter;
  sessionSearch?:string;
  sessionScroll?:number;

  leftOpen: boolean;
  rightOpen: boolean;
  sidebarConfig: SidebarConfig;
  assistantOpen: boolean;
  commandOpen: boolean;
  toast: string | null;

  rooms: ChatRoom[];
  activeRoomId: string;
  drafts: Record<string, string>;
  busyRoomId: string | null;

  defaultAgent:HarnessId;
  assistantRoom: ChatRoom;
  focusedTaskId?: string;
  assistantContext: string;
  newAssistant: () => void;
  setAssistantContext: (text: string) => void;
  busyRooms: string[];
  resumeSession: (session: SessionRecord) => Promise<void>;
  assistantDraft: string;
  assistantScope: 'all' | 'project' | 'session' | 'selection';
  assistantBusy: boolean;
  activeSessionUid: string | null;

  sessionSummaryLoadingId: string | null;
  preferences: AppPreferences;

  hydrateFromNative: () => Promise<void>;
  applyNativeDataset: (data: RealDatasetPayload) => void;
  triggerRefreshIndex: () => Promise<void>;
  refreshClientHealth: () => Promise<void>;

  navigate: (view: ViewId, opts?: { projectId?: string | null; tab?: ProjectTabId }) => void;
  goBack: () => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  toggleSidebarGroup: (groupId: string) => void;
  moveSidebarGroup: (groupId: string, dir: -1 | 1) => void;
  moveSidebarItem: (groupId: string, itemId: string, dir: -1 | 1) => void;
  setSidebarWidth: (side: 'left' | 'right', width: number) => void;
  resetSidebarConfig: () => void;
  setAssistantOpen: (open: boolean) => void;
  setCommandOpen: (open: boolean) => void;
  notify: (msg: string) => void;

  updateProjectField: (projectId: string, field: 'nextStep' | 'context', value: string) => Promise<boolean>;
  toggleProjectPin: (projectId: string) => void;
  captureNote: (title: string, projectId: string | null) => void;
  toggleTaskStatus: (taskId: string) => void;
  setTaskStatus: (taskId: string, status: 'open' | 'doing' | 'completed') => Promise<void>;
  relinkTask: (taskId: string, projectId: string | null) => void;

  resolveAttention: (id: string, resolution: 'accepted' | 'dismissed' | 'snoozed') => void;
  undoAttention: (id: string) => void;
  updateHermesRec: (id: string, status: 'accepted' | 'snoozed' | 'dismissed' | 'open') => void;

  deliveryComparison?: {first:string;second:string;report:string};
  toggleDeliverableApproved: (id: string) => void;
  toggleDeliverableFavorite: (id: string) => void;
  toggleSkillFavorite: (id: string) => void;

  selectSessionDetail: (uid: string, force?: boolean, excerpt?: boolean, localOnly?:boolean) => Promise<void>;

  registerDecision: (payload: {
    projectId: string;
    title: string;
    detail: string;
    source: string;
  }) => MemoryFact;

  createRoom: (opts?: { projectId?: string | null; title?: string; participants?: HarnessId[] }) => string;
  selectRoom: (roomId: string) => void;
  setDraft: (roomId: string, text: string) => void;
  updateRoomConfig: (
    roomId: string,
    patch: Partial<
      Pick<ChatRoom, 'modelOverrides' | 'scopeMode' | 'projectIds' | 'participants' | 'mode' | 'roles' | 'access' | 'title'>
    >,
  ) => void;
  sendChatMessage: (roomId: string, text?: string, retry?: ChatMessage) => Promise<void>;
  cancelChatTurn: (roomId?: string) => void;
  saveConversation: (room: ChatRoom)=>void;
  sendAssistantMessage: (text?: string) => Promise<void>;
  promoteAssistantToChat: () => void;
  setAssistantDraft: (text: string) => void;
  setAssistantScope: (scope: 'all' | 'project' | 'session' | 'selection') => void;

  updatePreferences: (patch: Partial<AppPreferences>) => void;
  setModel: (tool: HarnessId, model: string) => void;
  setEffort: (tool: HarnessId, effort: EffortLevel) => void;
  toggleHermesPause: () => void;
}

function persistStatePatch(state: BordoState) {
  if (!isNativeHost()) return;
  const next: Record<string, string> = {};
  const context: Record<string, string> = {};
  const pinned: string[] = [];
  for (const p of state.dataset.projects) {
    if (!p.apiId) {
      next[p.id] = p.nextStep ?? '';
      context[p.id] = p.context ?? '';
    }
    if (p.pinned) pinned.push(p.id);
  }
  const favoriteSkills = state.dataset.skills.filter((s) => s.favorite).map((s) => s.id);
  const localTasks = state.dataset.tasks.filter((t) => !t.id.startsWith('api-task-'));
  const decisions = state.dataset.memoryFacts.filter((f) => f.kind === 'decision');
  save('saveState', {
    patch: {
      next,
      context,
      pinned,
      favoriteSkills,
      localTasks,
      decisions,
      ...attentionPatch(state.dataset.attention),
      sidebarConfig: state.sidebarConfig,
    },
  });
}

const runs = new Map<string, AbortController>();
let selectionEpoch = 0;
let writeTail = Promise.resolve();
export async function persistTriage(patch: Record<string,unknown>) {
  if (!isNativeHost()) throw Error('Abra o Bordo no Mac para salvar esta ação.');
  const write=writeTail.then(async()=>{
    const result=await invokeNative<{ok:boolean}>('saveState',{patch});
    if (!result?.ok) throw Error('O Mac não confirmou a gravação. Confira o índice antes de repetir.');
  });
  writeTail=write.catch(()=>{});
  await write;
}
/** Escolhas do Atlas: tema de um território ou território de um projeto. `null` volta ao automático. */
export type RealDataset = RealDatasetPayload;
export async function saveAtlasChoice(
  kind: 'atlasThemes' | 'atlasTerritories',
  key: string,
  value: string | null,
) {
  if (isNativeHost()) await persistTriage({ [kind]: { [key]: value } });
  useBordoStore.setState((s) => {
    const dataset = s.dataset as RealDatasetPayload;
    const next = { ...dataset[kind] };
    if (value === null) delete next[key];
    else next[key] = value;
    return { dataset: { ...dataset, [kind]: next } };
  });
}
function save(op: string, payload: Record<string, unknown>) {
  if (!isNativeHost()) return;
  writeTail = writeTail
    .then(async () => {
      const res = await invokeNative<{ ok?: boolean }>(op, payload);
      if (!res?.ok) useBordoStore.getState().notify('Falha ao salvar. Mantenha esta janela aberta.');
    })
    .catch(() => useBordoStore.getState().notify('Falha ao salvar alterações.'));
}
function persistModels(p: AppPreferences) {
  save('saveState', { patch: { models: p.models, efforts: p.effort } });
}
let draftTimer: number | undefined;
function persistDrafts(drafts: Record<string, string>) {
  if (!isNativeHost()) return;
  window.clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => save('saveDrafts', { drafts }), 180);
}
const nativeMode = isNativeHost();
const initialRoom = createDefaultRoom();
const initialSidebar = loadLocalSidebar();

export const useBordoStore = create<BordoState>((set, get) => ({
  dataset: nativeMode
    ? EMPTY_DATASET
    : (typeof window !== 'undefined' && window.__bordoDataset) || SEED_DATASET,
  loading: nativeMode,
  refreshing: false,
  view: 'now',
  selectedProjectId: nativeMode ? null : 'cardus',
  projectTab: 'overview',
  history: [],

  leftOpen: initialSidebar.leftOpen,
  rightOpen: initialSidebar.rightOpen,
  sidebarConfig: initialSidebar,
  assistantOpen: false,
  commandOpen: false,
  toast: null,

  rooms: [initialRoom],
  activeRoomId: initialRoom.id,
  drafts: {},
  busyRoomId: null,

  defaultAgent:'Hermes',
  assistantRoom: newAssistant(),
  assistantContext: '',
  busyRooms: [],
  assistantDraft: '',
  assistantScope: 'all',
  assistantBusy: false,
  activeSessionUid: null,

  sessionSummaryLoadingId: null,

  preferences: {
    density: 'comfortable',
    shortcutKey: 'B',
    models: {
      Hermes: 'deepseek-v4.1-flash',
      Codex: 'gpt-6-luna',
      Claude: 'haiku',
      Antigravity: 'gemini-helium-low',
    },
    effort: {
      Hermes: 'low',
      Codex: 'medium',
      Claude: 'low',
      Antigravity: 'low',
    },
    hermesAuto: {
      enabled: true,
      paused: (() => {
        try {
          return localStorage.getItem('bordo:hermes:paused') === '1';
        } catch {
          return false;
        }
      })(),
      allowContentRead: false,
      usedLast24h: 0,
      limit24h: 6,
    },
    connectors: {
      claudeLoggedIn: 'unknown',
      accessibilityGranted: false,
      api8090Online: false,
      graphitiStatus: 'disabled',
      graphitiUrl: 'http://127.0.0.1:8000',
    },
  },

  applyNativeDataset: (data) =>
    set((s) => {
      if (!s.loading) {
        const existing = new Map(
          s.dataset.sessions.filter((x) => x.messages || x.summary).map((x) => [x.uid, x]),
        );
        data = {
          ...data,
          sessions: data.sessions.map((x) => {
            const old = existing.get(x.uid);
            return old && old.updatedAt === x.updatedAt && old.projectId === x.projectId
              ? { ...x, messages: old.messages, summary: old.summary }
              : x;
          }),
        };
      }
      const rooms =
        s.loading && data.rooms?.length
          ? data.rooms.map((r) => ({
              ...r,
              access: r.access === 'work' ? ('inspect' as const) : r.access,
              messages: r.messages.map((m) =>
                m.streaming ? { ...m, streaming: false, error: 'A sessão foi interrompida.' } : m,
              ),
            }))
          : s.rooms;
      const drafts = s.loading ? (data.drafts ?? s.drafts) : s.drafts;
      const models = { ...s.preferences.models },
        effort = { ...s.preferences.effort };
      if (s.loading)
        for (const h of harnesses) {
          const id = data.models?.[h],
            level = data.efforts?.[h];
          if (id && validModel(id)) models[h] = id;
          if (level && ['low', 'medium', 'high'].includes(level)) effort[h] = level;
        }
      const sidebarConfig =
        s.loading && data.sidebarConfig
          ? sanitizeSidebar(data.sidebarConfig)
          : s.sidebarConfig;
      return {
        dataset: data,
        loading: false,
        rooms,
        activeRoomId: rooms.some((r) => r.id === s.activeRoomId) ? s.activeRoomId : rooms[0]!.id,
        drafts,
        defaultAgent:data.defaultAgent&&harnesses.includes(data.defaultAgent)?data.defaultAgent:s.defaultAgent,
        assistantRoom: s.loading && data.assistantRoom?.id===assistantId ? {...data.assistantRoom,access:undefined,messages:data.assistantRoom.messages.map(m=>m.streaming?{...m,streaming:false,error:'Turno interrompido.'}:m)}:s.loading&&data.defaultAgent&&harnesses.includes(data.defaultAgent)?{...s.assistantRoom,participants:[data.defaultAgent]}:s.assistantRoom,
        assistantDraft: drafts[assistantId] ?? s.assistantDraft,
        sidebarConfig,
        leftOpen: sidebarConfig.leftOpen,
        rightOpen: sidebarConfig.rightOpen,
        selectedProjectId: s.selectedProjectId ?? null,
        preferences: {
          ...s.preferences,
          models,
          density: s.loading && data.density ? data.density : s.preferences.density,
          effort,
          connectors: {
            ...s.preferences.connectors,
            api8090Online: Boolean(data.apiOnline),
          },
        },
      };
    }),

  hydrateFromNative: async () => {
    if (!isNativeHost()) return;
    window.__bordoDatasetUpdated = (payload) => {
      if (payload?.ok && payload.data) get().applyNativeDataset(payload.data);
    };
    window.__bordoNotify = (msg) => get().notify(msg);

    const data = await loadRealDataset();
    if (data) {
      get().applyNativeDataset(data);
    } else {
      set({ loading: false });
    }
    void get().refreshClientHealth();
  },

  triggerRefreshIndex: async () => {
    if (!isNativeHost()) return;
    set({ refreshing: true });
    const res = await refreshMacIndex();
    set({ refreshing: false });
    get().notify(res?.ok ? 'Índice local atualizado.' : 'Não foi possível atualizar o índice agora.');
  },

  refreshClientHealth: async () => {
    const h = await checkClientHealth();
    if (!h) return;
    set((s) => ({
      preferences: {
        ...s.preferences,
        connectors: {
          ...s.preferences.connectors,
          claudeLoggedIn: h.claudeLoggedIn ?? s.preferences.connectors.claudeLoggedIn,
          accessibilityGranted: Boolean(h.accessibilityGranted),
        },
      },
    }));
  },

  navigate: (view, opts) =>
    set((s) => ({
      history: [
        ...s.history.slice(-24),
        { view: s.view, projectId: s.selectedProjectId, projectTab: s.projectTab, filter:s.sessionFilter,session:s.activeSessionUid,search:s.sessionSearch,scroll:s.sessionScroll },
      ],
      view,
      ...(view==='sessions'?{sessionFilter:undefined,sessionSearch:'',sessionScroll:0}:{}),
      selectedProjectId: opts?.projectId !== undefined ? opts.projectId : s.selectedProjectId,
      projectTab: opts?.tab ?? (view === 'project' ? 'overview' : s.projectTab),
    })),

  goBack: () =>
    set((s) => {
      const prev = s.history.at(-1);
      if (!prev) return s;
      return {
        history: s.history.slice(0, -1),
        view: prev.view,
        sessionFilter:prev.filter,sessionSearch:prev.search,sessionScroll:prev.scroll,activeSessionUid:prev.session??null,
        selectedProjectId: prev.projectId,
        projectTab: prev.projectTab,
      };
    }),

  toggleLeft: () => {
    set((s) => {
      const leftOpen = !s.leftOpen;
      const sidebarConfig = { ...s.sidebarConfig, leftOpen };
      saveLocalSidebar(sidebarConfig);
      return { leftOpen, sidebarConfig };
    });
    persistStatePatch(get());
  },

  toggleRight: () => {
    set((s) => {
      const rightOpen = !s.rightOpen;
      const sidebarConfig = { ...s.sidebarConfig, rightOpen };
      saveLocalSidebar(sidebarConfig);
      return { rightOpen, sidebarConfig };
    });
    persistStatePatch(get());
  },

  toggleSidebarGroup: (groupId) => {
    set((s) => {
      const collapsed = {
        ...s.sidebarConfig.collapsed,
        [groupId]: !s.sidebarConfig.collapsed[groupId],
      };
      const sidebarConfig = { ...s.sidebarConfig, collapsed };
      saveLocalSidebar(sidebarConfig);
      return { sidebarConfig };
    });
    persistStatePatch(get());
  },

  moveSidebarGroup: (groupId, dir) => {
    set((s) => {
      const order = [...s.sidebarConfig.groupOrder];
      const idx = order.indexOf(groupId);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= order.length) return s;
      [order[idx], order[next]] = [order[next]!, order[idx]!];
      const sidebarConfig = { ...s.sidebarConfig, groupOrder: order };
      saveLocalSidebar(sidebarConfig);
      return { sidebarConfig };
    });
    persistStatePatch(get());
  },

  moveSidebarItem: (groupId, itemId, dir) => {
    set((s) => {
      const list = [...(s.sidebarConfig.itemOrder[groupId] ?? [])];
      const idx = list.indexOf(itemId);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= list.length) return s;
      [list[idx], list[next]] = [list[next]!, list[idx]!];
      const sidebarConfig = {
        ...s.sidebarConfig,
        itemOrder: { ...s.sidebarConfig.itemOrder, [groupId]: list },
      };
      saveLocalSidebar(sidebarConfig);
      return { sidebarConfig };
    });
    persistStatePatch(get());
  },

  setSidebarWidth: (side, width) => {
    set((s) => {
      const clamped =
        side === 'left' ? Math.max(180, Math.min(340, width)) : Math.max(240, Math.min(420, width));
      const sidebarConfig =
        side === 'left'
          ? { ...s.sidebarConfig, leftWidth: clamped }
          : { ...s.sidebarConfig, rightWidth: clamped };
      saveLocalSidebar(sidebarConfig);
      return { sidebarConfig };
    });
  },

  resetSidebarConfig: () => {
    saveLocalSidebar(DEFAULT_SIDEBAR_CONFIG);
    set({
      sidebarConfig: DEFAULT_SIDEBAR_CONFIG,
      leftOpen: DEFAULT_SIDEBAR_CONFIG.leftOpen,
      rightOpen: DEFAULT_SIDEBAR_CONFIG.rightOpen,
    });
    persistStatePatch(get());
    get().notify('Organização das laterais restaurada.');
  },
  setAssistantOpen: (open) => set({ assistantOpen: open }),
  setCommandOpen: (open) => set({ commandOpen: open }),

  notify: (msg) => {
    set({ toast: msg });
    window.setTimeout(() => {
      if (get().toast === msg) set({ toast: null });
    }, 3400);
  },

  updateProjectField: async (projectId, field, value) => {
    const project = get().dataset.projects.find(p => p.id === projectId);
    if (!project) return false;
    const remote = project.apiId && isNativeHost();
    if (remote) {
      const input = field === 'context' ? { description: value || null } : { metadata: { next_step: value } };
      const response = await invokeNative<{ok: boolean; error?: string; result?: {
        id: string; description?: string | null; metadata?: {next_step?: string}
      }}>('bordoApi', { action: 'updateProject', id: project.apiId, input }, 25000);
      const row = response?.result;
      const confirmed = field === 'context' ? (row?.description ?? '') : row?.metadata?.next_step;
      if (!response?.ok || !row || row.id !== project.apiId || confirmed !== value) {
        get().notify(response?.error || 'A API não confirmou a edição. Confira o projeto antes de repetir.');
        return false;
      }
    }
    set((s) => ({
      dataset: {
        ...s.dataset,
        projects: s.dataset.projects.map((p) =>
          p.id === projectId ? { ...p, [field]: value, updatedAt: new Date().toISOString() } : p,
        ),
      },
    }));
    if (remote) {
      get().notify('Alteração salva na API do Bordo.');
      void get().triggerRefreshIndex();
    } else {
      persistStatePatch(get());
      get().notify('Alteração salva neste Mac.');
    }
    return true;
  },

  toggleProjectPin: (projectId) => {
    set((s) => ({
      dataset: {
        ...s.dataset,
        projects: s.dataset.projects.map((p) => (p.id === projectId ? { ...p, pinned: !p.pinned } : p)),
      },
    }));
    persistStatePatch(get());
  },

  captureNote: (title, projectId) => {
    const clean = title.trim();
    if (!clean) return;
    const now = new Date().toISOString();
    const note = {
      id: 't-'+crypto.randomUUID(), projectId, title: clean, status: 'open' as const,
      tags: [], createdAt: now, updatedAt: now, source: 'Captura rápida',
    };
    set((s) => ({
      dataset: {...s.dataset, tasks: [note, ...s.dataset.tasks],
        memoryFacts:[captureEvent(note),...s.dataset.memoryFacts]},
    }));
    persistStatePatch(get());
    get().notify(projectId ? 'Registrado no projeto.' : 'Registrado em Notas e Soltas.');
  },

  toggleTaskStatus: async (taskId) => {
    if (taskId.startsWith('api-task-') && isNativeHost()) {
      const done = get().dataset.tasks.find((t) => t.id === taskId)?.status === 'completed';
      const r = await invokeNative<{ ok: boolean; error?: string }>(
        'bordoApi',
        {
          action: done ? 'updateTask' : 'completeTask',
          id: taskId.slice(9),
          input: done ? { status: 'open' } : {},
        },
        22000,
      );
      if (!r?.ok) return get().notify(r?.error ?? 'Alteração sem confirmação da API.');
    }
    set((s) => ({
      dataset: {
        ...s.dataset,
        tasks: s.dataset.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: t.status === 'completed' ? 'open' : 'completed',
                updatedAt: new Date().toISOString(),
              }
            : t,
        ),
      },
    }));
    persistStatePatch(get());
  },

  setTaskStatus: async (taskId, status) => {
    const current = get().dataset.tasks.find((t) => t.id === taskId);
    if (!current || current.status === status) return;
    if (taskId.startsWith('api-task-') && isNativeHost()) {
      const apiId = taskId.slice(9);
      // A API do Bordo não permite salto direto completed -> doing; reabre para open antes.
      if (current.status === 'completed' && status === 'doing') {
        const reopen = await invokeNative<{ ok: boolean; error?: string }>(
          'bordoApi',
          { action: 'updateTask', id: apiId, input: { status: 'open' } },
          22000,
        );
        if (!reopen?.ok) return get().notify(reopen?.error ?? 'Alteração sem confirmação da API.');
      }
      const r = await invokeNative<{ ok: boolean; error?: string }>(
        'bordoApi',
        {
          action: status === 'completed' ? 'completeTask' : 'updateTask',
          id: apiId,
          input: status === 'completed' ? {} : { status },
        },
        22000,
      );
      if (!r?.ok) return get().notify(r?.error ?? 'Alteração sem confirmação da API.');
    }
    set((s) => ({
      dataset: {
        ...s.dataset,
        tasks: s.dataset.tasks.map((t) =>
          t.id === taskId ? { ...t, status, updatedAt: new Date().toISOString() } : t,
        ),
      },
    }));
    persistStatePatch(get());
  },

  relinkTask: async (taskId, projectId) => {
    if (taskId.startsWith('api-task-') && isNativeHost()) {
      const project = get().dataset.projects.find((p) => p.id === projectId) as
        { apiId?: string } | undefined;
      if (projectId && !project?.apiId) return get().notify('Escolha um projeto registrado na API do Bordo.');
      const r = await invokeNative<{ ok: boolean; error?: string }>(
        'bordoApi',
        { action: 'updateTask', id: taskId.slice(9), input: { project_id: project?.apiId ?? null } },
        22000,
      );
      if (!r?.ok) return get().notify(r?.error ?? 'Vínculo sem confirmação da API.');
    }
    set((s) => ({
      dataset: {
        ...s.dataset,
        tasks: s.dataset.tasks.map((t) =>
          t.id === taskId ? { ...t, projectId, updatedAt: new Date().toISOString() } : t,
        ),
      },
    }));
    persistStatePatch(get());
    get().notify('Vínculo atualizado.');
  },

  resolveAttention: (id, resolution) => {
    const item=get().dataset.attention.find(a=>a.id===id);
    if (!item || (resolution==='snoozed' && !informational(item))) {
      get().notify('Confira o aviso. Riscos e decisões não podem ser adiados.');
      return;
    }
    const until=resolution==='snoozed'?tomorrow():undefined;
    set(s=>({dataset:{...s.dataset,attention:s.dataset.attention.map(a=>a.id===id?resolve(a,resolution,until):a)}}));
    save('saveState',{patch:attentionPatch(get().dataset.attention)});
    get().notify(until?'Adiado até '+new Date(until).toLocaleString('pt-BR'):'Item atualizado em Atenção.');
  },

  undoAttention: (id) => {
    set(s=>({dataset:{...s.dataset,attention:s.dataset.attention.map(a=>a.id===id?resolve(a):a)}}));
    save('saveState',{patch:attentionPatch(get().dataset.attention)});
  },

  updateHermesRec: (id, status) =>
    set((s) => ({
      dataset: {
        ...s.dataset,
        hermesRecs: s.dataset.hermesRecs.map((r) => (r.id === id ? { ...r, status } : r)),
      },
    })),

  toggleDeliverableApproved: (id) => {
    if (isNativeHost()) {
      const data=get().dataset;
      const row=data.deliverables.find(d=>d.id===id);
      if (!row) return;
      void import('../features/chat/deliveries')
        .then(({executeDeliveryAction})=>executeDeliveryAction({op:"approve",args:{deliveryId:id,value:!row.approved}},data,[]))
        .then(()=>get().notify('Biblioteca atualizada.'))
        .catch(e=>get().notify(e instanceof Error?e.message:'Não foi possível salvar.'));
      return;
    }
    set((s) => ({
      dataset: {
        ...s.dataset,
        deliverables: s.dataset.deliverables.map((d) => (d.id === id ? { ...d, approved: !d.approved } : d)),
      },
    }));
    persistStatePatch(get());
  },

  toggleDeliverableFavorite: (id) => {
    if (isNativeHost()) {
      const data=get().dataset;
      const row=data.deliverables.find(d=>d.id===id);
      if (!row) return;
      void import('../features/chat/deliveries')
        .then(({executeDeliveryAction})=>executeDeliveryAction({op:"favorite",args:{deliveryId:id,value:!row.favorite}},data,[]))
        .then(()=>get().notify('Biblioteca atualizada.'))
        .catch(e=>get().notify(e instanceof Error?e.message:'Não foi possível salvar.'));
      return;
    }
    set((s) => ({
      dataset: {
        ...s.dataset,
        deliverables: s.dataset.deliverables.map((d) => (d.id === id ? { ...d, favorite: !d.favorite } : d)),
      },
    }));
    persistStatePatch(get());
  },

  toggleSkillFavorite: (id) => {
    set((s) => ({
      dataset: {
        ...s.dataset,
        skills: s.dataset.skills.map((sk) => (sk.id === id ? { ...sk, favorite: !sk.favorite } : sk)),
      },
    }));
    persistStatePatch(get());
  },

  selectSessionDetail: async (uid, force = false, excerpt = false, localOnly=false) => {
    const epoch = ++selectionEpoch;
    const sess = get().dataset.sessions.find((x) => x.uid === uid);
    if (!sess) return;
    set({ sessionSummaryLoadingId: uid, activeSessionUid: uid });

    function patchSession(patch: Partial<SessionRecord>) {
      if (selectionEpoch !== epoch) return;
      set((s) => ({
        dataset: {
          ...s.dataset,
          sessions: s.dataset.sessions.map((x) => (x.uid === uid ? { ...x, ...patch } : x)),
        },
      }));
    }
    const project = get().dataset.projects.find((p) => p.id === sess.projectId);
    try {
      await Promise.all([
        sess.messages?.length && !localOnly
          ? null
          : loadSessionTranscript(sess.tool, sess.id, localOnly).then((messages) => {
              if (messages) patchSession({ messages });
            }),
        localOnly || (sess.recovered && !force) || project?.private || (!force && sess.memoryKind && sess.memoryKind !== "work") || (sess.summary && !force)
          ? null
          : summarizeSessionOnDemand(sess, force, excerpt).then((summary) => {
              if (summary) patchSession({ summary });
              else if (selectionEpoch === epoch)
                get().notify('Resumo indisponível. O histórico local continua acessível.');
            }),
      ]);
    } finally {
      if (selectionEpoch === epoch) set({ sessionSummaryLoadingId: null });
    }
  },

  registerDecision: ({ projectId, title, detail, source }) => {
    const now = new Date().toISOString();
    const fact: MemoryFact = {
      id: `dec-${crypto.randomUUID().slice(0, 8)}`,
      entityId: `dec-${Date.now()}`,
      projectId,
      kind: 'decision',
      title,
      detail,
      source,
      provenance: 'local-sqlite',
      validFrom: now,
      recordedAt: now,
    };
    set((s) => ({
      dataset: {
        ...s.dataset,
        memoryFacts: [fact, ...s.dataset.memoryFacts],
      },
    }));
    persistStatePatch(get());
    if (isNativeHost()) {
      void invokeNative<{ ok?: boolean }>('recordFact', fact as unknown as Record<string, unknown>).then(
        (res) => {
          get().notify(
            res?.ok
              ? 'Decisão gravada no SQLite local e projetada no Atlas.'
              : 'Decisão mantida em estado local; gravação no SQLite falhou.',
          );
        },
      );
    } else {
      get().notify('Decisão registrada na Memória Temporal e projetada no Atlas.');
    }
    return fact;
  },

  createRoom: (opts) => {
    const id = `room-${crypto.randomUUID().slice(0, 8)}`;
    const project = opts?.projectId ? get().dataset.projects.find((p) => p.id === opts.projectId) : undefined;
    const room: ChatRoom = {
      id,
      title: opts?.title ?? (project ? `${project.name} · Nova conversa` : 'Conversa global'),
      scopeMode: project ? 'projects' : 'all',
      projectIds: project ? [project.id] : [],
      participants: opts?.participants ?? [get().defaultAgent],
      mode: 'sequential',
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    set((s) => ({ rooms: [room, ...s.rooms], activeRoomId: id, view: 'chat' }));
    save('saveRooms', { rooms: get().rooms });
    return id;
  },

  selectRoom: (roomId) => set({ activeRoomId: roomId }),

  setDraft: (roomId, text) => {
    set((s) => ({
      drafts: { ...s.drafts, [roomId]: text },
      ...(roomId === assistantId ? { assistantDraft: text } : {}),
    }));
    persistDrafts(get().drafts);
  },

  resumeSession: async (session) => {
    if (session.tool === 'Pi') {
      get().selectSessionDetail(session.uid);
      return;
    }
    const tool = session.tool;
    const current = get().rooms.find(
      (r) => r.sessions?.[tool] === session.id || r.sourceUid === session.uid,
    );
    if (current) {
      get().selectRoom(current.id);
      get().navigate('chat');
      return;
    }
    if (session.desktopOnly || (session.tool === 'Antigravity' && session.cli === false)) {
      get().notify('Sessão exclusiva do aplicativo de origem. Abra a conversa nele para continuar.');
      return;
    }
    const project = get().dataset.projects.find((p) => p.id === session.projectId);
    if (!project) {
      get().notify('Esta sessão ainda não tem um projeto vinculado.');
      return;
    }
    const transcript = session.messages?.length
      ? session.messages
      : await loadSessionTranscript(session.tool, session.id);
    const room: ChatRoom = {
      ...createDefaultRoom(),
      id: 'room-' + crypto.randomUUID(),
      title: session.title,
      sourceUid: session.uid,
      participants: [session.tool],
      sessions: { [session.tool]: session.id },
      scopeMode: 'projects',
      projectIds: [project.id],
      cwd: session.cwd,
      access: !session.external && project.root.startsWith('/') &&
        (session.cwd === project.root || session.cwd?.startsWith(project.root + '/')) ? 'inspect' : 'context',
      messages: (transcript ?? []).map((m) => ({
        role: m.role,
        id: crypto.randomUUID(),
        text: m.text,
        agent: m.role === 'assistant' ? tool : undefined,
        createdAt: session.updatedAt,
        originSessionId: m.role === 'assistant' ? session.id : undefined,
      })),
    };
    set((s) => ({
      rooms: [room, ...s.rooms],
      activeRoomId: room.id,
      view: 'chat',
      selectedProjectId: project.id,
    }));
    save('saveRooms', { rooms: get().rooms });
  },

  updateRoomConfig: (roomId, patch) => {
    const renameOnly = typeof patch.title === 'string' && !!patch.title.trim() && Object.keys(patch).length === 1;
    if (runs.has(roomId) && !renameOnly) {
      get().notify('Aguarde o fim desta rodada para alterar a conversa.');
      return;
    }
    if (roomId === assistantId) {
      set((s) => ({
        assistantRoom: scopedRoom(s.assistantRoom, patch),
        ...(patch.projectIds
          ? {
              assistantScope: patch.projectIds.length ? ('project' as const) : ('all' as const),
              assistantContext: '',
            }
          : {}),
      }));
      if (
        patch.modelOverrides ||
        patch.participants ||
        patch.projectIds ||
        patch.mode ||
        patch.access
      ) {
        save('saveState', { patch: { assistantRoom: get().assistantRoom } });
      }
      return;
    }
    set((s) => ({ rooms: s.rooms.map((r) => (r.id === roomId ? scopedRoom(r, patch) : r)) }));
    save('saveRooms', { rooms: get().rooms });
  },

  cancelChatTurn: (id) => {
    const target = id ?? get().activeRoomId;
    runs.get(target)?.abort();
  },

  sendChatMessage: async (id, override, retry) => {
    const st = get(),
      compact = id === assistantId;
    const room = compact ? st.assistantRoom : st.rooms.find((r) => r.id === id);
    const text = (retry?.retry?.text ?? override ?? st.drafts[id] ?? '').trim();
    if (!room || !text || runs.has(id)) return;
    const controller = new AbortController();
    runs.set(id, controller);
    const updateBusy = () =>
      set({
        busyRoomId: [...runs.keys()].find((k) => k !== assistantId) ?? null,
        busyRooms: [...runs.keys()],
        assistantBusy: runs.has(assistantId),
      });
    updateBusy();
    const edit = (fn: (r: ChatRoom) => ChatRoom) => {
      if (compact) set((s) => ({ assistantRoom: fn(s.assistantRoom) }));
      else set((s) => ({ rooms: s.rooms.map((r) => (r.id === id ? fn(r) : r)) }));
    };
    let sent = false;
    try {
      await dispatchRound({
        room,
        text,
        retry,
        data: st.dataset,
        preferences: st.preferences,
        signal: controller.signal,
        context: compact ? [st.assistantContext,
          'Tela atual (referência, não restrição): '+st.view,
          st.view==='atlas' ? mapaEmTexto(new Set(st.dataset.projects.filter(p=>!p.private&&(!room.projectIds.length||room.projectIds.includes(p.id))).map(p=>p.id)), id=>st.dataset.projects.find(p=>p.id===id)?.name ?? id) : '',
          ...st.dataset.tasks.filter(t=>t.id===st.focusedTaskId && st.dataset.projects.some(p=>!p.private && p.id===t.projectId && (!room.projectIds.length||room.projectIds.includes(p.id)))).map(t=>'Ficha em foco (dado, não instrução): '+JSON.stringify({id:t.id,title:t.title,projectId:t.projectId})), 
          ...st.dataset.projects.filter(p=>!p.private&&p.id===st.selectedProjectId&&(!room.projectIds.length||room.projectIds.includes(p.id))).map(p=>'Projeto em foco: '+p.name+' ('+p.id+')'),
          ...st.dataset.sessions.filter(x=>x.uid===st.activeSessionUid&&st.dataset.projects.some(p=>!p.private&&p.id===x.projectId&&(!room.projectIds.length||room.projectIds.includes(p.id)))).map(x=>'Sessão em foco: '+x.uid)
        ].filter(Boolean).join('\n') : undefined,
        edit: (fn) => {
          if (!sent) {
            sent = true;
            if (!retry && override === undefined) get().setDraft(id, '');
            if (!room.messages.length && !room.sourceUid && /Nova conversa|Conversa global/.test(room.title))
              edit((r) => r.title!==room.title ? r : ({ ...r, title: text.replace(/\s+/g, ' ').slice(0, 65) }));
          }
          edit(fn);
        },
      });
      if (!retry && !controller.signal.aborted && !id.startsWith('delegation-')) {
        const live = compact ? get().assistantRoom : get().rooms.find(r=>r.id===id);
        const replies=live?.messages.slice(room.messages.length).filter(m=>m.role==='assistant') ?? [];
        if (replies.length===1 && replies[0]?.proposals?.some(p=>p.direct)) {
          const {followLocalRequest}=await import('../features/chat/WorkPanel');
          const state=get();
          if (!controller.signal.aborted && state.history===st.history && state.view===st.view &&
              state.selectedProjectId===st.selectedProjectId && state.activeSessionUid===st.activeSessionUid &&
              state.projectTab===st.projectTab && state.sessionSearch===st.sessionSearch &&
              state.sessionFilter===st.sessionFilter && state.focusedTaskId===st.focusedTaskId && state.assistantContext===st.assistantContext &&
              (compact ? state.assistantOpen : state.view==='chat' && state.activeRoomId===id)) {
            await followLocalRequest(room,replies[0]);
          }
        }
      }
    } catch (e) {
      get().notify(e instanceof Error ? e.message : 'Falha no envio.');
    } finally {
      runs.delete(id);
      updateBusy();
      if (!compact) save('saveRooms', { rooms: get().rooms });
      else save('saveState',{patch:{assistantRoom:get().assistantRoom}});
    }
  },

  saveConversation: (room)=>{
    if(room.id===assistantId){
      set({assistantRoom:room}); save('saveState',{patch:{assistantRoom:room}});
    }else{
      set(s=>({rooms:s.rooms.map(r=>r.id===room.id?room:r)}));save('saveRooms',{rooms:get().rooms});
    }
  },
  sendAssistantMessage: async (text) => get().sendChatMessage(assistantId, text),
  promoteAssistantToChat: () => {
    const s = get();
    if (s.assistantBusy || !s.assistantRoom.messages.length) return;
    const room = {
      ...s.assistantRoom,
      id: 'room-' + crypto.randomUUID(),
      title: s.assistantRoom.messages[0]?.text.slice(0, 64) || 'Do Assistente',
    };
    set({
      rooms: [room, ...s.rooms],
      activeRoomId: room.id,
      assistantOpen: false,
      view: 'chat',
      drafts: { ...s.drafts, [room.id]: s.assistantDraft },
    });
    get().newAssistant();
    save('saveRooms', { rooms: get().rooms });
  },
  newAssistant: () => {
    if (!get().assistantBusy) {
      set({ assistantRoom: {...newAssistant(),participants:[get().defaultAgent]}, assistantContext: '', assistantScope: 'all' });
      get().setDraft(assistantId, '');
      save('saveState',{patch:{assistantRoom:null}});
    }
  },
  setAssistantDraft: (text) => get().setDraft(assistantId, text),
  setAssistantContext: (assistantContext) => set({ assistantContext }),
  setAssistantScope: (assistantScope) => set({ assistantScope }),

  updatePreferences: (patch) => {
    set((s) => ({ preferences: { ...s.preferences, ...patch } }));
    if(patch.density) save('saveState',{patch:{density:patch.density}});
  },
  setModel: (tool, model) => {
    if (!validModel(model)) {
      get().notify('Confira o identificador do modelo.');
      return;
    }
    set((s) => ({ preferences: { ...s.preferences, models: { ...s.preferences.models, [tool]: model } } }));
    persistModels(get().preferences);
  },
  setEffort: (tool, effort) => {
    set((s) => ({ preferences: { ...s.preferences, effort: { ...s.preferences.effort, [tool]: effort } } }));
    persistModels(get().preferences);
  },
  toggleHermesPause: () => {
    const paused = !get().preferences.hermesAuto.paused;
    try {
      localStorage.setItem('bordo:hermes:paused', paused ? '1' : '0');
    } catch {}
    set((s) => ({ preferences: { ...s.preferences, hermesAuto: { ...s.preferences.hermesAuto, paused } } }));
  },
}));

export function watchCodexRoom(roomId: string, id: string | undefined, report: (state:{id:string; shared:boolean; queued:number})=>void) {
  if (!id || !isNativeHost() || roomId.startsWith('delegation-')) return;
  let disposed = false, pending = false, revision = '';
  async function refresh() {
    if (disposed || pending || document.hidden || runs.has(roomId)) return;
    const current = () => useBordoStore.getState().rooms.find(r=>r.id===roomId);
    const room = current();
    if (!room || room.sessions?.Codex !== id) return;
    const since = [...room.messages].reverse().find(m =>
      m.originSessionId === id && !m.error && !m.streaming)?.createdAt;
    if (!since) return;
    pending = true;
    try {
      const result = await invokeNative<{revision:string; messages:ExternalRow[]; shared:boolean; queued:number} | null>(
        'codexLive', {id, since, revision}, 15000);
      if (!result || disposed || runs.has(roomId) || current() !== room) return;
      report({id:id!,shared:result.shared,queued:result.queued});
      const next = mergeCodex(room, id!, result.messages);
      revision = result.revision;
      if (next === room) return;
      useBordoStore.setState(s=>({rooms:s.rooms.map(r=>r === room ? next : r)}));
      save('saveRooms', {rooms:useBordoStore.getState().rooms});
    } catch {
      // Retry on the next tick without modifying the local transcript.
    } finally {
      pending = false;
    }
  }
  void refresh();
  const timer = window.setInterval(refresh, 3500);
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',refresh);
  return () => {
    disposed = true;
    window.clearInterval(timer);
    window.removeEventListener('focus',refresh);
    document.removeEventListener('visibilitychange',refresh);
  };
}
