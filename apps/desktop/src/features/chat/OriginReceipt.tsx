import React, { useSyncExternalStore } from 'react';
import { lastOrigin, observeOrigins } from '../../bridge/client';

export function OriginReceipt({ tool, id }: { tool: string; id: string }) {
  const state = useSyncExternalStore(observeOrigins, () => lastOrigin(tool, id));
  if (!state) return null;
  return (
    <p
      role="status"
      className={'basis-full text-xs break-words ' + (state.confirmed ? 'text-moss' : 'text-ink-quiet')}
    >
      {state.message}{' '}
      {!state.pending && (
        <time dateTime={new Date(state.at).toISOString()}>
          · {new Date(state.at).toLocaleTimeString('pt-BR')}
        </time>
      )}
    </p>
  );
}
