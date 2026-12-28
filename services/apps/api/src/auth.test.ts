import assert from 'node:assert/strict';
import test from 'node:test';

import { BordoError } from '@bordo/core';
import type { BordoCore } from '@bordo/core';

import { buildApp } from './app';
import { AttemptLimiter, TokenRegistry, parseTokens, readCookie } from './auth';
import { loadConfig } from './config';

const fakeCore = (overrides: Record<string, unknown> = {}): BordoCore =>
  new Proxy(overrides, {
    get: (t, prop: string) =>
      prop in t
        ? t[prop]
        : () => {
            throw new Error(`core.${prop} não esperado`);
          },
  }) as unknown as BordoCore;

test('parseTokens: formato nome:escopo:token, token pode conter ":"', () => {
  assert.deepEqual(parseTokens('cli:rw:abc, leitor:ro:x:y'), [
    { name: 'cli', scope: 'rw', token: 'abc' },
    { name: 'leitor', scope: 'ro', token: 'x:y' },
  ]);
  assert.deepEqual(parseTokens(undefined), []);
  assert.throws(() => parseTokens('semescopo:abc'), /inválida/);
  assert.throws(() => parseTokens('a:rw:'), /inválida/);
  assert.throws(() => parseTokens('a:rw:x,a:ro:y'), /duplicado/);
  // a mensagem de erro nunca ecoa o segredo
  assert.throws(
    () => parseTokens('a:xx:segredo123'),
    (e: Error) => !e.message.includes('segredo123'),
  );
});

test('TokenRegistry.match identifica o cliente e rejeita desconhecidos', () => {
  const reg = new TokenRegistry([
    { name: 'a', scope: 'rw', token: 'tok-a' },
    { name: 'b', scope: 'ro', token: 'tok-b' },
  ]);
  assert.equal(reg.match('tok-b')?.name, 'b');
  assert.equal(reg.match('nope'), null);
  assert.equal(new TokenRegistry([{ name: 'x', scope: 'rw', token: '' }]).size, 0);
});

test('readCookie decodifica e ignora lixo', () => {
  assert.equal(readCookie('a=1; bordo_session=t%3Ax; b=2', 'bordo_session'), 't:x');
  assert.equal(readCookie(undefined, 'x'), undefined);
  assert.equal(readCookie('x=%E0%A4%A', 'x'), undefined);
});

test('AttemptLimiter bloqueia após o máximo na janela e libera depois', () => {
  const l = new AttemptLimiter(2, 1000);
  l.hit('ip', 0);
  l.hit('ip', 10);
  assert.throws(
    () => l.hit('ip', 20),
    (e: unknown) => e instanceof BordoError && e.code === 'rate_limited',
  );
  assert.doesNotThrow(() => l.hit('ip', 5000));
  assert.doesNotThrow(() => l.hit('outro', 20));
});

test('config: BORDO_TOKENS sem BORDO_TOKEN não habilita o token de desenvolvimento', () => {
  const c = loadConfig({ BORDO_TOKENS: 'cli:rw:segredo' });
  assert.equal(c.token, '');
  assert.equal(c.tokens.length, 1);
  assert.equal(loadConfig({}).token, 'change-me'); // comportamento legado preservado
  assert.equal(loadConfig({ BORDO_TOKEN: 'x' }).token, 'x');
  assert.equal(loadConfig({ BORDO_TRUST_PROXY: 'true' }).trustProxy, true);
});

const TASK = {
  id: '3f2b6a86-0d0a-4a54-9d3a-6f1d1a2b3c4d',
  project_id: null,
  title: 't',
  description: null,
  status: 'completed',
  due_date: null,
  completed_at: '2026-01-01T00:00:00.000Z',
  metadata: {},
  archived_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};
const NOW = {
  doing: [],
  due: [],
  recent_open: [],
  loose: [],
  active_projects: [],
  recent_events: [],
};

const app = () =>
  buildApp({
    core: fakeCore({ now: async () => NOW, completeTask: async () => TASK }),
    token: 'legacy',
    tokens: [
      { name: 'leitor', scope: 'ro', token: 'tok-ro' },
      { name: 'agente', scope: 'rw', token: 'tok-rw' },
    ],
  });
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const ID = '3f2b6a86-0d0a-4a54-9d3a-6f1d1a2b3c4d';

