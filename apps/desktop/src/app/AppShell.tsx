import { captureEvent } from '../features/core/triageModel';
import {TaskDetail} from '../features/vertical/TaskDetail';
import { HermesScheduler } from '../features/system/HermesPanel';
import {
  invokeNative,
  isNativeHost,
  loadSessionTranscript,
  type RealDatasetPayload,
} from '../bridge/client';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  BookOpen,
  Brain,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  FolderKanban,
  Inbox,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Moon,
  PanelLeft,
  PanelRight,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Sun,
  Terminal,
} from 'lucide-react';
import type { ViewId } from '@bordo/domain';
import { AtlasWorkspace } from '@bordo/atlas';
import { villageInside } from '../features/vertical/VillageInside';
import { Badge, Button, cx } from '@bordo/ui';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { Toaster } from '@/components/ui/sonner';
import { Kbd } from '@/components/ui/kbd';
import { ContextMenu } from '@/components/ui/context-menu';
import { saveAtlasChoice, useBordoStore } from '../store/useBordoStore';
import { AttentionView, NotesView, NowView, ResumeView } from '../features/core/NowAttentionResumeNotes';
import {
  DeliverablesView,
  DiaryView,
  ProjectsView,
  SessionsView,
} from '../features/core/ProjectsSessionsDeliverablesDiary';
import { ProjectDetailView } from '../features/vertical/ProjectDetailView';
import { AssistantDrawer, ChatView } from '../features/chat/ChatView';
import {
  DesignSystemCatalogView,
  EnvironmentView,
  MemoryView,
  SettingsView,
  SkillsView,
} from '../features/system/MemoryEnvironmentSkillsSettingsCatalog';

const GROUP_LABELS: Record<string, string> = {
  pinned: 'Fixados',
  work: 'Trabalho',
  agents: 'Agentes',
  archive: 'Acervo',
  system: 'Sistema',
};

const NAV_ITEMS: Record<
  string,
  { id: ViewId; label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  now: { id: 'now', label: 'Painel', icon: LayoutDashboard },
  projects: { id: 'projects', label: 'Projetos', icon: FolderKanban },
  atlas: { id: 'atlas', label: 'Atlas', icon: Compass },
  attention: { id: 'attention', label: 'Atenção', icon: Bell },
  chat: { id: 'chat', label: 'Chat', icon: MessageSquare },
  sessions: { id: 'sessions', label: 'Sessões', icon: Inbox },
  resume: { id: 'resume', label: 'Retomar', icon: RotateCcw },
  skills: { id: 'skills', label: 'Skills', icon: Terminal },
  deliverables: { id: 'deliverables', label: 'Entregas', icon: Layers },
  diary: { id: 'diary', label: 'Diário', icon: BookOpen },
  memory: { id: 'memory', label: 'Memória', icon: Brain },
  notes: { id: 'notes', label: 'Notas e Soltas', icon: StickyNote },
  environment: { id: 'environment', label: 'Ambiente', icon: Activity },
  settings: { id: 'settings', label: 'Preferências', icon: Settings },
};

async function atlasRequest(action:string,input:Record<string,unknown>={},id?:string) {
  const res = await invokeNative<{ok:boolean;result?:unknown;error?:string}>('bordoApi',{action,input,id},25000)
  if(!res?.ok) throw new Error(res?.error || 'Conexão com a API local indisponível.')
  if (/^(create|update|delete|set)/.test(action)) void useBordoStore.getState().triggerRefreshIndex()
  return res.result
}

