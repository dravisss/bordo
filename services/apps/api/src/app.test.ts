/**
 * Testes de unidade da API (sem Postgres): `buildApp` recebe um core falso e é exercitada
 * via `app.inject()`. Os testes com banco real ficam em `app.integration.test.ts`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { BordoError } from '@bordo/core';
import type { BordoCore } from '@bordo/core';
import { HttpHermesAdapter, MockHermesAdapter } from '@bordo/hermes';
import type { HermesAdapter } from '@bordo/hermes';

import { buildApp } from './app';

const TOKEN = 'unit-token';
const auth = { authorization: `Bearer ${TOKEN}` };

/** Core falso: métodos não configurados falham alto em vez de devolver `undefined`. */
function fakeCore(overrides: Partial<Record<keyof BordoCore, unknown>> = {}): BordoCore {
  return new Proxy(overrides, {
    get(target, prop: string) {
      if (prop in target) return target[prop as keyof BordoCore];
      return () => {
        throw new Error(`core.${prop} não esperado neste teste`);
      };
    },
  }) as unknown as BordoCore;
}

test('/health é público; demais rotas exigem Bearer', async () => {
  const app = buildApp({ core: fakeCore(), token: TOKEN });
  assert.equal((await app.inject('/health')).statusCode, 200);
  const denied = await app.inject('/api/v1/now');
  assert.equal(denied.statusCode, 401);
  assert.equal(denied.json().error.code, 'unauthorized');
  const wrong = await app.inject({
    url: '/api/v1/now',
    headers: { authorization: 'Bearer outro' },
  });
  assert.equal(wrong.statusCode, 401);
});

test('erros de domínio viram envelope com status canônico', async () => {
  const core = fakeCore({
    getTask: async () => null,
    completeTask: async () => {
      throw new BordoError('invalid_state', 'nope');
    },
  });
  const app = buildApp({ core, token: TOKEN });
  const id = '3f2b6a86-0d0a-4a54-9d3a-6f1d1a2b3c4d';
  const missing = await app.inject({ url: `/api/v1/tasks/${id}`, headers: auth });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.json().error.code, 'not_found');
  const invalid = await app.inject({
    method: 'POST',
    url: `/api/v1/tasks/${id}/complete`,
    headers: auth,
  });
  assert.equal(invalid.statusCode, 422);
  const badId = await app.inject({ url: '/api/v1/tasks/nao-uuid', headers: auth });
  assert.equal(badId.statusCode, 400);
  assert.equal(badId.json().error.code, 'validation_error');
});

test('erros inesperados não vazam mensagem interna', async () => {
  const core = fakeCore({
    now: async () => {
      throw new Error('senha do banco: hunter2');
    },
  });
  const app = buildApp({ core, token: TOKEN });
  const res = await app.inject({ url: '/api/v1/now', headers: auth });
  assert.equal(res.statusCode, 500);
  assert.ok(!res.body.includes('hunter2'));
});

