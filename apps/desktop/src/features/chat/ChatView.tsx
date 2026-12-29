import { invokeNative, loadModelCatalog } from '../../bridge/client';
import { OriginReceipt } from './OriginReceipt';
import { WorkPanel } from './WorkPanel';
import { ProjectScopePicker } from './ProjectScopePicker';
import { MemoryInquiry } from './MemoryInquiry';
import React from 'react';
import { ThreadPrimitive } from '@assistant-ui/react';
import {
  Plus,
  X,
  ExternalLink,
  MessageSquareText,
  ArrowDown,
  Globe,
  Folder,
  MessageSquare,
  Sparkles,
} from 'lucide-react';
import { resolveAgents, type ChatMessage, type ChatRoom } from '@bordo/domain';
import {
  BordoAssistantRuntimeProvider,
  Composer,
  ThreadView,
  type ArtifactPreviewPayload,
} from '@bordo/agent-ui';
import { Button, Frame, cx } from '@bordo/ui';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable';
import { ToolCallGroup } from '@/components/agent/tool-call-group';
import { StreamingIndicator } from '@/components/agent/streaming-indicator';
import { CodeBlock } from '@/components/agent/code-block';
import { CostChip } from '@/components/agent/cost-chip';
import { InlineArtifactCard } from '@/components/agent/inline-artifact-card';
import { RetryFailureCard } from '@/components/agent/retry-failure-card';
import { RunDetailsPanel } from '@/components/agent/run-details-panel';
import { RetrievedContextInspector } from '@/components/memory/retrieved-context-inspector';
import { AgentMessageHandoffCard } from '@/components/control-plane/agent-message-handoff-card';
import { ScopeChip } from '@/components/ui/scope-chip';
import { ContextMenu } from '@/components/ui/context-menu';
import { toast } from 'sonner';
import { buildKanshoGenUIRegistry } from './KanshoGenUI';
import { watchCodexRoom, useBordoStore } from '../../store/useBordoStore';
import { openOriginThread, desktopRestriction } from '../../bridge/client';
import { assistantId, skillsFor } from './turns';