test('múltiplos tokens: legado e nomeados valem; ro não muta', async () => {
  const a = app();
  for (const t of ['legacy', 'tok-ro', 'tok-rw']) {
    assert.equal((await a.inject({ url: '/api/v1/now', headers: bearer(t) })).statusCode, 200);
  }
  assert.equal((await a.inject({ url: '/api/v1/now', headers: bearer('x') })).statusCode, 401);
  const denied = await a.inject({
    method: 'POST',
    url: `/api/v1/tasks/${ID}/complete`,
    headers: bearer('tok-ro'),
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.json().error.code, 'forbidden');
  const ok = await a.inject({
    method: 'POST',
    url: `/api/v1/tasks/${ID}/complete`,
    headers: bearer('tok-rw'),
  });
  assert.equal(ok.statusCode, 200);
});

test('sessão por cookie: login, uso com CSRF header, logout', async () => {
  const a = app();
  const bad = await a.inject({ method: 'POST', url: '/api/v1/session', payload: { token: 'x' } });
  assert.equal(bad.statusCode, 401);

  const login = await a.inject({
    method: 'POST',
    url: '/api/v1/session',
    payload: { token: 'tok-rw' },
  });
  assert.equal(login.statusCode, 200);
  assert.deepEqual(login.json(), { authenticated: true, client: 'agente', scope: 'rw' });
  const setCookie = String(login.headers['set-cookie']);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.doesNotMatch(setCookie, /Secure/); // http

  const cookie = setCookie.split(';')[0]!;
  // leitura só com cookie
  const me = await a.inject({ url: '/api/v1/session', headers: { cookie } });
  assert.equal(me.json().client, 'agente');
  assert.equal((await a.inject({ url: '/api/v1/now', headers: { cookie } })).statusCode, 200);
  // mutação por cookie exige o header anti-CSRF
  const noCsrf = await a.inject({
    method: 'POST',
    url: `/api/v1/tasks/${ID}/complete`,
    headers: { cookie },
  });
  assert.equal(noCsrf.statusCode, 403);
  const withCsrf = await a.inject({
    method: 'POST',
    url: `/api/v1/tasks/${ID}/complete`,
    headers: { cookie, 'x-requested-with': 'bordo', 'content-type': 'application/json' },
    payload: '', // corpo JSON vazio é aceito
  });
  assert.equal(withCsrf.statusCode, 200);
  // cookie forjado não autentica
  assert.equal(
    (await a.inject({ url: '/api/v1/now', headers: { cookie: 'bordo_session=forjado' } }))
      .statusCode,
    401,
  );

  const logout = await a.inject({ method: 'DELETE', url: '/api/v1/session' });
  assert.equal(logout.statusCode, 200);
  assert.match(String(logout.headers['set-cookie']), /Max-Age=0/);
});

test('login limita tentativas por IP (429)', async () => {
  const a = app();
  let last = 0;
  for (let i = 0; i < 12; i += 1) {
    last = (
      await a.inject({ method: 'POST', url: '/api/v1/session', payload: { token: 'errado' } })
    ).statusCode;
  }
  assert.equal(last, 429);
});

test('/ready reflete o banco; /metrics exige auth e expõe contadores', async () => {
  const up = buildApp({ core: fakeCore({ ping: async () => undefined }), token: 't' });
  assert.equal((await up.inject('/ready')).statusCode, 200);
  const down = buildApp({
    core: fakeCore({
      ping: async () => {
        throw new Error('db off');
      },
    }),
    token: 't',
  });
  const r = await down.inject('/ready');
  assert.equal(r.statusCode, 503);
  assert.ok(!r.body.includes('db off'));

  assert.equal((await up.inject('/metrics')).statusCode, 401);
  await up.inject('/health');
  const m = await up.inject({ url: '/metrics', headers: bearer('t') });
  assert.equal(m.statusCode, 200);
  assert.match(m.body, /bordo_http_requests_total\{method="GET",route="\/health",status="200"\} 1/);
  assert.ok(m.headers['x-request-id']);
});
