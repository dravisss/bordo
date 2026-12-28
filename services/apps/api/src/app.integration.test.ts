/**
 * Testes de integração da API contra Postgres real (base descartável).
 * Execução: pnpm --filter @bordo/api test:integration
 * Usa `BORDO_PG_PORT` (default 5433) e sobe/derruba um banco temporário.
 */

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';

import { createCore, migrate } from '@bordo/core';
import type { BordoCore } from '@bordo/core';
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
const TOKEN = 'test-secret-token';

let pool: Pool;
let core: BordoCore;
let app: FastifyInstance;
let dbName: string;

before(async () => {
  dbName = `bordo_api_test_${process.pid}_${Date.now()}`;
  const admin = new Pool(PG);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  pool = new Pool({ ...PG, database: dbName });
  await migrate(pool, MIGRATIONS_DIR);
  core = createCore(pool);
  app = buildApp({ core, token: TOKEN, logger: false });
  await app.ready();
});

after(async () => {
  if (app) await app.close();
  if (pool) await pool.end();
  const admin = new Pool(PG);
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

interface InjectOpts {
  token?: string | null;
  origin?: Record<string, string>;
  payload?: unknown;
}

function auth(
  token: string | null = TOKEN,
  origin: Record<string, string> = {},
): Record<string, string> {
  const headers: Record<string, string> = { ...origin };
  if (token !== null) headers.authorization = `Bearer ${token}`;
  return headers;
}

function inject(method: string, url: string, opts: InjectOpts = {}) {
  const headers = auth(opts.token, opts.origin);
  return app.inject({
    method: method as never,
    url,
    headers,
    payload: opts.payload as never,
  });
}

// ---- auth e health ----

test('GET /health responde sem auth com status ok + version', async () => {
  const res = await inject('GET', '/health', { token: null });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, 'ok');
  assert.equal(typeof body.version, 'string');
});

test('sem token → 401 unauthorized com envelope; com token inválido idem', async () => {
  const noToken = await inject('GET', '/api/v1/projects', { token: null });
  assert.equal(noToken.statusCode, 401);
  assert.equal(noToken.json().error.code, 'unauthorized');

  const bad = await inject('GET', '/api/v1/projects', { token: 'wrong' });
  assert.equal(bad.statusCode, 401);
  assert.equal(bad.json().error.code, 'unauthorized');

  const ok = await inject('GET', '/api/v1/projects');
  assert.equal(ok.statusCode, 200);
});

test('401 com token inválido não altera dados', async () => {
  const before = (await inject('GET', '/api/v1/projects')).json();
  assert.deepEqual(before, []);

  const res = await inject('POST', '/api/v1/projects', {
    token: 'wrong',
    payload: { name: 'Não deveria existir' },
  });
  assert.equal(res.statusCode, 401);

  const afterList = (await inject('GET', '/api/v1/projects')).json();
  assert.deepEqual(afterList, []);
});

// ---- projects CRUD ----

test('CRUD de projeto: criar, obter, listar, filtrar, atualizar', async () => {
  const created = await inject('POST', '/api/v1/projects', {
    payload: {
      name: 'HexMap',
      description: 'Mapa hex',
      category: 'produto',
      tags: ['ThreeJS', 'Mapping'],
    },
    origin: { 'x-bordo-agent': 'codex', 'x-bordo-host': 'macbook-m2', 'x-bordo-origin': 'cli' },
  });
  assert.equal(created.statusCode, 200);
  const project = created.json();
  assert.equal(project.name, 'HexMap');
  assert.equal(project.status, 'active');
  assert.deepEqual(project.tags, ['threejs', 'mapping']); // normalizadas

  const got = await inject('GET', `/api/v1/projects/${project.id}`);
  assert.equal(got.statusCode, 200);
  assert.equal(got.json().id, project.id);

  // filtro por status + q
  const listed = await inject('GET', '/api/v1/projects?status=active&q=hex');
  assert.ok(listed.json().some((p: { id: string }) => p.id === project.id));

  // filtro por category/tag
  const byCat = await inject('GET', '/api/v1/projects?category=produto');
  assert.ok(byCat.json().some((p: { id: string }) => p.id === project.id));
  const byTag = await inject('GET', '/api/v1/projects?tag=mapping');
  assert.ok(byTag.json().some((p: { id: string }) => p.id === project.id));

  const patched = await inject('PATCH', `/api/v1/projects/${project.id}`, {
    payload: { status: 'paused' },
  });
  assert.equal(patched.json().status, 'paused');
});

test('projeto inexistente → 404 not_found; id inválido → 400 validation_error', async () => {
  const notFound = await inject('GET', '/api/v1/projects/00000000-0000-4000-8000-000000000000');
  assert.equal(notFound.statusCode, 404);
  assert.equal(notFound.json().error.code, 'not_found');

  const invalid = await inject('GET', '/api/v1/projects/not-a-uuid');
  assert.equal(invalid.statusCode, 400);
  assert.equal(invalid.json().error.code, 'validation_error');
});

// ---- tasks ----

test('criar tarefa associada, mover e desassociar (task.moved)', async () => {
  const a = (await inject('POST', '/api/v1/projects', { payload: { name: 'Projeto A' } })).json();
  const b = (await inject('POST', '/api/v1/projects', { payload: { name: 'Projeto B' } })).json();

  const task = (
    await inject('POST', '/api/v1/tasks', { payload: { title: 'Mover para B', project_id: a.id } })
  ).json();
  assert.equal(task.project_id, a.id);

  const moved = await inject('PATCH', `/api/v1/tasks/${task.id}`, {
    payload: { project_id: b.id },
  });
  assert.equal(moved.json().project_id, b.id);

  // desassociar → null → aparece em Soltas
  const loose = await inject('PATCH', `/api/v1/tasks/${task.id}`, {
    payload: { project_id: null },
  });
  assert.equal(loose.json().project_id, null);

  const unassigned = await inject('GET', '/api/v1/tasks?unassigned=true');
  assert.ok(unassigned.json().some((t: { id: string }) => t.id === task.id));

  // evento task.moved persistido no journal
  const journal = await inject('GET', '/api/v1/journal?limit=1000');
  const moveEvent = journal
    .json()
    .find(
      (e: { type: string; task_id: string }) => e.type === 'task.moved' && e.task_id === task.id,
    );
  assert.ok(moveEvent, 'esperava evento task.moved');
});

test('complete é idempotente; reabrir via status open', async () => {
  const task = (
    await inject('POST', '/api/v1/tasks', { payload: { title: 'Concluir depois' } })
  ).json();

  const done = await inject('POST', `/api/v1/tasks/${task.id}/complete`);
  assert.equal(done.statusCode, 200);
  assert.equal(done.json().status, 'completed');

  const again = await inject('POST', `/api/v1/tasks/${task.id}/complete`);
  assert.equal(again.statusCode, 200);
  assert.equal(again.json().status, 'completed');
  assert.equal(again.json().updated_at, done.json().updated_at);

  const journal = await inject('GET', '/api/v1/journal?limit=1000');
  const completed = journal
    .json()
    .filter(
      (e: { type: string; task_id: string }) =>
        e.type === 'task.completed' && e.task_id === task.id,
    );
  assert.equal(completed.length, 1); // idempotente

  const reopened = await inject('PATCH', `/api/v1/tasks/${task.id}`, {
    payload: { status: 'open' },
  });
  assert.equal(reopened.json().status, 'open');
});

test('transição inválida → 422 invalid_state', async () => {
  const task = (
    await inject('POST', '/api/v1/tasks', { payload: { title: 'Inválida', status: 'doing' } })
  ).json();
  await inject('POST', `/api/v1/tasks/${task.id}/complete`);
  const res = await inject('PATCH', `/api/v1/tasks/${task.id}`, { payload: { status: 'doing' } });
  assert.equal(res.statusCode, 422);
  assert.equal(res.json().error.code, 'invalid_state');
});

// ---- capture (4 kinds + ambiguidade) ----

test('capture: kind task com hint claro associa ao projeto (captured)', async () => {
  const p = (await inject('POST', '/api/v1/projects', { payload: { name: 'Beer Game' } })).json();
  const res = await inject('POST', '/api/v1/capture', {
    payload: { text: 'Melhorar o tutorial', kind: 'task', project_hint: 'Beer Game' },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, 'captured');
  assert.equal(body.resolution, 'project_matched');
  assert.equal(body.task.project_id, p.id);
  assert.deepEqual(body.candidates, []);
});

test('capture: kind task ambíguo → captured_loose com candidatos', async () => {
  await inject('POST', '/api/v1/projects', { payload: { name: 'Clube dos Agentes de Mudança' } });
  await inject('POST', '/api/v1/projects', { payload: { name: 'Clube Arcade' } });

  const res = await inject('POST', '/api/v1/capture', {
    payload: { text: 'Organizar a próxima sessão do clube', kind: 'task', project_hint: 'Clube' },
  });
  const body = res.json();
  assert.equal(body.status, 'captured_loose');
  assert.equal(body.resolution, 'ambiguous_project');
  assert.equal(body.task.project_id, null);
  assert.ok(body.candidates.length >= 2);
  assert.ok(body.candidates.every((c: { name: string; score: number }) => c.score > 0));
});

test('capture: kind task sem projeto → no_project (tarefa solta)', async () => {
  const res = await inject('POST', '/api/v1/capture', {
    payload: { text: 'Comprar adaptador USB-C', kind: 'task' },
  });
  const body = res.json();
  assert.equal(body.resolution, 'no_project');
  assert.equal(body.task.project_id, null);
});

test('capture: kind log não cria tarefa (log_only)', async () => {
  const res = await inject('POST', '/api/v1/capture', {
    payload: { text: 'Decidimos manter assinatura única, sem tiers.', kind: 'log' },
  });
  const body = res.json();
  assert.equal(body.task, null);
  assert.equal(body.resolution, 'log_only');
});

test('capture: kind project cria projeto com o texto como nome', async () => {
  const res = await inject('POST', '/api/v1/capture', {
    payload: { text: 'Jogo de tabuleiro online', kind: 'project' },
  });
  const body = res.json();
  assert.equal(body.resolution, 'project_created');
  assert.equal(body.project.name, 'Jogo de tabuleiro online');
});

test('capture: kind auto (default) → auto_fallback com tarefa solta', async () => {
  const res = await inject('POST', '/api/v1/capture', {
    payload: { text: 'Ligar para o fornecedor' },
  });
  const body = res.json();
  assert.equal(body.resolution, 'auto_fallback');
  assert.equal(body.task.title, 'Ligar para o fornecedor');
});

// ---- queries ----

test('search retorna resultados com score e tipos', async () => {
  await inject('POST', '/api/v1/projects', { payload: { name: 'Roguelike Three.js' } });
  const res = await inject('GET', '/api/v1/search?q=roguelyke&types=project,task,event');
  const body = res.json();
  assert.equal(body.query, 'roguelyke');
  assert.ok(
    body.results.some(
      (r: { type: string; title: string }) =>
        r.type === 'project' && r.title === 'Roguelike Three.js',
    ),
  );
});

test('journal filtra por project_id e ordena mais recente primeiro', async () => {
  const p = (
    await inject('POST', '/api/v1/projects', { payload: { name: 'Diário Teste' } })
  ).json();
  await inject('POST', '/api/v1/capture', {
    payload: { text: 'Registro do diário', kind: 'log', project_id: p.id },
  });
  const res = await inject('GET', `/api/v1/journal?project_id=${p.id}&limit=10`);
  assert.equal(res.statusCode, 200);
  assert.ok(res.json().length > 0);
  assert.ok(res.json().every((e: { project_id: string }) => e.project_id === p.id));
});

test('now monta estado operacional', async () => {
  const doing = (
    await inject('POST', '/api/v1/tasks', { payload: { title: 'Em andamento', status: 'doing' } })
  ).json();
  const res = await inject('GET', '/api/v1/now');
  const body = res.json();
  assert.ok(body.doing.some((t: { id: string }) => t.id === doing.id));
  assert.ok(Array.isArray(body.recent_open));
  assert.ok(Array.isArray(body.loose));
  assert.ok(Array.isArray(body.active_projects));
});

test('context devolve pacote compacto com texto determinístico', async () => {
  await inject('POST', '/api/v1/projects', { payload: { name: 'HexMap Mobile' } });
  const res = await inject('GET', '/api/v1/context?q=HexMap&max_items=10');
  const body = res.json();
  assert.equal(body.query, 'HexMap');
  assert.ok(body.projects.some((p: { name: string }) => p.name === 'HexMap Mobile'));
  assert.ok(typeof body.text === 'string');
  assert.ok(body.text.includes('HexMap'));
});

test('contexto de projeto (GET /projects/:id/context) retorna resumo', async () => {
  const p = (await inject('POST', '/api/v1/projects', { payload: { name: 'Ctx Projeto' } })).json();
  await inject('POST', '/api/v1/tasks', { payload: { title: 'Tarefa ctx', project_id: p.id } });
  const res = await inject('GET', `/api/v1/projects/${p.id}/context?max_items=5`);
  const body = res.json();
  assert.equal(body.project.id, p.id);
  assert.equal(body.summary.open_tasks, 1);
});

// ---- eventos e origem ----

test('POST /events registra evento com origem preservada (A12)', async () => {
  const p = (await inject('POST', '/api/v1/projects', { payload: { name: 'Eventos' } })).json();
  const res = await inject('POST', '/api/v1/events', {
    payload: { text: 'Decisão registrada', type: 'log.created', project_id: p.id, metadata: {} },
    origin: { 'x-bordo-agent': 'codex', 'x-bordo-host': 'macbook-m2', 'x-bordo-origin': 'cli' },
  });
  assert.equal(res.statusCode, 200);
  const event = res.json();
  assert.equal(event.agent, 'codex');
  assert.equal(event.host, 'macbook-m2');
  assert.equal(event.origin, 'cli');
});

test('capture com projeto inexistente → 404 project_not_found sem mutação', async () => {
  const beforeTasks = (await inject('GET', '/api/v1/tasks?limit=100')).json();
  const beforeJournal = (await inject('GET', '/api/v1/journal?limit=100')).json();
  const projectId = '00000000-0000-0000-0000-000000000000';
  const res = await inject('POST', '/api/v1/capture', {
    payload: { text: 'Não criar', kind: 'task', project_id: projectId },
  });
  assert.equal(res.statusCode, 404);
  const body = res.json();
  assert.equal(body.error.code, 'project_not_found');
  assert.match(body.error.message, new RegExp(projectId));
  assert.equal((await inject('GET', '/api/v1/tasks?limit=100')).json().length, beforeTasks.length);
  assert.equal(
    (await inject('GET', '/api/v1/journal?limit=100')).json().length,
    beforeJournal.length,
  );
});

test('captura sem text → 400 validation_error', async () => {
  const res = await inject('POST', '/api/v1/capture', { payload: { kind: 'task' } });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().error.code, 'validation_error');
});

test('graph expõe projetos, tarefas, sinais e arestas derivadas sobre dados reais', async () => {
  const mk = async (name: string, tags: string[]) =>
    (await inject('POST', '/api/v1/projects', { payload: { name, tags } })).json();
  const a = await mk('Atlas A', ['grafo-teste', 'mapa-teste']);
  const b = await mk('Atlas B', ['grafo-teste', 'mapa-teste']);
  await inject('POST', '/api/v1/tasks', {
    payload: { title: 'Atrasada do Atlas', project_id: a.id, due_date: '2000-01-01' },
  });
  const res = await inject('GET', '/api/v1/graph');
  assert.equal(res.statusCode, 200);
  const g = res.json();
  const na = g.nodes.find((n: { id: string }) => n.id === a.id);
  assert.equal(na.type, 'project');
  assert.equal(na.signals.late, 1);
  const edge = g.edges.find(
    (e: { source: string; target: string }) =>
      [e.source, e.target].includes(a.id) && [e.source, e.target].includes(b.id),
  );
  assert.equal(edge.origin, 'derived');
  assert.deepEqual(edge.kinds, ['shares_tags']);

  const near = (await inject('GET', `/api/v1/graph?root=${a.id}&depth=1&tasks=none`)).json();
  assert.ok(near.nodes.some((n: { id: string }) => n.id === b.id));
  assert.equal(near.meta.task_scope, 'none');
});

test('relações, constelações, tempo e atividade de ponta a ponta', async () => {
  const mk = async (name: string, tags: string[]) =>
    (await inject('POST', '/api/v1/projects', { payload: { name, tags } })).json();
  const a = await mk('Rel A', ['api-rel-x']);
  const b = await mk('Rel B', ['api-rel-x']);

  const created = (
    await inject('POST', '/api/v1/relations', {
      payload: {
        source_id: a.id,
        target_id: b.id,
        relation_type: 'originated_from',
        metadata: { evidence: ['nota 1'] },
      },
    })
  ).json();
  assert.equal(created.state, 'declared');
  const listed = (await inject('GET', `/api/v1/relations?entity_id=${a.id}`)).json();
  assert.equal(listed.length, 1);

  const graph = (await inject('GET', '/api/v1/graph')).json();
  const edge = graph.edges.find(
    (e: { relation_id: string | null }) => e.relation_id === created.id,
  );
  assert.equal(edge.origin, 'declared');
  assert.deepEqual(edge.evidence, ['nota 1']);

  const rejected = (
    await inject('PATCH', `/api/v1/relations/${created.id}`, { payload: { state: 'rejected' } })
  ).json();
  assert.equal(rejected.state, 'rejected');
  assert.equal((await inject('DELETE', `/api/v1/relations/${created.id}`)).statusCode, 200);
  assert.equal((await inject('DELETE', `/api/v1/relations/${created.id}`)).statusCode, 404);

  const c = (
    await inject('POST', '/api/v1/constellations', { payload: { tag: 'api-rel-x', name: 'Rel X' } })
  ).json();
  assert.equal(c.name, 'Rel X');
  const g2 = (await inject('GET', '/api/v1/graph')).json();
  assert.equal(
    g2.constellations.find((k: { tag: string }) => k.tag === 'api-rel-x').state,
    'declared',
  );
  assert.equal(
    (await inject('DELETE', '/api/v1/constellations/api-rel-x')).json().tag,
    'api-rel-x',
  );
  assert.equal((await inject('DELETE', '/api/v1/constellations/api-rel-x')).json(), null);

  const past = await inject('GET', '/api/v1/graph?at=2000-01-01');
  assert.equal(past.statusCode, 200);
  assert.equal(past.json().nodes.length, 0, 'em 2000 nada existia');
  assert.equal((await inject('GET', '/api/v1/graph?at=ontem')).statusCode, 400);

  const act = (await inject('GET', `/api/v1/graph/activity?entity_id=${a.id}`)).json();
  assert.ok(act.buckets.reduce((s: number, x: { mine: number }) => s + x.mine, 0) >= 1);
  assert.equal((await inject('GET', '/api/v1/graph/activity?from=nao')).statusCode, 400);
  const lanes = (await inject('GET', '/api/v1/graph/lanes')).json();
  assert.ok(Array.isArray(lanes.lanes));
});
