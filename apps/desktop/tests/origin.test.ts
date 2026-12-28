import { it, expect, afterEach, vi } from 'vitest';
import { openOriginThread, lastOrigin } from '../src/bridge/client';
const original = window.webkit;
afterEach(() => {
  window.webkit = original;
  vi.useRealTimers();
});
it.each(['Codex', 'Hermes', 'Antigravity', 'Claude'])('recibo de destino correto · %s', async (tool) => {
  const id = crypto.randomUUID();
  const send = vi.fn();
  window.webkit = { messageHandlers: { bordo: { postMessage: send } } };
  const pending = openOriginThread(tool, id);
  expect(lastOrigin(tool, id)?.pending).toBe(true);
  expect((await openOriginThread(tool, id)).confirmed).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
  window.__bordoNativeResolve?.(send.mock.calls[0]![0].token, {
    tool,
    id,
    confirmed: true,
    message: 'Conversa confirmada.',
  });
  expect((await pending).confirmed).toBe(true);
  expect(lastOrigin(tool, id)?.pending).toBe(false);
});
it.each(['outra conversa', 'outro cliente', 'apenas enviado', 'timeout'])(
  'recusa confirmação indevida · %s',
  async (reason) => {
    vi.useFakeTimers();
    const tool = 'Claude',
      id = crypto.randomUUID(),
      send = vi.fn();
    window.webkit = { messageHandlers: { bordo: { postMessage: send } } };
    const pending = openOriginThread(tool, id);
    if (reason === 'timeout') await vi.advanceTimersByTimeAsync(55001);
    else
      window.__bordoNativeResolve?.(send.mock.calls[0]![0].token, {
        tool: reason === 'outro cliente' ? 'Codex' : tool,
        id: reason === 'outra conversa' ? 'outro' : id,
        confirmed: reason !== 'apenas enviado',
        message: 'Link enviado.',
      });
    expect((await pending).confirmed).toBe(false);
    expect(lastOrigin(tool, id)?.pending).toBe(false);
  },
);