function Conversation({
  room,
  onInspectArtifact,
  onInspectRun,
}: {
  room: ChatRoom;
  onInspectArtifact?: (artifact: ArtifactPreviewPayload) => void;
  onInspectRun?: (msg: ChatMessage) => void;
}) {
  const s = useBordoStore();
  const { dataset, drafts, preferences, setModel, setEffort } = s;
  const compact = room.id === assistantId;
  const busy = s.busyRooms.includes(room.id);
  const value = drafts[room.id] ?? '';
  const targets = dataset.projects.filter((p) => room.projectIds.includes(p.id));
  const agents = resolveAgents(value, room.participants);
  const sid = !compact ? room.sessions?.Codex : undefined;
  const [route, setRoute] = React.useState<{id:string;shared:boolean;queued:number}>();
  React.useEffect(() => watchCodexRoom(room.id, sid, setRoute), [room.id, sid]);
  const shared = !!sid && route?.id === sid && route.shared && agents.length === 1 && agents[0] === 'Codex';
  const sending = React.useRef(false);
  async function submit(text:string) {
    auto.current = true;
    if (!shared) {
      s.setDraft(room.id, '');
      await s.sendChatMessage(room.id, text);
      return;
    }
    if (sending.current) return;
    if (route?.queued) {
      s.setDraft(room.id,text);
      toast.info('Já há uma mensagem na fila do Codex. Aguarde o início da resposta.');
      return;
    }
    sending.current = true;
    s.setDraft(room.id,'');
    try {
      const receipt = await invokeNative<{ok:boolean}>('codexQueue',{id:sid,text},15000);
      if (!receipt?.ok) throw Error();
      toast.success('Mensagem na fila da conversa no Codex.');
    } catch {
      const draft = useBordoStore.getState().drafts[room.id];
      s.setDraft(room.id, draft && draft !== text ? text+'\n'+draft : text);
      toast.error('Envio sem confirmação. Confira a fila do Codex antes de repetir.');
    } finally {
      sending.current = false;
    }
  }
  const body = React.useRef<HTMLDivElement>(null);
  const auto = React.useRef(true);
  const [compare, toggle] = React.useState(true);
  React.useLayoutEffect(() => {
    const el = body.current;
    if (el && auto.current) el.scrollTop = el.scrollHeight;
  }, [room.messages]);
  const navigate = (view: 'atlas' | 'project', projectId: string) => {
    if (compact) s.setAssistantOpen(false);
    s.navigate(view, { projectId });
  };
  const sample =
    targets.length === 1
      ? 'Diagnostique o desempenho de ' + targets[0]!.name + ' e sugira os próximos passos.'
      : 'Quais projetos estão em andamento?';

  const kanshoGenUI = React.useMemo(
    () =>
      buildKanshoGenUIRegistry({
        onAnswerChoice: (question, answerText) => {
          void s.sendChatMessage(room.id, `Resposta para "${question}": ${answerText}`);
        },
        onInspectArtifact,
      }),
    [room.id, onInspectArtifact],
  );

  return (
    <BordoAssistantRuntimeProvider
      messages={room.messages}
      isRunning={busy}
      onSend={submit}
      onCancel={() => s.cancelChatTurn(room.id)}
      onReload={async (parentId) => {
        if (busy) return;
        const idx = parentId ? room.messages.findIndex((m) => m.id === parentId) : -1;
        const candidate =
          (idx >= 0 ? room.messages.slice(idx + 1).find((m) => m.role === 'assistant') : undefined) ??
          [...room.messages].reverse().find((m) => m.role === 'assistant');
        if (!candidate) return;
        const cIdx = room.messages.findIndex((x) => x.id === candidate.id);
        const prevUser =
          cIdx > 0
            ? [...room.messages.slice(0, cIdx)].reverse().find((x) => x.role === 'user')
            : undefined;
        await s.sendChatMessage(room.id, candidate.retry?.text ?? prevUser?.text, candidate);
      }}
    >
      <ThreadPrimitive.Root
        data-slot="assistant-ui-thread"
        className="flex-1 min-h-0 flex flex-col relative"
      >
        <ThreadPrimitive.Viewport
          ref={body}
          className="flex-1 min-h-0 overflow-auto p-3.5"
          onScroll={(e) => {
            const el = e.currentTarget;
            auto.current = el.scrollHeight - el.scrollTop - el.clientHeight < 85;
          }}
        >
          <ThreadPrimitive.Empty>
            <div className="flex flex-col justify-center h-full max-w-[525px] mx-auto gap-2">
              <h2 className="text-[20px] font-editorial m-0">
                {targets.length ? targets.map((p) => p.name).join(' · ') : 'Por onde começamos?'}
              </h2>
              <p className="text-[13px] text-ink-quiet mb-2">
                Escolha um agente ou use @ para montar uma equipe. Em sequência, cada agente recebe as respostas
                anteriores.
              </p>
              {(compact && s.view === 'atlas'
                ? [
                    'Mostre nas vilas os projetos com tarefas atrasadas.',
                    targets.length ? 'Mostre o impacto deste projeto no mapa.' : 'Mostre o impacto do projeto selecionado no mapa.',
                    'Troque o tema de um território para Neve.',
                  ]
                : [
                    sample,
                    targets.length ? 'Quais decisões ficaram em aberto?' : 'Quais portas estão abertas?',
                    '@Hermes @Codex Revisem as prioridades e apontem os riscos.',
                  ]
              ).map((q) => (
                <button
                  key={q}
                  type="button"
                  className="text-left text-[13px] px-3 py-2 border border-line-soft rounded-[6px] hover:bg-paper-hover bg-card text-foreground cursor-pointer"
                  onClick={() => s.setDraft(room.id, q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </ThreadPrimitive.Empty>

          {room.messages.length > 0 && (
            <>
              {!compact && room.messages.some((m) => m.parallel) && (
                <Button size="sm" variant="ghost" onClick={() => toggle(!compare)}>
                  {compare ? 'Ler em sequência' : 'Comparar lado a lado'}
                </Button>
              )}
              <ThreadView
                renderStreaming={() => (
                  <StreamingIndicator state="streaming" label="Transmitindo…" variant="inline" size="sm" />
                )}
                renderToolCalls={(toolCalls, msg) => (
                  <ToolCallGroup
                    defaultOpen={false}
                    totalDurationMs={msg.metrics?.durationMs}
                    tools={toolCalls.map((tc) => ({
                      toolName: tc.name,
                      status:
                        tc.status === 'done'
                          ? 'success'
                          : tc.status === 'error'
                            ? 'error'
                            : 'running',
                      summary: tc.summary,
                    }))}
                  />
                )}
                renderMetrics={(msg) =>
                  msg.metrics ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                      <span>{(msg.metrics.durationMs / 1000).toFixed(1)}s</span>
                      {msg.metrics.tokensOut ? <CostChip tokens={msg.metrics.tokensOut} /> : null}
                      {onInspectRun ? (
                        <button
                          type="button"
                          onClick={() => onInspectRun(msg)}
                          className="rounded px-1.5 py-0.5 text-[10px] text-ink-soft hover:bg-paper-hover hover:text-foreground cursor-pointer"
                          title="Inspecionar execução e contexto recuperado"
                        >
                          Trace
                        </button>
                      ) : null}
                    </span>
                  ) : null
                }
                renderArtifactCard={(art) =>
                  onInspectArtifact ? (
                    <InlineArtifactCard
                      name={art.title}
                      kind="file"
                      meta={`${art.language.toUpperCase()} · ${art.content.split('\n').length} linhas`}
                      onOpen={() => onInspectArtifact(art)}
                    />
                  ) : null
                }
                renderError={(msg, retry) => (
                  <RetryFailureCard
                    title={msg.agent ? `Falha em ${msg.agent}` : 'Falha na rodada'}
                    cause={msg.error ?? 'Erro desconhecido.'}
                    onRetry={retry}
                  />
                )}
                genUIRegistry={kanshoGenUI}
                renderWork={(message) => {
                  const idx = room.messages.findIndex((m) => m.id === message.id);
                  const prevAssistant =
                    idx > 0
                      ? [...room.messages.slice(0, idx)]
                          .reverse()
                          .find((m) => m.role === 'assistant' && m.agent && m.agent !== message.agent)
                      : undefined;
                  const showHandoff =
                    !compact &&
                    message.role === 'assistant' &&
                    message.agent &&
                    prevAssistant?.agent &&
                    room.participants.length > 1;
                  return (
                    <>
                      {showHandoff && prevAssistant?.agent && message.agent && (
                        <div className="my-2">
                          <AgentMessageHandoffCard
                            id={message.id.slice(0, 8)}
                            kind={message.error ? 'escalate' : 'delegate'}
                            from={{ name: prevAssistant.agent, role: prevAssistant.model ?? 'Agente' }}
                            to={{ name: message.agent, role: message.model ?? 'Revisão' }}
                            objective="Continuidade multi-agente na mesma sala"
                            message={
                              message.error
                                ? `Interrompido: ${message.error}`
                                : `${message.agent} recebeu o contexto anterior de ${prevAssistant.agent}.`
                            }
                            tokens={message.metrics?.tokensOut}
                          />
                        </div>
                      )}
                      {message.agent && message.originSessionId && (
                        <OriginReceipt tool={message.agent} id={message.originSessionId} />
                      )}
                      <WorkPanel room={room} message={message} />
                    </>
                  );
                }}
                messages={room.messages}
                compare={!compact && compare}
                onInspectArtifact={onInspectArtifact}
                genUIActions={{
                  onRegisterDecision: s.registerDecision,
                  onPrepareReview: (projectId, step) => {
                    if (compact) s.setAssistantOpen(false);
                    const id = s.createRoom({ projectId, participants: agents, title: 'Revisar proposta' });
                    s.setDraft(
                      id,
                      'Revise a viabilidade desta proposta e indique o primeiro teste.\n\n' +
                        step.replace(/@(Codex|Claude|Hermes|Antigravity)\b/gi, '$1'),
                    );
                  },
                  onAddNextStep: ({ projectId, step }) =>
                    s.updateProjectField(
                      projectId,
                      'nextStep',
                      [dataset.projects.find((p) => p.id === projectId)?.nextStep, step]
                        .filter(Boolean)
                        .join('\n'),
                    ),
                  onOpenProject: (id) => navigate('project', id),
                  onOpenAtlas: (id) => navigate('atlas', id),
                }}
                onRetry={
                  busy
                    ? undefined
                    : (m) => {
                        const cIdx = room.messages.findIndex((x) => x.id === m.id);
                        const prevUser =
                          cIdx > 0
                            ? [...room.messages.slice(0, cIdx)].reverse().find((x) => x.role === 'user')
                            : undefined;
                        void s.sendChatMessage(room.id, m.retry?.text ?? prevUser?.text, m);
                      }
                }
                canOpenOrigin={(m) => {
                  const session = dataset.sessions.find(
                    (x) => x.tool === m.agent && x.id === m.originSessionId,
                  );
                  return session ? !desktopRestriction(session) : m.agent !== 'Antigravity';
                }}
                onOpenOrigin={(m) => {
                  if (m.agent && m.originSessionId)
                    openOriginThread(
                      m.agent,
                      m.originSessionId,
                      dataset.sessions.find((x) => x.tool === m.agent && x.id === m.originSessionId)
                        ?.desktopId,
                    );
                }}
              />
            </>
          )}
        </ThreadPrimitive.Viewport>

        <ThreadPrimitive.ScrollToBottom asChild>
          <button
            type="button"
            aria-label="Ir para o fim da conversa"
            className="hidden data-[visible=true]:inline-flex absolute right-4 bottom-[96px] z-10 items-center gap-1 rounded-full border border-border bg-popover text-popover-foreground px-2.5 py-1 text-[11px] shadow-md hover:bg-accent cursor-pointer"
          >
            <ArrowDown size={12} /> Últimas
          </button>
        </ThreadPrimitive.ScrollToBottom>

        <div className="p-2.5 border-t border-line-soft bg-paper/60">
          <Composer
            room={room}
            busy={busy}
            value={value}
            onChange={(v) => s.setDraft(room.id, v)}
            sharedCodex={shared}
            onSend={() => void submit(value)}
            onCancel={() => s.cancelChatTurn(room.id)}
            selectedProjects={targets}
            allProjects={dataset.projects}
            onPatch={(patch) => s.updateRoomConfig(room.id, patch)}
            preferences={preferences}
            loadModels={loadModelCatalog} setModel={setModel}
            setEffort={setEffort}
            skills={skillsFor(dataset, targets, agents)}
            renderScopeBar={shared ? (
              <div className="flex items-center justify-between gap-2 px-2 pb-1 text-[12px] text-ink-quiet">
                <span role="status">{route?.queued ? 'Na fila do Codex · aguardando início' : 'Sessão aberta no Codex · envio com o modelo e as permissões de lá'}</span>
                <button type="button" className="shrink-0 underline" onClick={()=>void openOriginThread('Codex',sid!)}>Abrir no Codex</button>
              </div>
            ) : (
              <ProjectScopePicker
                room={room}
                selectedProjects={targets}
                allProjects={dataset.projects}
                disabled={busy}
                onPatch={(patch) => s.updateRoomConfig(room.id, patch)}
              />
            )}
          />
        </div>
      </ThreadPrimitive.Root>
    </BordoAssistantRuntimeProvider>
  );
}

export function ChatView() {
  const { dataset, rooms, activeRoomId, createRoom, selectRoom, updateRoomConfig, drafts, busyRooms } =
    useBordoStore();
  const [query, filter] = React.useState('');
  const [artifact, setArtifact] = React.useState<ArtifactPreviewPayload | null>(null);
  const [inspectedRun, setInspectedRun] = React.useState<ChatMessage | null>(null);
  const room = rooms.find((r) => r.id === activeRoomId) ?? rooms[0]!;

  React.useEffect(() => {
    setArtifact(null);
    setInspectedRun(null);
  }, [room.id]);
  const showSidePane = Boolean(artifact || inspectedRun);
  const retrievedFacts = React.useMemo(() => {
    if (!inspectedRun) return [];
    const tokens = new Set(
      `${room.title} ${inspectedRun.text}`
        .toLowerCase()
        .split(/[^a-zà-ÿ0-9]+/i)
        .filter((w) => w.length >= 4),
    );
    const facts = dataset.memoryFacts.filter(
      (f) => room.projectIds.length === 0 || (f.projectId && room.projectIds.includes(f.projectId)),
    );
    return facts
      .map((f) => {
        const body = f.detail ? `${f.title} — ${f.detail}` : f.title;
        const factWords = body.toLowerCase().split(/[^a-zà-ÿ0-9]+/i).filter((w) => w.length >= 4);
        const hits = factWords.filter((w) => tokens.has(w)).length;
        const projectMatch = f.projectId && room.projectIds.includes(f.projectId) ? 0.5 : 0.2;
        const relevance = Math.min(0.99, projectMatch + Math.min(0.49, hits * 0.14));
        return {
          id: f.id,
          fact: body,
          scope: (f.kind === 'decision' ? 'team-shared' : 'session-scoped') as
            | 'team-shared'
            | 'session-scoped',
          op: (relevance >= 0.55 ? 'retrieved' : 'ignored') as 'retrieved' | 'ignored',
          relevance,
          tokens: Math.max(12, Math.round(body.length / 4)),
        };
      })
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, 5);
  }, [inspectedRun, dataset.memoryFacts, room.projectIds, room.title]);

  return (
    <div className="h-full min-h-[500px]">
      <ResizablePanelGroup orientation="horizontal" className="h-full gap-1">
        <ResizablePanel defaultSize="24%" minSize="16%" maxSize="38%" className="min-w-0">
          <Frame
            title="Salas"
            count={rooms.length}
            variant="sunk"
            action={
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  filter('');
                  createRoom({ projectId: null });
                }}
              >
                <Plus size={14} /> Nova
              </Button>
            }
            className="flex flex-col h-full min-h-0"
          >
            <input
              type="search"
              aria-label="Buscar conversas"
              placeholder="Buscar conversas…"
              className="border border-line bg-card text-foreground rounded-[6px] text-[12px] px-2 py-1.5 mb-2 min-w-0"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
            <div className="space-y-1 overflow-auto">
              {rooms
                .filter(
                  (r) =>
                    !query ||
                    [r.title, ...r.participants, ...r.messages.map((m) => m.text)].some((t) =>
                      t?.toLowerCase().includes(query.toLowerCase()),
                    ),
                )
                .map((r) => (
                  <ContextMenu.Root key={r.id}>
                    <ContextMenu.Trigger asChild>
                      <button
                        type="button"
                        title={r.title}
                        onClick={() => selectRoom(r.id)}
                        className={cx(
                          'w-full text-left rounded-[6px] px-2.5 py-2 cursor-pointer',
                          r.id === room.id
                            ? 'bg-card border border-line font-medium'
                            : 'hover:bg-paper-hover',
                        )}
                      >
                        <div className="text-[13px] text-ink truncate">{r.title}</div>
                        <div className="text-[11px] text-ink-quiet truncate">
                          {busyRooms.includes(r.id)
                            ? 'Em andamento…'
                            : drafts[r.id]
                              ? 'Rascunho'
                              : r.participants.join(', ')}{' '}
                          · {r.messages.length} msg
                        </div>
                      </button>
                    </ContextMenu.Trigger>
                    <ContextMenu.Content>
                      <ContextMenu.Item onSelect={() => selectRoom(r.id)}>Abrir sala</ContextMenu.Item>
                      <ContextMenu.Item
                        onSelect={() => {
                          selectRoom(r.id);
                          useBordoStore
                            .getState()
                            .setDraft(r.id, 'Diagnostique o ambiente e proponha uma decisão.');
                        }}
                      >
                        Diagnosticar ambiente
                      </ContextMenu.Item>
                      <ContextMenu.Separator />
                      <ContextMenu.Item onSelect={() => createRoom({ projectId: r.projectIds[0] ?? null })}>
                        Nova conversa
                      </ContextMenu.Item>
                    </ContextMenu.Content>
                  </ContextMenu.Root>
                ))}
            </div>
          </Frame>
        </ResizablePanel>

        <ResizableHandle />

        <ResizablePanel defaultSize={showSidePane ? '48%' : '76%'} minSize="35%" className="min-w-0">
          <div className="flex h-full min-w-0 flex-col bg-card border border-line rounded-[8px] overflow-hidden min-h-0">
            <header className="px-4 py-3 border-b border-line-soft flex items-center gap-2 bg-paper/50">
              <MessageSquareText size={16} />
              <input
                key={room.id + ':' + room.title}
                className="font-editorial text-[20px] text-ink bg-transparent min-w-0 flex-1"
                aria-label="Título da conversa"
                defaultValue={room.title}
                onBlur={(e) => {
                  const title = e.currentTarget.value.trim();
                  if (title && title !== room.title) updateRoomConfig(room.id, { title });
                }}
              />
              <MemoryInquiry key={room.id} room={room} />
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  useBordoStore.getState().setDraft(room.id, 'Diagnostique o ambiente e proponha uma decisão.')
                }
              >
                Diagnosticar ambiente
              </Button>
            </header>
            <Conversation
              key={room.id}
              room={room}
              onInspectArtifact={(art) => {
                setInspectedRun(null);
                setArtifact(art);
              }}
              onInspectRun={(msg) => {
                setArtifact(null);
                setInspectedRun(msg);
              }}
            />
          </div>
        </ResizablePanel>

        {showSidePane && (
          <>
            <ResizableHandle />
            <ResizablePanel defaultSize="28%" minSize="20%" maxSize="45%" className="min-w-0">
              <div className="h-full flex flex-col bg-card border border-line rounded-[8px] overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-line-soft bg-paper/50">
                  <span className="text-[12px] font-medium text-foreground truncate">
                    {artifact ? artifact.title : `Trace · ${inspectedRun?.agent ?? 'Agente'}`}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={artifact ? 'Fechar artefato' : 'Fechar trace'}
                    onClick={() => {
                      setArtifact(null);
                      setInspectedRun(null);
                    }}
                  >
                    <X size={14} />
                  </Button>
                </div>
                <div className="p-2.5 overflow-auto flex-1 space-y-3">
                  {artifact ? (
                    <CodeBlock
                      code={artifact.content}
                      language={artifact.language}
                      filename={artifact.title}
                      showLineNumbers
                    />
                  ) : inspectedRun ? (
                    <>
                      <RunDetailsPanel
                        runId={inspectedRun.id.slice(0, 10)}
                        agent={inspectedRun.agent ?? 'Agente'}
                        status={
                          inspectedRun.error
                            ? 'error'
                            : inspectedRun.streaming
                              ? 'running'
                              : 'success'
                        }
                        model={inspectedRun.model ?? 'padrão'}
                        startedAt={inspectedRun.createdAt}
                        durationMs={inspectedRun.metrics?.durationMs}
                        tokensIn={inspectedRun.metrics?.tokensIn}
                        tokensOut={inspectedRun.metrics?.tokensOut}
                        steps={(inspectedRun.toolCalls ?? []).map((tc) => ({
                          title: tc.name,
                          status:
                            tc.status === 'done'
                              ? 'success'
                              : tc.status === 'error'
                                ? 'error'
                                : 'running',
                        }))}
                        onCopyRunId={(id) => {
                          void navigator.clipboard?.writeText(id);
                          toast.success(`ID ${id} copiado.`);
                        }}
                      />
                      {retrievedFacts.length > 0 && (
                        <RetrievedContextInspector
                          query={room.title}
                          items={retrievedFacts}
                        />
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </div>
  );
}

export function AssistantDrawer() {
  const s = useBordoStore();
  const [selection, capture] = React.useState('');
  const [artifact, setArtifact] = React.useState<ArtifactPreviewPayload | null>(null);
  React.useEffect(() => capture(''), [s.selectedProjectId, s.view, s.activeSessionUid]);
  React.useEffect(() => {
    const read = () => {
      const sel = document.getSelection();
      if (sel && !sel.isCollapsed && !sel.anchorNode?.parentElement?.closest('[data-bordo-assistant]'))
        capture(sel.toString().slice(0, 4000));
    };
    read();
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, []);
  if (!s.assistantOpen) return null;
  const focusedTask = s.dataset.tasks.find(
    (t) =>
      t.id === s.focusedTaskId &&
      s.dataset.projects.some(
        (p) =>
          !p.private &&
          p.id === t.projectId &&
          (!s.assistantRoom.projectIds.length || s.assistantRoom.projectIds.includes(p.id)),
      ),
  );
  const project = s.dataset.projects.find((p) => p.id === s.selectedProjectId);
  const session = s.dataset.sessions.find((x) => x.uid === s.activeSessionUid);
  const visible = session && !s.dataset.projects.some((p) => p.id === session.projectId && p.private);
  const scope = (kind: 'all' | 'session' | 'selection' | 'project', context: string, id?: string) => {
    s.updateRoomConfig(assistantId, { scopeMode: id ? 'projects' : 'all', projectIds: id ? [id] : [] });
    s.setAssistantScope(kind);
    s.setAssistantContext(context);
  };

  const scopeBadgeText =
    s.assistantScope === 'all'
      ? 'escopo: global'
      : s.assistantScope === 'project'
        ? `projeto: ${project?.name ?? 'atual'}`
        : s.assistantScope === 'session'
          ? 'escopo: sessão'
          : 'escopo: seleção';

  return (
    <aside
      data-bordo-assistant
      aria-label="Assistente flutuante do Bordo"
      className="fixed right-4 bottom-4 z-40 w-[min(495px,calc(100vw-32px))] h-[min(680px,calc(100vh-88px))] flex flex-col rounded-[10px] border border-line-input bg-card shadow-[0_20px_56px_rgba(38,49,45,0.28)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.68)] ring-1 ring-black/5 dark:ring-white/10 overflow-hidden"
    >
      <header className="px-4 py-3 bg-card border-b border-line space-y-2">
        {/* Linha 1: Título + chip de escopo oficial Kanshō + ações alinhadas */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-editorial text-[18px] m-0 shrink-0">Assistente</h2>
            <ScopeChip
              scope={scopeBadgeText}
              tone={s.assistantScope === 'all' ? 'neutral' : 'allowed'}
              icon={
                s.assistantScope === 'all'
                  ? Globe
                  : s.assistantScope === 'project'
                    ? Folder
                    : s.assistantScope === 'session'
                      ? MessageSquare
                      : Sparkles
              }
            />
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <MemoryInquiry room={s.assistantRoom} />
            <Button size="sm" variant="ghost" disabled={s.assistantBusy} onClick={s.newAssistant}>
              <Plus size={14} /> Nova
            </Button>
            {!!s.assistantRoom.messages.length && (
              <Button size="sm" variant="ghost" disabled={s.assistantBusy} onClick={s.promoteAssistantToChat}>
                Abrir no Chat <ExternalLink size={12} />
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-label="Fechar assistente"
              onClick={() => s.setAssistantOpen(false)}
            >
              <X size={15} />
            </Button>
          </div>
        </div>

        {/* Linha 2: Apenas atalhos contextuais não redundantes com o seletor do Composer */}
        {((project && !s.assistantRoom.projectIds.includes(project.id)) ||
          (session && visible) ||
          (selection && project && !project.private) ||
          focusedTask ||
          s.assistantContext) && (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {project && !s.assistantRoom.projectIds.includes(project.id) && (
              <Button
                size="sm"
                variant="secondary"
                disabled={s.assistantBusy}
                onClick={() => scope('project', '', project.id)}
              >
                <span className="max-w-[160px] truncate">Usar {project.name}</span>
              </Button>
            )}
            {session && visible && (
              <Button
                size="sm"
                variant={s.assistantScope === 'session' ? 'secondary' : 'ghost'}
                disabled={s.assistantBusy}
                onClick={() =>
                  scope(
                    'session',
                    [
                      session.title,
                      session.tool,
                      ...(session.messages?.slice(-6).map((m) => m.text) ?? [session.preview]),
                    ]
                      .join('\n')
                      .slice(-8000),
                    session.projectId,
                  )
                }
              >
                Sessão atual
              </Button>
            )}
            {selection && project && !project.private && (
              <Button
                size="sm"
                variant={s.assistantScope === 'selection' ? 'secondary' : 'ghost'}
                disabled={s.assistantBusy}
                onClick={() => scope('selection', selection, project?.id)}
              >
                Usar seleção
              </Button>
            )}
            {focusedTask && (
              <span className="w-full truncate text-ink-quiet" title={focusedTask.title}>
                Ficha em foco · {focusedTask.title}
              </span>
            )}
            {s.assistantContext && (
              <span className="w-full truncate text-ink-quiet" title={s.assistantContext}>
                {s.assistantScope === 'session' ? 'Sessão' : 'Seleção'} · {s.assistantContext}
              </span>
            )}
          </div>
        )}
      </header>
      {s.assistantContext && (
        <button className="text-xs py-1" disabled={s.assistantBusy} onClick={() => s.setAssistantContext('')}>
          Remover contexto anexado
        </button>
      )}
      {artifact && (
        <div className="p-2 border-b border-line bg-paper-sunk max-h-[210px] overflow-auto">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11.5px] font-medium text-foreground">{artifact.title}</span>
            <Button size="sm" variant="ghost" onClick={() => setArtifact(null)}>
              <X size={13} />
            </Button>
          </div>
          <CodeBlock code={artifact.content} language={artifact.language} variant="chat" />
        </div>
      )}
      <Conversation room={s.assistantRoom} onInspectArtifact={setArtifact} />
    </aside>
  );
}
