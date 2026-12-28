import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';

import { BordoError, createCore, migrate } from './index';
import type { BordoCore, Event, OriginContext } from './index';

const PG = {
  host: process.env.BORDO_PG_HOST ?? 'localhost',
  port: Number(process.env.BORDO_PG_PORT ?? '5433'),
  user: process.env.BORDO_PG_USER ?? 'bordo',
  password: process.env.BORDO_PG_PASSWORD ?? 'bordo',
  database: process.env.BORDO_PG_DB ?? 'bordo',
};

const MIGRATIONS_DIR = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));

let pool: Pool;
let core: BordoCore;
let dbName: string;

const AGENT: OriginContext = { origin: 'cli', agent: 'codex', host: 'macbook-m2' };

before(async () => {
  dbName = `bordo_test_${process.pid}_${Date.now()}`;
  const admin = new Pool(PG);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  pool = new Pool({ ...PG, database: dbName });
  await migrate(pool, MIGRATIONS_DIR);
  core = createCore(pool);
});

after(async () => {
  if (pool) await pool.end();
  const admin = new Pool(PG);
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

function typesOf(events: Event[]): string[] {
  return events.map((e) => e.type);
}

test('migrations criam tabelas e extensão em base limpa', async () => {
  const { rows } = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
  );
  const tables = rows.map((r) => r.table_name);
  for (const t of ['projects', 'tasks', 'events', 'schema_migrations']) {
    assert.ok(tables.includes(t), `tabela ${t} ausente`);
  }
  const ext = await pool.query<{ extname: string }>(
    `SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'`,
  );
  assert.equal(ext.rows.length, 1);
});

test('cria projeto e tarefa associada, gerando eventos', async () => {
  const p = await core.createProject(
    { name: 'HexMap', category: 'produto', tags: ['ThreeJS', 'mapping'] },
    AGENT,
  );
  assert.equal(p.name, 'HexMap');
  assert.equal(p.status, 'active');
  assert.deepEqual(p.tags, ['threejs', 'mapping']); // normalizadas

  const t = await core.createTask({ title: 'Revisar onboarding', project_id: p.id }, AGENT);
  assert.equal(t.project_id, p.id);
  assert.equal(t.status, 'open');

  const events = await core.journal({ project_id: p.id });
  const types = typesOf(events);
  assert.ok(types.includes('project.created'));
  assert.ok(types.includes('task.created'));
  // origem preservada (A12)
  const created = events.find((e) => e.type === 'task.created')!;
  assert.equal(created.agent, 'codex');
  assert.equal(created.host, 'macbook-m2');
  assert.equal(created.origin, 'cli');
});

test('capture: kind task com hint exato associa ao projeto', async () => {
  const p = await core.createProject({ name: 'Beer Game' });
  const res = await core.capture(
    { text: 'Melhorar o tutorial', kind: 'task', project_hint: 'Beer Game' },
    AGENT,
  );
  assert.equal(res.resolution, 'project_matched');
  assert.equal(res.status, 'captured');
  assert.ok(res.task);
  assert.equal(res.task!.project_id, p.id);
  assert.deepEqual(res.candidates, []);
  assert.ok(typesOf(res.events).includes('capture.received'));
  assert.ok(typesOf(res.events).includes('task.created'));
});

test('capture com project_id inexistente falha sem mutação', async () => {
  const beforeTasks = await core.listTasks();
  const beforeEvents = await core.journal({ limit: 1000 });
  const projectId = '00000000-0000-0000-0000-000000000000';
  await assert.rejects(
    () => core.capture({ text: 'Não criar', kind: 'task', project_id: projectId }, AGENT),
    (err: unknown) => {
      assert.ok(err instanceof BordoError);
      assert.equal((err as BordoError).code, 'project_not_found');
      assert.match((err as BordoError).message, new RegExp(projectId));
      return true;
    },
  );
  assert.equal((await core.listTasks()).length, beforeTasks.length);
  assert.equal((await core.journal({ limit: 1000 })).length, beforeEvents.length);
});

test('capture: kind task sem projeto cria tarefa solta (no_project)', async () => {
  const res = await core.capture({ text: 'Comprar adaptador USB-C', kind: 'task' }, AGENT);
  assert.equal(res.resolution, 'no_project');
  assert.ok(res.task);
  assert.equal(res.task!.project_id, null);

  const loose = await core.listTasks({ unassigned: true });
  assert.ok(loose.some((t) => t.id === res.task!.id));
});

test('capture: ambíguo cria tarefa solta e retorna candidatos (não adivinha)', async () => {
  await core.createProject({ name: 'Clube dos Agentes de Mudança' });
  await core.createProject({ name: 'Clube Arcade' });

  const res = await core.capture(
    { text: 'Organizar a próxima sessão', kind: 'task', project_hint: 'Clube' },
    AGENT,
  );
  assert.equal(res.resolution, 'ambiguous_project');
  assert.equal(res.status, 'captured_loose');
  assert.ok(res.task);
  assert.equal(res.task!.project_id, null); // solta, sem adivinhar
  assert.equal(res.candidates.length, 2);
  const names = res.candidates.map((c) => c.name).sort();
  assert.deepEqual(names, ['Clube Arcade', 'Clube dos Agentes de Mudança']);
  for (const c of res.candidates) assert.ok(c.score > 0);
});

test('capture: kind auto cria tarefa solta com fallback', async () => {
  const res = await core.capture({ text: 'Ligar para o fornecedor' }, AGENT); // kind default auto
  assert.equal(res.resolution, 'auto_fallback');
  assert.ok(res.task);
  assert.equal(res.task!.title, 'Ligar para o fornecedor');
  assert.ok(typesOf(res.events).includes('capture.received'));
});

test('capture: kind log não cria tarefa', async () => {
  const p = await core.createProject({ name: 'Bordo' });
  const res = await core.capture(
    { text: 'Decidimos manter assinatura única, sem tiers.', kind: 'log', project_id: p.id },
    AGENT,
  );
  assert.equal(res.resolution, 'explicit_project');
  assert.equal(res.task, null);
  assert.ok(typesOf(res.events).includes('log.created'));
});

test('capture: kind project cria projeto com o texto como nome', async () => {
  const res = await core.capture({ text: 'Jogo de tabuleiro online', kind: 'project' }, AGENT);
  assert.equal(res.resolution, 'project_created');
  assert.ok(res.project);
  assert.equal(res.project!.name, 'Jogo de tabuleiro online');
});

test('associar/desassociar tarefa gera task.moved; null solta a tarefa', async () => {
  const a = await core.createProject({ name: 'Projeto A' });
  const b = await core.createProject({ name: 'Projeto B' });
  const t = await core.createTask({ title: 'Mover para B', project_id: a.id });

  const moved = await core.updateTask(t.id, { project_id: b.id }, AGENT);
  assert.equal(moved.project_id, b.id);

  const all = await core.journal({ limit: 1000 });
  const moveEvent = all.find((e) => e.type === 'task.moved' && e.task_id === t.id);
  assert.ok(moveEvent, 'esperava evento task.moved');
  assert.deepEqual(moveEvent!.metadata, { from_project_id: a.id, to_project_id: b.id });

  const loose = await core.updateTask(t.id, { project_id: null }, AGENT);
  assert.equal(loose.project_id, null);
  assert.ok((await core.listTasks({ unassigned: true })).some((x) => x.id === t.id));
});

test('completeTask é idempotente e reabrir volta para open', async () => {
  const t = await core.createTask({ title: 'Concluir depois' });

  const done = await core.completeTask(t.id, AGENT);
  assert.equal(done.status, 'completed');

  // idempotente: segunda chamada não gera novo evento nem muda estado
  const again = await core.completeTask(t.id, AGENT);
  assert.equal(again.status, 'completed');
  assert.equal(again.updated_at, done.updated_at);

  const all = await core.journal({ limit: 1000 });
  const completedEvents = all.filter((e) => e.type === 'task.completed' && e.task_id === t.id);
  assert.equal(completedEvents.length, 1);

  // reabrir
  const reopened = await core.updateTask(t.id, { status: 'open' }, AGENT);
  assert.equal(reopened.status, 'open');
  const afterReopen = await core.journal({ limit: 1000 });
  const reopenedEvent = afterReopen.find((e) => e.type === 'task.reopened' && e.task_id === t.id);
  assert.ok(reopenedEvent);
});

test('transição de estado inválida lança BordoError invalid_state', async () => {
  const t = await core.createTask({ title: 'Inválida', status: 'doing' });
  await core.completeTask(t.id);
  await assert.rejects(
    () => core.updateTask(t.id, { status: 'doing' }),
    (err: unknown) => {
      assert.ok(err instanceof BordoError);
      assert.equal((err as BordoError).code, 'invalid_state');
      return true;
    },
  );
});

test('classificação progressiva gera classification.updated sem mudar identidade', async () => {
  const p = await core.createProject({ name: 'Curso' });
  const updated = await core.updateProject(
    p.id,
    { category: 'curso', tags: ['threejs', 'game'] },
    AGENT,
  );
  assert.equal(updated.id, p.id);
  assert.equal(updated.category, 'curso');
  assert.deepEqual(updated.tags, ['threejs', 'game']);

  const all = await core.journal({ limit: 1000 });
  assert.ok(all.some((e) => e.type === 'classification.updated' && e.project_id === p.id));
});

test('busca encontra por nome exato e por pequenas variações (fuzzy)', async () => {
  await core.createProject({ name: 'Roguelike Three.js' });

  const exact = await core.search('roguelike');
  assert.ok(exact.results.some((r) => r.type === 'project' && r.title === 'Roguelike Three.js'));

  const fuzzy = await core.search('roguelyke'); // typo
  assert.ok(
    fuzzy.results.some((r) => r.type === 'project' && r.title === 'Roguelike Three.js'),
    'typo não retornou projeto',
  );

  const partial = await core.search('three.js');
  assert.ok(partial.results.some((r) => r.type === 'project' && r.title === 'Roguelike Three.js'));
});

test('busca multi-termo lexical (A14): "jogo reunião" encontra projeto', async () => {
  const p = await core.createProject({ name: 'Reunião Semanal do Jogo' });
  const res = await core.search('jogo reunião');
  assert.ok(res.results.some((r) => r.type === 'project' && r.id === p.id));
});

test('now monta estado operacional recente', async () => {
  const doing = await core.createTask({ title: 'Em andamento', status: 'doing' });
  const now = await core.now();
  assert.ok(now.doing.some((t) => t.id === doing.id));
  assert.ok(Array.isArray(now.active_projects));
  assert.ok(Array.isArray(now.recent_events));
});

test('listProjects/listTasks suportam filtros q/category/tag', async () => {
  await core.createProject({ name: 'Alpha Produto', category: 'produto', tags: ['web'] });
  await core.createProject({ name: 'Beta Curso', category: 'curso-list', tags: ['threejs-list'] });

  const byQ = await core.listProjects({ q: 'alpha' });
  assert.equal(byQ.length, 1);
  assert.equal(byQ[0]!.name, 'Alpha Produto');

  const byCat = await core.listProjects({ category: 'curso-list' });
  assert.equal(byCat.length, 1);
  assert.equal(byCat[0]!.name, 'Beta Curso');

  const byTag = await core.listProjects({ tag: 'THREEJS-LIST' }); // normalizado
  assert.equal(byTag.length, 1);
  assert.equal(byTag[0]!.name, 'Beta Curso');

  await core.createTask({ title: 'Implementar busca', project_id: null });
  await core.createTask({ title: 'Revisar design' });
  const byQTasks = await core.listTasks({ q: 'busca' });
  assert.equal(byQTasks.length, 1);
  assert.equal(byQTasks[0]!.title, 'Implementar busca');
});

test('context devolve pacote compacto com texto determinístico', async () => {
  await core.createProject({ name: 'HexMap Mobile' });
  const ctx = await core.context('HexMap');
  assert.ok(ctx.projects.length > 0);
  assert.ok(typeof ctx.text === 'string');
  assert.ok(ctx.text.includes('HexMap'));
  assert.ok(ctx.recent_events.length <= 30);
});

test('subtítulo: cria, atualiza, limpa, valida o tamanho e aparece na busca', async () => {
  const created = await core.createProject({
    name: 'Entrada e acesso',
    subtitle: '  Infra do Clube que recebe os membros  ',
    description: 'Situação: oferta ainda não aplicada.',
  });
  assert.equal(created.subtitle, 'Infra do Clube que recebe os membros');

  const semSubtitulo = await core.createProject({ name: 'Sem subtítulo' });
  assert.equal(semSubtitulo.subtitle, null);

  const updated = await core.updateProject(created.id, { subtitle: 'Cobrar e liberar acesso' });
  assert.equal(updated.subtitle, 'Cobrar e liberar acesso');
  assert.equal(updated.description, 'Situação: oferta ainda não aplicada.');

  // Campo ausente preserva; string vazia limpa.
  const untouched = await core.updateProject(created.id, { description: 'Nova situação.' });
  assert.equal(untouched.subtitle, 'Cobrar e liberar acesso');
  const cleared = await core.updateProject(created.id, { subtitle: '   ' });
  assert.equal(cleared.subtitle, null);

  await assert.rejects(
    core.updateProject(created.id, { subtitle: 'x'.repeat(201) }),
    (e: { code?: string }) => e.code === 'validation_error',
  );

  await core.updateProject(created.id, { subtitle: 'Propósito buscável zebrafish' });
  const hits = await core.search('zebrafish');
  assert.ok(
    hits.results.some(
      (r) => r.type === 'project' && r.id === created.id && r.snippet.includes('zebrafish'),
    ),
  );
});