export function AppShell() {
  const {
    dataset,
    loading,
    refreshing,
    view,
    selectedProjectId,
    leftOpen,
    rightOpen,
    sidebarConfig,
    assistantOpen,
    commandOpen,
    toast,
    preferences,
    hydrateFromNative,
    triggerRefreshIndex,
    navigate,
    history,
    goBack,
    toggleLeft,
    toggleRight,
    toggleSidebarGroup,
    moveSidebarGroup,
    moveSidebarItem,
    setSidebarWidth,
    resetSidebarConfig,
    setAssistantOpen,
    setCommandOpen,
    createRoom,
  } = useBordoStore();

  const archive = dataset as typeof dataset &
    Pick<React.ComponentProps<typeof AtlasWorkspace>, 'positions' | 'constellations'> &
    Pick<RealDatasetPayload, 'atlasThemes' | 'atlasTerritories'>;
  const atlasProject = useBordoStore((s) =>
    s.history.at(-1)?.view === 'project' ? s.selectedProjectId : null,
  );
  const [taskId, setTaskId] = useState<string | null>(null);
  useEffect(() => {
    const openTask = (e: Event) => setTaskId((e as CustomEvent<string>).detail);
    window.addEventListener('bordo:task',openTask);
    return () => window.removeEventListener('bordo:task',openTask);
  },[]);
  useEffect(()=>setTaskId(null),[view,selectedProjectId]);
  useEffect(()=>{
    useBordoStore.setState({focusedTaskId:taskId?.replace(/^(?!api-task-)(?=[a-f0-9-]{36}$)/i,'api-task-')});
    return ()=>useBordoStore.setState({focusedTaskId:undefined});
  },[taskId]);
  const [cmdQuery, setCmdQuery] = useState('');
  const [organizing, setOrganizing] = useState(false);
  const [darkTheme, setDarkTheme] = useState(() => {
    try {
      return localStorage.getItem('bordo:theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkTheme ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', darkTheme);
    try {
      localStorage.setItem('bordo:theme', darkTheme ? 'dark' : 'light');
    } catch {}
  }, [darkTheme]);

  useEffect(() => {
    void hydrateFromNative();
  }, [hydrateFromNative]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === '[') {
        e.preventDefault();
        if(taskId) setTaskId(null); else goBack();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!commandOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandOpen, setCommandOpen, taskId, goBack]);

  useEffect(() => {
    const bridge = window as Window & { bordoCapture?: (text: string) => Promise<boolean> };
    bridge.bordoCapture = async (text) => {
      const state = useBordoStore.getState();
      if (state.loading || !text.trim()) return false;
      const ts = new Date().toISOString();
      const note = {
        id: 't-' + crypto.randomUUID(),
        title: text.trim(),
        status: 'open' as const,
        projectId: null,
        tags: [],
        source: 'Barra do Mac',
        createdAt: ts,
        updatedAt: ts,
      };
      const localTasks = [note, ...state.dataset.tasks.filter((t) => !t.id.startsWith('api-task-'))];
      const res = await invokeNative<{ ok: boolean }>('saveState', { patch: { localTasks } });
      if (!res?.ok) return false;
      useBordoStore.setState((s) => ({
        dataset: {
          ...s.dataset,
          tasks: [note, ...s.dataset.tasks.filter((t) => t.id !== note.id)],
          memoryFacts: [captureEvent(note), ...s.dataset.memoryFacts.filter((event) => event.id !== 'capture-' + note.id)],
        },
      }));
      return true;
    };
    const open = (event: Event) => {
      const { view, projectId, sessionUid } = (event as CustomEvent).detail;
      if (sessionUid) useBordoStore.setState({ activeSessionUid: sessionUid });
      if (view === 'assistant') setAssistantOpen(true);
      else if (view) navigate(view, { projectId });
    };
    window.addEventListener('bordo:navigate', open);
    return () => {
      delete bridge.bordoCapture;
      window.removeEventListener('bordo:navigate', open);
    };
  }, [navigate, setAssistantOpen]);
  function commitSidebar(cfg: typeof sidebarConfig) {
    useBordoStore.setState({ sidebarConfig: cfg });
    localStorage.setItem('bordo:sidebar:v1', JSON.stringify(cfg));
    if (isNativeHost()) void invokeNative('saveState', { patch: { sidebarConfig: cfg } });
  }
  function dragProps(group: string, id: string) {
    const movable = group !== 'groups' && group !== 'pinned';
    const type = 'application/x-bordo-' + (movable ? 'items' : group);
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(type, id);
      },
      onDragOver: (e: React.DragEvent) => {
        if (e.dataTransfer.types.includes(type)) {
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.setAttribute('data-drop', 'yes');
        }
      },
      onDragLeave: (e: React.DragEvent) => e.currentTarget.removeAttribute('data-drop'),
      onDrop: (e: React.DragEvent) => {
        e.currentTarget.removeAttribute('data-drop');
        const from = e.dataTransfer.getData(type);
        if (!from) return;
        e.preventDefault();
        e.stopPropagation();
        const list =
          group === 'groups'
            ? sidebarConfig.groupOrder
            : group === 'pinned'
              ? pinned.map((p) => p.id)
              : (sidebarConfig.itemOrder[group] ?? []);
        if (movable && !list.includes(from)) {
          const source = Object.keys(sidebarConfig.itemOrder).find((k) =>
            sidebarConfig.itemOrder[k]?.includes(from),
          );
          if (!source || !NAV_ITEMS[from]) return;
          const order = [...list];
          order.splice(Math.max(0, list.indexOf(id)), 0, from);
          commitSidebar({
            ...sidebarConfig,
            itemOrder: {
              ...sidebarConfig.itemOrder,
              [source]: sidebarConfig.itemOrder[source]!.filter((x) => x !== from),
              [group]: order,
            },
          });
          return;
        }
        if (!list.includes(from) || !list.includes(id) || id === from) return;
        const dest = list.indexOf(id);
        const order = list.filter((x) => x !== from);
        order.splice(dest, 0, from);
        commitSidebar(
          group === 'groups'
            ? { ...sidebarConfig, groupOrder: order }
            : { ...sidebarConfig, itemOrder: { ...sidebarConfig.itemOrder, [group]: order } },
        );
      },
    };
  }
  const pinOrder = sidebarConfig.itemOrder.pinned ?? [];
  const pinned = dataset.projects
    .filter((p) => p.pinned)
    .sort((a, b) => (pinOrder.indexOf(a.id) + 1 || 99999) - (pinOrder.indexOf(b.id) + 1 || 99999));
  const startResize = (side: 'left' | 'right', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = side === 'left' ? sidebarConfig.leftWidth : sidebarConfig.rightWidth;
    const onMove = (ev: MouseEvent) => {
      const delta = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      setSidebarWidth(side, startW + delta);
    };
    const onUp = () => {
      commitSidebar(useBordoStore.getState().sidebarConfig);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const pendingAttention = dataset.attention.filter((a) => !a.resolved).length;
  const selectedProject = dataset.projects.find((p) => p.id === selectedProjectId);

  const renderMain = () => {
    switch (view) {
      case 'now':
        return <NowView />;
      case 'attention':
        return <AttentionView />;
      case 'resume':
        return <ResumeView />;
      case 'notes':
        return <NotesView />;
      case 'projects':
        return <ProjectsView />;
      case 'project':
        return <ProjectDetailView />;
      case 'sessions':
        return <SessionsView />;
      case 'deliverables':
        return <DeliverablesView />;
      case 'diary':
        return <DiaryView />;
      case 'atlas':
        return (
          <AtlasWorkspace
            readRecovered={s => loadSessionTranscript(s.tool,s.id,true)}
            onUniverse={isNativeHost() ? () => invokeNative('queryMemory', {action: 'knowledge.universe'}, 70_000) : undefined}
            onNeighbors={isNativeHost() ? (projectId, validAt) =>
              invokeNative('queryMemory', {
                action: 'knowledge.neighbors', projectId, ...(validAt ? { valid_at: validAt } : {}),
              }, 70_000) : undefined}
            onOpenSession={(session) => {
              navigate('sessions', { projectId: session.projectId });
              void useBordoStore.getState().selectSessionDetail(session.uid, false, false, true);
            }}
            onOpenTask={setTaskId}
            onAtlasRequest={atlasRequest}
            projects={dataset.projects}
            tasks={dataset.tasks}
            sessions={dataset.sessions}
            memoryFacts={dataset.memoryFacts}
            memoryEdges={dataset.memoryEdges}
            processes={dataset.environment.processes}
            environment={dataset.environment}
            inside={villageInside}
            positions={archive.positions}
            constellations={archive.constellations}
            deliverables={dataset.deliverables}
            territories={archive.atlasTerritories}
            themes={archive.atlasThemes}
            onTerritory={(projectId, territory) =>
              saveAtlasChoice('atlasTerritories', projectId, territory)
            }
            onTheme={(territory, theme) => saveAtlasChoice('atlasThemes', territory, theme)}
            onAgents={
              isNativeHost() ? () => invokeNative('queryMemory', { action: 'atlas.agents' }) : undefined
            }
            selectedProjectId={atlasProject}
            onOpenProject={(projectId) => navigate('project', { projectId })}
            onOpenChat={(projectId) => createRoom({ projectId })}
            onOpenMemory={(projectId) => navigate('memory', { projectId })}
          />
        );
      case 'memory':
        return <MemoryView />;
      case 'chat':
        return <ChatView />;
      case 'environment':
        return <EnvironmentView />;
      case 'skills':
        return <SkillsView />;
      case 'settings':
        return <SettingsView />;
      case 'catalog':
        return <DesignSystemCatalogView />;
      default:
        return <NowView />;
    }
  };

  return (
    <div
      data-density={preferences.density}
      className="h-screen flex flex-col bg-paper text-ink overflow-hidden"
    >
      {!loading && <HermesScheduler />}
      {/* Barra superior */}
      <header className="h-12 shrink-0 border-b border-line bg-paper-sunk/80 px-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Alternar navegação lateral"
            onClick={toggleLeft}
            className="p-1.5 rounded-[5px] text-ink-quiet hover:text-ink hover:bg-paper-hover cursor-pointer"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={()=>taskId ? setTaskId(null) : goBack()}
            disabled={!taskId && !history.length}
            title="Voltar · ⌘["
            aria-label="Voltar"
            className="rounded p-1 text-ink-soft hover:bg-paper-hover disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => navigate('now')}
            className="font-editorial text-[21px] leading-none text-ink cursor-pointer"
          >
            bordo<span className="text-terracotta-brand">.</span>
          </button>
          <Badge tone="moss" className="hidden sm:inline-flex">
            Local-first
          </Badge>
        </div>

        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="flex items-center gap-2 rounded-[6px] border border-line-input bg-card px-3 py-1 text-[12.5px] text-ink-quiet hover:text-ink cursor-pointer min-w-[200px] sm:min-w-[280px] justify-between"
        >
          <span className="inline-flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" /> Buscar projetos, tarefas, sessões…
          </span>
          <Kbd>⌘K</Kbd>
        </button>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            disabled={refreshing}
            onClick={() => void triggerRefreshIndex()}
            title="Atualizar índice do Mac"
          >
            <RefreshCw className={cx('w-3.5 h-3.5', refreshing && 'animate-spin')} />
          </Button>
          <Button
            size="sm"
            variant={assistantOpen ? 'primary' : 'secondary'}
            onClick={() => setAssistantOpen(!assistantOpen)}
          >
            <Sparkles className="w-3.5 h-3.5" /> Assistente
          </Button>
          <button
            type="button"
            aria-label={darkTheme ? 'Usar tema claro' : 'Usar tema escuro'}
            onClick={() => setDarkTheme((d) => !d)}
            className="p-1.5 rounded-[5px] text-ink-quiet hover:text-ink hover:bg-paper-hover cursor-pointer"
          >
            {darkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            aria-label="Alternar inspetor lateral"
            onClick={toggleRight}
            className="p-1.5 rounded-[5px] text-ink-quiet hover:text-ink hover:bg-paper-hover cursor-pointer"
          >
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Corpo com laterais redimensionáveis, recolhíveis e personalizáveis */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {leftOpen && (
          <>
            <aside
              aria-label="Navegação principal"
              style={{ width: sidebarConfig.leftWidth }}
              className="shrink-0 bg-paper-sunk/60 overflow-y-auto px-2.5 py-3 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between px-1.5">
                <button
                  type="button"
                  onClick={() => setOrganizing((v) => !v)}
                  className={cx(
                    'inline-flex items-center gap-1 text-[11.5px] cursor-pointer rounded-[4px] px-1.5 py-0.5',
                    organizing ? 'bg-moss text-white' : 'text-ink-quiet hover:text-ink',
                  )}
                >
                  <SlidersHorizontal className="w-3 h-3" /> {organizing ? 'Concluir' : 'Organizar'}
                </button>
                {organizing && (
                  <button
                    type="button"
                    onClick={resetSidebarConfig}
                    className="text-[11px] text-terracotta hover:underline cursor-pointer"
                  >
                    Restaurar
                  </button>
                )}
              </div>

              {sidebarConfig.groupOrder.map((groupId, gIdx) => {
                const collapsed = Boolean(sidebarConfig.collapsed[groupId]);
                const label = GROUP_LABELS[groupId] ?? groupId;
                return (
                  <div key={groupId} {...dragProps('groups', groupId)}>
                    <div className="flex items-center justify-between px-1.5 mb-1">
                      <button
                        type="button"
                        onClick={() => toggleSidebarGroup(groupId)}
                        className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-terracotta cursor-pointer"
                      >
                        {collapsed ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                        {label}
                      </button>
                      {organizing && (
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            aria-label={`Mover grupo ${label} para cima`}
                            disabled={gIdx === 0}
                            onClick={() => moveSidebarGroup(groupId, -1)}
                            className="p-0.5 text-ink-quiet hover:text-ink disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Mover grupo ${label} para baixo`}
                            disabled={gIdx === sidebarConfig.groupOrder.length - 1}
                            onClick={() => moveSidebarGroup(groupId, 1)}
                            className="p-0.5 text-ink-quiet hover:text-ink disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>

                    {!collapsed && groupId === 'pinned' && (
                      <div className="space-y-0.5">
                        {dataset.projects.filter((p) => p.pinned).length > 0 ? (
                          pinned.map((p) => (
                            <ContextMenu.Root key={p.id}>
                              <ContextMenu.Trigger asChild>
                                <button
                                  {...dragProps('pinned', p.id)}
                                  type="button"
                                  onClick={() => navigate('project', { projectId: p.id })}
                                  className={cx(
                                    'w-full text-left px-2.5 py-1.5 rounded-[5px] text-[13px] truncate cursor-pointer',
                                    view === 'project' && selectedProjectId === p.id
                                      ? 'bg-moss-wash text-moss-text font-medium'
                                      : 'text-ink-soft hover:bg-paper-hover',
                                  )}
                                >
                                  {p.name}
                                </button>
                              </ContextMenu.Trigger>
                              <ContextMenu.Content>
                                <ContextMenu.Item onSelect={() => navigate('project', { projectId: p.id })}>
                                  Abrir projeto
                                </ContextMenu.Item>
                                <ContextMenu.Item onSelect={() => navigate('atlas', { projectId: p.id })}>
                                  Ver no Atlas
                                </ContextMenu.Item>
                                <ContextMenu.Item
                                  onSelect={() => {
                                    createRoom({ projectId: p.id, title: `${p.name} · Conversa` });
                                  }}
                                >
                                  Conversar sobre este projeto
                                </ContextMenu.Item>
                                <ContextMenu.Separator />
                                <ContextMenu.Item
                                  onSelect={() => useBordoStore.getState().toggleProjectPin(p.id)}
                                >
                                  Desafixar
                                </ContextMenu.Item>
                              </ContextMenu.Content>
                            </ContextMenu.Root>
                          ))
                        ) : (
                          <div className="px-2.5 py-1 text-[11.5px] text-muted">
                            Fixe projetos na lista para aparecerem aqui.
                          </div>
                        )}
                      </div>
                    )}

                    {!collapsed && groupId !== 'pinned' && (
                      <div className="space-y-0.5 min-h-3" {...dragProps(groupId, '')} draggable={false}>
                        {(sidebarConfig.itemOrder[groupId] ?? []).map((itemKey, iIdx, arr) => {
                          const item = NAV_ITEMS[itemKey];
                          if (!item) return null;
                          const Icon = item.icon;
                          const active = view === item.id || (view === 'project' && item.id === 'projects');
                          return (
                            <div
                              key={item.id}
                              {...dragProps(groupId, item.id)}
                              className="flex items-center gap-0.5"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  navigate(item.id);
                                }}
                                className={cx(
                                  'flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[5px] text-[13px] cursor-pointer transition-colors',
                                  active
                                    ? 'bg-card text-ink font-semibold border-l-2 border-terracotta'
                                    : 'text-ink-soft hover:bg-paper-hover hover:text-ink',
                                )}
                              >
                                <span className="inline-flex items-center gap-2 truncate">
                                  <Icon className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate">{item.label}</span>
                                </span>
                                {item.id === 'attention' && pendingAttention > 0 && (
                                  <span className="text-[11px] font-semibold text-terracotta tabular-nums">
                                    {pendingAttention}
                                  </span>
                                )}
                              </button>
                              {organizing && (
                                <div className="flex flex-col shrink-0">
                                  <button
                                    type="button"
                                    aria-label={`Subir ${item.label}`}
                                    disabled={iIdx === 0}
                                    onClick={() => moveSidebarItem(groupId, itemKey, -1)}
                                    className="p-0.5 text-ink-quiet hover:text-ink disabled:opacity-25 cursor-pointer"
                                  >
                                    <ArrowUp className="w-2.5 h-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Descer ${item.label}`}
                                    disabled={iIdx === arr.length - 1}
                                    onClick={() => moveSidebarItem(groupId, itemKey, 1)}
                                    className="p-0.5 text-ink-quiet hover:text-ink disabled:opacity-25 cursor-pointer"
                                  >
                                    <ArrowDown className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </aside>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar navegação lateral"
              onMouseDown={(e) => startResize('left', e)}
              className="w-[3px] shrink-0 bg-line hover:bg-moss/50 cursor-col-resize transition-colors"
            />
          </>
        )}

        <main key={view} className="flex-1 min-w-0 overflow-y-auto p-5">
          {loading ? (
            <div className="py-16 text-center space-y-2">
              <div className="font-editorial text-[22px] text-ink">Carregando seu Bordo…</div>
              <p className="text-[13px] text-ink-quiet m-0">
                Lendo projetos, sessões, skills, ambiente e memória local deste Mac.
              </p>
            </div>
          ) : (
            renderMain()
          )}
        </main>

        {taskId && <aside key={taskId} aria-label="Ficha da tarefa" className={cx(view === 'atlas' && 'absolute inset-y-12 right-0 shadow-xl', "shrink-0 border-l border-line bg-paper overflow-y-auto p-4 w-[min(460px,46vw)] max-[1150px]:absolute max-[1150px]:inset-y-12 max-[1150px]:right-0 max-[1150px]:w-[min(460px,95vw)] max-[1150px]:shadow-xl z-20")}>
          <TaskDetail id={taskId} onClose={()=>setTaskId(null)} />
        </aside>}
        {rightOpen && !taskId && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar inspetor lateral"
              onMouseDown={(e) => startResize('right', e)}
              className="w-[3px] shrink-0 bg-line hover:bg-moss/50 cursor-col-resize transition-colors"
            />
            <aside
              aria-label="Inspetor contextual"
              style={{ width: sidebarConfig.rightWidth }}
              className="shrink-0 bg-paper-sunk/50 overflow-y-auto p-4 space-y-4"
            >
              <div>
                <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-terracotta">
                  Contexto ativo
                </div>
                <div className="font-editorial text-[19px] text-ink mt-1">
                  {selectedProject?.name ?? 'Visão global'}
                </div>
                {selectedProject && (
                  <p className="text-[12.5px] text-ink-soft mt-1 mb-0">{selectedProject.nextStep}</p>
                )}
              </div>
              <div className="space-y-1.5 pt-2 border-t border-line-soft text-[12.5px]">
                <div className="flex justify-between">
                  <span className="text-ink-quiet">Projetos indexados</span>
                  <span className="tabular-nums font-medium">{dataset.projects.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-quiet">Disco livre</span>
                  <span className="tabular-nums font-medium">{dataset.environment.diskFreeGiB} GiB</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-quiet">Fatos na memória</span>
                  <span className="tabular-nums font-medium">{dataset.memoryFacts.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-quiet">Skills descobertas</span>
                  <span className="tabular-nums font-medium">{dataset.skills.length}</span>
                </div>
              </div>
            </aside>
          </>
        )}
      </div>

      <AssistantDrawer />

      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen} title="Ir para…">
        <CommandInput
          value={cmdQuery}
          onValueChange={setCmdQuery}
          placeholder="Projeto, tarefa, sessão ou tela…"
        />
        <CommandList>
          <CommandEmpty>Nenhum resultado encontrado.</CommandEmpty>
          <CommandGroup heading="Projetos">
            {dataset.projects
              .filter((p) => p.name.toLowerCase().includes(cmdQuery.trim().toLowerCase()))
              .slice(0, 14)
              .map((p) => (
                <CommandItem
                  key={p.id}
                  value={`projeto ${p.name}`}
                  onSelect={() => {
                    navigate('project', { projectId: p.id });
                    setCommandOpen(false);
                    setCmdQuery('');
                  }}
                >
                  <span className="font-editorial text-[15px] text-ink">{p.name}</span>
                  <Badge tone="neutral">Projeto</Badge>
                </CommandItem>
              ))}
          </CommandGroup>
          {cmdQuery.trim() && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Tarefas">
                {dataset.tasks
                  .filter(
                    (t) =>
                      t.id.startsWith('api-task-') &&
                      t.title.toLowerCase().includes(cmdQuery.trim().toLowerCase()),
                  )
                  .slice(0, 8)
                  .map((t) => (
                    <CommandItem
                      key={t.id}
                      value={`tarefa ${t.title}`}
                      onSelect={() => {
                        setCommandOpen(false);
                        setTaskId(t.id);
                        setCmdQuery('');
                      }}
                    >
                      <span className="flex-1 truncate">{t.title}</span>
                      <Badge>Tarefa</Badge>
                    </CommandItem>
                  ))}
              </CommandGroup>
              <CommandGroup heading="Sessões">
                {dataset.sessions
                  .filter((s) =>
                    [s.title, s.tool, s.projectName]
                      .join(' ')
                      .toLowerCase()
                      .includes(cmdQuery.trim().toLowerCase()),
                  )
                  .slice(0, 10)
                  .map((s) => (
                    <CommandItem
                      key={s.uid}
                      value={`sessao ${s.title} ${s.projectName} ${s.tool}`}
                      onSelect={() => {
                        useBordoStore.setState({ activeSessionUid: s.uid });
                        navigate('sessions', { projectId: s.projectId });
                        setCommandOpen(false);
                        setCmdQuery('');
                      }}
                    >
                      <span className="flex-1 min-w-0 truncate">{s.title}</span>
                      <small className="text-muted">
                        {s.projectName} · {s.tool}
                      </small>
                    </CommandItem>
                  ))}
              </CommandGroup>
            </>
          )}
          <CommandSeparator />
          <CommandGroup heading="Seções">
            {Object.values(NAV_ITEMS)
              .filter((i) => i.label.toLowerCase().includes(cmdQuery.trim().toLowerCase()))
              .map((item) => (
                <CommandItem
                  key={item.id}
                  value={`secao ${item.label}`}
                  onSelect={() => {
                    navigate(item.id);
                    setCommandOpen(false);
                    setCmdQuery('');
                  }}
                >
                  <span>{item.label}</span>
                  <span className="text-[11.5px] text-muted">Seção</span>
                </CommandItem>
              ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>

      <Toaster />

      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[min(540px,90vw)] w-max text-center rounded-xl bg-popover text-popover-foreground border border-border px-4 py-2.5 text-[12.5px] shadow-[0_12px_32px_rgba(0,0,0,0.32)]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
