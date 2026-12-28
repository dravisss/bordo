import React, { useMemo } from 'react';
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ThreadMessageLike,
  type AppendMessage,
} from '@assistant-ui/react';
import type { ChatMessage } from '@bordo/domain';

/**
 * Converte mensagens do store Zustand do Bordo para o formato ThreadMessageLike do assistant-ui,
 * mantendo Zustand + SQLite/Python como fonte única de verdade (zero duplicação de histórico).
 */
function convertMessage(m: ChatMessage): ThreadMessageLike {
  const role = m.role === 'system' ? 'assistant' : m.role;
  return {
    id: m.id,
    role,
    createdAt: new Date(m.createdAt),
    content: [{ type: 'text', text: m.text || (m.error ? `Erro: ${m.error}` : '') }],
    metadata: {
      custom: {
        bordoMessage: m,
      },
    },
    ...(role === 'assistant'
      ? {
          status: m.streaming
            ? { type: 'running' as const }
            : m.error
              ? { type: 'incomplete' as const, reason: 'error' as const, error: m.error }
              : { type: 'complete' as const, reason: 'stop' as const },
        }
      : {}),
  };
}

/**
 * Provider oficial do assistant-ui via ExternalStoreRuntime ligado diretamente ao estado do Bordo.
 */
export function BordoAssistantRuntimeProvider({
  messages,
  isRunning,
  onSend,
  onCancel,
  onReload,
  children,
}: {
  messages: ChatMessage[];
  isRunning: boolean;
  onSend: (text: string) => Promise<void>;
  onCancel?: () => void;
  onReload?: (parentId: string | null) => Promise<void>;
  children: React.ReactNode;
}) {
  const converted = useMemo(() => messages.map(convertMessage), [messages]);

  const runtime = useExternalStoreRuntime({
    messages: converted,
    isRunning,
    convertMessage: (m) => m,
    onNew: async (msg: AppendMessage) => {
      const text = msg.content
        .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
        .map((p) => p.text)
        .join('\n')
        .trim();
      if (text) await onSend(text);
    },
    onReload: onReload
      ? async (parentId) => {
          await onReload(parentId);
        }
      : undefined,
    onCancel: async () => {
      onCancel?.();
    },
  });

  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}
