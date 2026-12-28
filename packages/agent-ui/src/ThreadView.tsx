import React, { createContext, useContext } from 'react';
import {
  ActionBarPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAuiState,
} from '@assistant-ui/react';
import { Copy, Check, ExternalLink, RefreshCw, Clock3, Code2 } from 'lucide-react';
import type { ChatMessage } from '@bordo/domain';
type ToolCallItem = NonNullable<ChatMessage['toolCalls']>[number];
import { AgentBadge, Badge, Button, cn } from '@bordo/ui';
import { renderSafeMarkdown } from './markdown';
import type { ComponentRegistry } from '@json-render/react';
import { GenUIRenderer, type GenUIActions } from './genui';

export interface ArtifactPreviewPayload {
  title: string;
  language: string;
  content: string;
}

interface ThreadRenderContextValue {
  messagesById: Map<string, ChatMessage>;
  renderWork?: (message: ChatMessage) => React.ReactNode;
  renderStreaming?: (message: ChatMessage) => React.ReactNode;
  renderToolCalls?: (toolCalls: ToolCallItem[], message: ChatMessage) => React.ReactNode;
  renderToolCall?: (tc: ToolCallItem, message: ChatMessage) => React.ReactNode;
  renderMetrics?: (message: ChatMessage) => React.ReactNode;
  renderArtifactCard?: (artifact: ArtifactPreviewPayload) => React.ReactNode;
  renderError?: (message: ChatMessage, onRetry?: () => void) => React.ReactNode;
  genUIActions?: GenUIActions;
  genUIRegistry?: ComponentRegistry;
  onRetry?: (message: ChatMessage) => void;
  canOpenOrigin?: (message: ChatMessage) => boolean;
  onOpenOrigin?: (message: ChatMessage) => void;
  onInspectArtifact?: (artifact: ArtifactPreviewPayload) => void;
}

const ThreadRenderContext = createContext<ThreadRenderContextValue | null>(null);

function extractFirstCodeBlock(text: string): ArtifactPreviewPayload | null {
  const match = text.match(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/);
  if (!match) return null;
  const language = match[1]?.trim() || 'text';
  const content = match[2]?.trim() || '';
  if (!content) return null;
  return {
    title: `Trecho ${language.toUpperCase()}`,
    language,
    content,
  };
}

