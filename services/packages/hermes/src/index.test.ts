import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpHermesAdapter, HermesUnavailableError, MockHermesAdapter } from './index';

const input = { text: 'organizar relatório', relatedTasks: [], recentEvents: [] };

test('mock disponível retorna resposta e proposta', async () => {
  const adapter = new MockHermesAdapter();
  assert.equal(await adapter.isAvailable(), true);
  assert.match((await adapter.refine(input)).response, /relatório/);
});

test('mock indisponível não refina', async () => {
  const adapter = new MockHermesAdapter(false);
  assert.equal(await adapter.isAvailable(), false);
  await assert.rejects(adapter.refine(input), HermesUnavailableError);
});

test('HTTP indisponível sem URL', async () => {
  const adapter = new HttpHermesAdapter();
  assert.equal(await adapter.isAvailable(), false);
  await assert.rejects(adapter.refine(input), HermesUnavailableError);
});

test('HTTP trata erro e timeout', async () => {
  const failing = new HttpHermesAdapter({
    url: 'http://hermes.test/refine',
    fetchFn: async () => new Response('', { status: 503 }),
  });
  await assert.rejects(failing.refine(input), /503/);
  const timeout = new HttpHermesAdapter({
    url: 'http://hermes.test/refine',
    timeoutMs: 1,
    fetchFn: (_url, init) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('timeout', 'AbortError')),
        ),
      ),
  });
  await assert.rejects(timeout.refine(input));
});