test('/capture repassa origem (headers X-Bordo-*) ao core', async () => {
  let ctx: unknown;
  const core = fakeCore({
    capture: async (_input: unknown, c: unknown) => {
      ctx = c;
      return {
        status: 'captured',
        resolution: 'no_project',
        task: null,
        project: null,
        candidates: [],
        events: [],
      };
    },
  });
  const app = buildApp({ core, token: TOKEN });
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/capture',
    headers: { ...auth, 'x-bordo-agent': 'a', 'x-bordo-host': 'h', 'x-bordo-origin': 'mcp' },
    payload: { text: 'oi' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(ctx, { agent: 'a', host: 'h', origin: 'mcp' });
  const invalid = await app.inject({
    method: 'POST',
    url: '/api/v1/capture',
    headers: auth,
    payload: {},
  });
  assert.equal(invalid.statusCode, 400);
});

test('/hermes/refine: 503 sem Hermes, 502 em falha, 200 com sucesso — sempre com envelope', async () => {
  const post = (app: ReturnType<typeof buildApp>, payload: unknown) =>
    app.inject({ method: 'POST', url: '/api/v1/hermes/refine', headers: auth, payload });

  const none = await post(buildApp({ core: fakeCore(), token: TOKEN }), { text: 'x' });
  assert.equal(none.statusCode, 503);
  assert.equal(none.json().error.code, 'hermes_unavailable');
  assert.equal(none.json().code, 'hermes_unavailable'); // formato legado preservado

  const down = await post(
    buildApp({ core: fakeCore(), token: TOKEN, hermes: new MockHermesAdapter(false) }),
    { text: 'x' },
  );
  assert.equal(down.statusCode, 503);

  const broken: HermesAdapter = {
    isAvailable: async () => true,
    refine: async () => {
      throw new Error('boom');
    },
  };
  const bad = await post(buildApp({ core: fakeCore(), token: TOKEN, hermes: broken }), {
    text: 'x',
  });
  assert.equal(bad.statusCode, 502);
  assert.equal(bad.json().error.code, 'hermes_error');

  const app = buildApp({ core: fakeCore(), token: TOKEN, hermes: new MockHermesAdapter() });
  const ok = await post(app, { text: '  refinar  ' });
  assert.equal(ok.statusCode, 200);
  assert.match(ok.json().response, /refinar/);
  assert.equal((await post(app, {})).statusCode, 400);
  assert.equal((await post(app, { text: '   ' })).statusCode, 400);
  assert.equal((await post(app, { text: 'x', relatedTasks: 'não-array' })).statusCode, 400);
});

test('HttpHermesAdapter sem URL fica indisponível', async () => {
  assert.equal(await new HttpHermesAdapter({}).isAvailable(), false);
});

test('/graph repassa opções ao core e valida root/depth/tasks', async () => {
  let received: unknown;
  const empty = {
    nodes: [],
    edges: [],
    constellations: [],
    groups: [],
    meta: {
      generated_at: '2026-10-03T00:00:00.000Z',
      today: '2026-10-03',
      task_scope: 'open',
      counts: { projects: 0, tasks: 0, edges: 0, constellations: 0 },
      positions_created: 0,
      at: null,
      approximate: false,
    },
  };
  const app = buildApp({
    core: fakeCore({
      graph: async (opts: unknown) => {
        received = opts;
        return empty;
      },
    }),
    token: TOKEN,
  });
  const id = '11111111-1111-4111-8111-111111111111';
  const ok = await app.inject({ url: `/api/v1/graph?tasks=all&root=${id}&depth=1`, headers: auth });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(received, { tasks: 'all', root: id, depth: 1, at: undefined });
  assert.deepEqual(ok.json().meta.counts, empty.meta.counts);

  for (const bad of ['root=nao-e-uuid', 'depth=9', 'depth=-1', 'depth=x', 'tasks=tudo']) {
    const res = await app.inject({ url: `/api/v1/graph?${bad}`, headers: auth });
    assert.equal(res.statusCode, 400, bad);
    assert.equal(res.json().error.code, 'validation_error', bad);
  }
  assert.equal((await app.inject('/api/v1/graph')).statusCode, 401);
});

test('relações e constelações: repassam origem e validam ids', async () => {
  const calls: unknown[] = [];
  const stamp = '2026-10-03T00:00:00.000Z';
  const rel = {
    id: '33333333-3333-4333-8333-333333333333',
    source_type: 'project',
    source_id: '11111111-1111-4111-8111-111111111111',
    target_type: 'project',
    target_id: '22222222-2222-4222-8222-222222222222',
    relation_type: 'uses',
    state: 'declared',
    origin: 'agent',
    metadata: {},
    created_at: stamp,
    updated_at: stamp,
  };
  const app = buildApp({
    core: fakeCore({
      createRelation: async (input: unknown, ctx: unknown) => {
        calls.push([input, ctx]);
        return rel;
      },
      deleteRelation: async () => rel,
      setConstellation: async (input: unknown) => ({
        name: 'x',
        ...(input as object),
        state: 'declared',
        created_at: stamp,
        updated_at: stamp,
      }),
      deleteConstellation: async () => null,
      graph: async (o: unknown) => {
        calls.push(o);
        return {
          nodes: [],
          edges: [],
          constellations: [],
          meta: {
            generated_at: 'x',
            today: 'x',
            task_scope: 'open',
            counts: { projects: 0, tasks: 0, edges: 0, constellations: 0 },
            positions_created: 0,
            at: null,
            approximate: false,
          },
        };
      },
    }),
    token: TOKEN,
  });
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  const ok = await app.inject({
    method: 'POST',
    url: '/api/v1/relations',
    headers: { ...auth, 'x-bordo-agent': 'codex' },
    payload: { source_id: a, target_id: b, relation_type: 'uses' },
  });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual((calls[0] as unknown[][])[0], {
    source_id: a,
    target_id: b,
    relation_type: 'uses',
    state: undefined,
    metadata: undefined,
  });
  assert.equal(((calls[0] as unknown[][])[1] as { agent: string }).agent, 'codex');
  const bad = await app.inject({
    method: 'POST',
    url: '/api/v1/relations',
    headers: auth,
    payload: { source_id: 'x', target_id: b, relation_type: 'uses' },
  });
  assert.equal(bad.statusCode, 400);
  const missing = await app.inject({
    method: 'POST',
    url: '/api/v1/relations',
    headers: auth,
    payload: { source_id: a },
  });
  assert.equal(missing.statusCode, 400);
  assert.equal(
    (await app.inject({ method: 'DELETE', url: `/api/v1/relations/${a}`, headers: auth }))
      .statusCode,
    200,
  );
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/api/v1/constellations',
        headers: auth,
        payload: { tag: 'jogos', name: 'Jogos' },
      })
    ).json().state,
    'declared',
  );
  assert.equal(
    (await app.inject({ method: 'DELETE', url: '/api/v1/constellations/jogos', headers: auth }))
      .statusCode,
    200,
  );
  await app.inject({ url: '/api/v1/graph?at=2026-08-15', headers: auth });
  assert.equal((calls[calls.length - 1] as { at: string }).at, '2026-08-15');
});