function MessageCard({
  m,
  insideAssistantUi,
  ctx,
}: {
  m: ChatMessage;
  insideAssistantUi: boolean;
  ctx: ThreadRenderContextValue;
}) {
  const [copiedLocal, setCopiedLocal] = React.useState(false);
  const isUser = m.role === 'user';
  const allowOrigin = Boolean(
    m.originSessionId && ctx.onOpenOrigin && (!ctx.canOpenOrigin || ctx.canOpenOrigin(m)),
  );
  const artifact = !isUser && m.text ? extractFirstCodeBlock(m.text) : null;

  const copyFallback = () => {
    try {
      void navigator.clipboard?.writeText(m.text);
      setCopiedLocal(true);
      window.setTimeout(() => setCopiedLocal(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  const inner = (
    <article
      data-slot="bordo-message"
      data-assistant-ui={insideAssistantUi ? 'true' : 'parallel-grid'}
      className={cn(
        'group rounded-[8px] px-4 py-3 border transition-colors min-w-0',
        isUser
          ? 'bg-paper-sunk border-transparent ml-8'
          : m.error
            ? 'bg-danger-wash/40 border-danger/30'
            : 'bg-card border-border',
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-[11.5px] text-ink-quiet">
        <div className="flex items-center gap-1.5">
          {isUser ? (
            <span className="font-semibold text-foreground">Você</span>
          ) : m.agent ? (
            <AgentBadge agent={m.agent} />
          ) : (
            <Badge tone="neutral">Bordo</Badge>
          )}
          {m.model && <span className="font-mono text-[11px] text-muted">{m.model}</span>}
          {m.effort && <span className="text-muted">· {m.effort}</span>}
          {m.streaming &&
            (ctx.renderStreaming ? (
              ctx.renderStreaming(m)
            ) : (
              <span className="text-[11px] text-moss-text">Transmitindo…</span>
            ))}
        </div>

        <div className="flex items-center gap-2 tabular-nums">
          {m.metrics &&
            (ctx.renderMetrics ? (
              ctx.renderMetrics(m)
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <Clock3 className="w-3 h-3" />
                {(m.metrics.durationMs / 1000).toFixed(1)}s
                {m.metrics.tokensOut ? ` · ${m.metrics.tokensOut} tok` : ''}
              </span>
            ))}
          {insideAssistantUi ? (
            <ActionBarPrimitive.Root
              data-slot="assistant-ui-action-bar"
              className="inline-flex items-center gap-1.5 opacity-80 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
            >
              {m.text && (
                <ActionBarPrimitive.Copy
                  aria-label="Copiar mensagem"
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                </ActionBarPrimitive.Copy>
              )}
              {!isUser && ctx.onRetry && !m.streaming && (
                <ActionBarPrimitive.Reload
                  aria-label="Refazer resposta"
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </ActionBarPrimitive.Reload>
              )}
            </ActionBarPrimitive.Root>
          ) : (
            m.text && (
              <button
                type="button"
                aria-label="Copiar mensagem"
                onClick={copyFallback}
                className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 inline-flex items-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer transition-opacity"
              >
                {copiedLocal ? <Check className="w-3 h-3 text-moss" /> : <Copy className="w-3 h-3" />}
              </button>
            )
          )}
          {artifact && ctx.onInspectArtifact && (
            <button
              type="button"
              onClick={() => ctx.onInspectArtifact?.(artifact)}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground cursor-pointer"
              title="Abrir artefato no painel lateral"
            >
              <Code2 className="w-3 h-3" /> Artefato
            </button>
          )}
          {allowOrigin && (
            <button
              type="button"
              onClick={() => ctx.onOpenOrigin?.(m)}
              className="inline-flex items-center gap-1 text-moss-text hover:underline cursor-pointer"
            >
              Abrir na origem <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      </header>

      {m.toolCalls && m.toolCalls.length > 0 && (
        <div className="space-y-1.5 mb-2">
          {ctx.renderToolCalls
            ? ctx.renderToolCalls(m.toolCalls, m)
            : m.toolCalls.map((tc) =>
                ctx.renderToolCall ? (
                  <React.Fragment key={tc.id}>{ctx.renderToolCall(tc, m)}</React.Fragment>
                ) : (
                  <div
                    key={tc.id}
                    className="rounded-[6px] border border-border bg-paper px-2.5 py-1.5 text-[12px] font-mono text-foreground"
                  >
                    {tc.name} · {tc.status}
                    {tc.summary ? ` · ${tc.summary}` : ''}
                  </div>
                ),
              )}
        </div>
      )}

      {m.text && (
        <div
          className="bordo-md text-[13.5px] text-foreground leading-relaxed"
          dangerouslySetInnerHTML={{
            __html: renderSafeMarkdown(m.text, Boolean(m.streaming)),
          }}
        />
      )}

      {m.genUI && (
        <GenUIRenderer spec={m.genUI} actions={ctx.genUIActions} extraRegistry={ctx.genUIRegistry} />
      )}

      {artifact && ctx.renderArtifactCard && <div className="mt-2">{ctx.renderArtifactCard(artifact)}</div>}

      {ctx.renderWork && ctx.renderWork(m)}

      {m.error &&
        (ctx.renderError ? (
          <div className="mt-2">
            {ctx.renderError(m, ctx.onRetry ? () => ctx.onRetry?.(m) : undefined)}
          </div>
        ) : (
          <div className="mt-2 flex items-center justify-between gap-2 text-[12.5px] text-danger">
            <span>{m.error}</span>
            {ctx.onRetry && (
              <Button size="sm" variant="secondary" onClick={() => ctx.onRetry?.(m)}>
                <RefreshCw className="w-3 h-3" /> Tentar novamente
              </Button>
            )}
          </div>
        ))}
    </article>
  );

  if (!insideAssistantUi) return inner;
  return (
    <MessagePrimitive.Root data-slot="assistant-ui-message" className="w-full">
      {inner}
    </MessagePrimitive.Root>
  );
}

function AssistantUiMessageItem() {
  const ctx = useContext(ThreadRenderContext);
  const msg = useAuiState((s) => s.message);
  if (!ctx || !msg) return null;
  const custom = (msg.metadata as { custom?: { bordoMessage?: ChatMessage } } | undefined)?.custom
    ?.bordoMessage;
  const m = custom ?? ctx.messagesById.get(msg.id);
  if (!m) return null;
  return <MessageCard m={m} insideAssistantUi={true} ctx={ctx} />;
}

export function ThreadView({
  messages,
  compare = false,
  renderWork,
  renderStreaming,
  renderToolCalls,
  renderToolCall,
  renderMetrics,
  renderArtifactCard,
  renderError,
  genUIActions,
  genUIRegistry,
  onRetry,
  canOpenOrigin,
  onOpenOrigin,
  onInspectArtifact,
}: {
  messages: ChatMessage[];
  compare?: boolean;
  renderWork?: (message: ChatMessage) => React.ReactNode;
  renderStreaming?: (message: ChatMessage) => React.ReactNode;
  renderToolCalls?: (toolCalls: ToolCallItem[], message: ChatMessage) => React.ReactNode;
  renderToolCall?: (tc: ToolCallItem, message: ChatMessage) => React.ReactNode;
  renderMetrics?: (message: ChatMessage) => React.ReactNode;
  renderArtifactCard?: (artifact: ArtifactPreviewPayload) => React.ReactNode;
  renderError?: (message: ChatMessage, onRetry?: () => void) => React.ReactNode;
  genUIActions?: GenUIActions;
  genUIRegistry?: ComponentRegistry;
  onRetry?: (message: ChatMessage) => void;
  canOpenOrigin?: (message: ChatMessage) => boolean;
  onOpenOrigin?: (message: ChatMessage) => void;
  onInspectArtifact?: (artifact: ArtifactPreviewPayload) => void;
}) {
  const messagesById = React.useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const ctx: ThreadRenderContextValue = {
    messagesById,
    renderWork,
    renderStreaming,
    renderToolCalls,
    renderToolCall,
    renderMetrics,
    renderArtifactCard,
    renderError,
    genUIActions,
    genUIRegistry,
    onRetry,
    canOpenOrigin,
    onOpenOrigin,
    onInspectArtifact,
  };

  const hasParallelGrid = Boolean(compare && messages.some((m) => m.parallel));

  if (!hasParallelGrid) {
    return (
      <ThreadRenderContext.Provider value={ctx}>
        <div data-slot="bordo-thread" data-engine="assistant-ui" className="space-y-3">
          <ThreadPrimitive.Messages
            components={{
              UserMessage: AssistantUiMessageItem,
              AssistantMessage: AssistantUiMessageItem,
            }}
          />
        </div>
      </ThreadRenderContext.Provider>
    );
  }

  // Agrupa mensagens paralelas consecutivas quando `compare` está ativo
  const groups: Array<{ parallel: boolean; items: ChatMessage[] }> = [];
  for (const m of messages) {
    const isPar = Boolean(compare && m.parallel);
    const prev = groups.at(-1);
    if (isPar && prev?.parallel && prev.items[0]?.parallel === m.parallel) {
      prev.items.push(m);
    } else {
      groups.push({ parallel: isPar, items: [m] });
    }
  }

  return (
    <ThreadRenderContext.Provider value={ctx}>
      <div data-slot="bordo-thread" data-engine="assistant-ui-parallel" className="space-y-3">
        {groups.map((g, idx) =>
          g.parallel && g.items.length > 1 ? (
            <div key={`par-${idx}`} className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {g.items.map((m) => (
                <MessageCard key={m.id} m={m} insideAssistantUi={false} ctx={ctx} />
              ))}
            </div>
          ) : (
            <React.Fragment key={`seq-${idx}`}>
              {g.items.map((m) => (
                <MessageCard key={m.id} m={m} insideAssistantUi={false} ctx={ctx} />
              ))}
            </React.Fragment>
          ),
        )}
      </div>
    </ThreadRenderContext.Provider>
  );
}
