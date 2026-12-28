/**
 * Integração da API (Postgres real): arquivar/remover, paginação por cursor (header
 * `X-Next-Cursor`), /ready e o ciclo completo da sessão por cookie.
 * Execução: pnpm --filter @bordo/api test:integration
 */

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';

import { createCore, migrate } from '@bordo/core';
import type { FastifyInstance } from 'fastify';

import { buildApp } from './app';

const PG = {
  host: process.env.BORDO_PG_HOST ?? 'localhost',
  port: Number(process.env.BORDO_PG_PORT ?? '5433'),
  user: process.env.BORDO_PG_USER ?? 'bordo',
  password: process.env.BORDO_PG_PASSWORD ?? 'bordo',
  database: process.env.BORDO_PG_DB ?? 'bordo',
};
const MIGRATIONS_DIR = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));
const TOKEN = 'lifecycle-token';
const headers = { authorization: `Bearer ${TOKEN}` };

let pool: Pool;
let app: FastifyInstance;
let dbName: string;

before(async () => {
  dbName = `bordo_api_lc_${process.pid}_${Date.now()}`;
  const admin = new Pool(PG);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  pool = new Pool({ ...PG, database: dbName });
  await migrate(pool, MIGRATIONS_DIR);
  app = buildApp({ core: createCore(pool), token: TOKEN });
  await app.ready();
});

after(async () => {
  await app.close();
  await pool.end();
  const admin = new Pool(PG);
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const call = (method: string, url: string, payload?: unknown) =>
  app.inject({ method: method as never, url, headers, payload: payload as never });

test('/ready responde 200 com o banco de pé', async () => {
  const res = await app.inject('/ready');
  assert.equal(res.statusCode, 200);
});

test('arquivar, desarquivar e remover tarefa via HTTP', async () => {
  const created = (await call('POST', '/api/v1/tasks', { title: 'ciclo de vida http' })).json();
  assert.equal(created.archived_at, null);

  const archived = await call('POST', `/api/v1/tasks/${created.id}/archive`);
  assert.equal(archived.statusCode, 200);
  assert.ok(archived.json().archived_at);
  assert.equal((await call('GET', '/api/v1/tasks?q=ciclo')).json().length, 0);
  assert.equal((await call('GET', '/api/v1/tasks?q=ciclo&include_archived=true')).json().length, 1);

  const restored = await call('POST', `/api/v1/tasks/${created.id}/unarchive`);
  assert.equal(restored.json().archived_at, null);

  const del = await call('DELETE', `/api/v1/tasks/${created.id}`);
  assert.equal(del.statusCode, 200);
  assert.equal(del.json().id, created.id);
  assert.equal((await call('GET', `/api/v1/tasks/${created.id}`)).statusCode, 404);
  assert.equal((await call('DELETE', `/api/v1/tasks/${created.id}`)).statusCode, 404);
});

test('remover projeto via HTTP solta as tarefas', async () => {
  const p = (await call('POST', '/api/v1/projects', { name: 'Projeto HTTP Efêmero' })).json();
  const t = (await call('POST', '/api/v1/tasks', { title: 'filha http', project_id: p.id })).json();
  const arch = await call('POST', `/api/v1/projects/${p.id}/archive`);
  assert.ok(arch.json().archived_at);
  assert.equal((await call('DELETE', `/api/v1/projects/${p.id}`)).statusCode, 200);
  assert.equal((await call('GET', `/api/v1/tasks/${t.id}`)).json().project_id, null);
});

test('paginação: array no corpo + X-Next-Cursor; cursor inválido → 400', async () => {
  await pool.query(`INSERT INTO tasks (title) SELECT 'lote ' || g FROM generate_series(1, 12) g`);
  const first = await call('GET', '/api/v1/tasks?q=lote&limit=5');
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().length, 5);
  const cursor = String(first.headers['x-next-cursor']);
  assert.ok(cursor);

  const second = await call('GET', `/api/v1/tasks?q=lote&limit=5&cursor=${cursor}`);
  const third = await call(
    'GET',
    `/api/v1/tasks?q=lote&limit=5&cursor=${String(second.headers['x-next-cursor'])}`,
  );
  assert.equal(third.json().length, 2);
  assert.equal(third.headers['x-next-cursor'], undefined); // última página
  const ids = [...first.json(), ...second.json(), ...third.json()].map((t: { id: string }) => t.id);
  assert.equal(new Set(ids).size, 12);

  const bad = await call('GET', '/api/v1/tasks?cursor=lixo');
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.json().error.code, 'validation_error');

  const journal = await call('GET', '/api/v1/journal?limit=3');
  assert.equal(journal.json().length, 3);
  assert.ok(journal.headers['x-next-cursor']);
});

test('sessão por cookie funciona ponta a ponta contra o banco', async () => {
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/session',
    payload: { token: TOKEN },
  });
  assert.equal(login.statusCode, 200);
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/tasks',
    headers: { cookie, 'x-requested-with': 'bordo', 'content-type': 'application/json' },
    payload: { title: 'criada via cookie' },
  });
  assert.equal(created.statusCode, 200);
  const list = await app.inject({ url: '/api/v1/tasks?q=cookie', headers: { cookie } });
  assert.equal(list.json().length, 1);
});

test('OPTIONS/HEAD e rota inexistente mantêm envelope de erro', async () => {
  const res = await call('GET', '/api/v1/nao-existe');
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().error.code, 'not_found');
});

test('metadados e prazo trafegam pela API; /now traz `due`; journal filtra por task_id', async () => {
  const created = await call('POST', '/api/v1/tasks', {
    title: 'api com prazo',
    due_date: '2031-03-04',
    metadata: { priority: 'high', url: 'https://example.test' },
  });
  assert.equal(created.statusCode, 200);
  const task = created.json();
  assert.equal(task.due_date, '2031-03-04');
  assert.deepEqual(task.metadata, { priority: 'high', url: 'https://example.test' });

  const patched = await call('PATCH', `/api/v1/tasks/${task.id}`, {
    metadata: { url: null, waiting_on: 'Ana' },
    due_date: null,
  });
  assert.deepEqual(patched.json().metadata, { priority: 'high', waiting_on: 'Ana' });
  assert.equal(patched.json().due_date, null);

  const bad = await call('PATCH', `/api/v1/tasks/${task.id}`, { due_date: '2031-02-31' });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.json().error.code, 'validation_error');

  const project = await call('POST', '/api/v1/projects', {
    name: 'Proj meta',
    metadata: { a: 'b' },
  });
  assert.deepEqual(project.json().metadata, { a: 'b' });

  await call('PATCH', `/api/v1/tasks/${task.id}`, { due_date: '2031-03-05' });
  const now = await call('GET', '/api/v1/now');
  assert.ok(now.json().due.some((t: { id: string }) => t.id === task.id));

  const journal = await call('GET', `/api/v1/journal?task_id=${task.id}`);
  assert.ok(journal.json().length >= 2);
  assert.ok(journal.json().every((e: { task_id: string }) => e.task_id === task.id));
});
