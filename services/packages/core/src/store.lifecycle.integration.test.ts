/** Integração: arquivamento, remoção, paginação por cursor, busca com escape e readiness. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { BordoError } from './index';
import type { BordoCore } from './index';
import { setupTestDb } from './test-db';
import type { TestDb } from './test-db';

let db: TestDb;
let core: BordoCore;

before(async () => {
  db = await setupTestDb();
  core = db.core;
});
after(async () => {
  await db.teardown();
});

const CTX = { origin: 'test', agent: 'lifecycle', host: 'ci' };

test('ping responde quando o banco está de pé', async () => {
  await core.ping();
});

test('arquivar tarefa: some das listagens/busca/now, é idempotente e reversível', async () => {
  const t = await core.createTask({ title: 'tarefa arquivável zebra' });
  assert.equal(t.archived_at, null);

  const archived = await core.archiveTask(t.id, CTX);
  assert.ok(archived.archived_at);
  const again = await core.archiveTask(t.id, CTX); // idempotente: sem novo evento
  assert.equal(again.archived_at, archived.archived_at);

  assert.equal((await core.listTasks({ q: 'zebra' })).length, 0);
  assert.equal((await core.listTasks({ q: 'zebra', include_archived: true })).length, 1);
  assert.equal((await core.search('zebra', { types: ['task'] })).results.length, 0);
  assert.equal(
    (await core.search('zebra', { types: ['task'], include_archived: true })).results.length,
    1,
  );
  assert.equal(
    (await core.now()).recent_open.some((x) => x.id === t.id),
    false,
  );
  assert.equal((await core.getTask(t.id))?.id, t.id); // leitura direta continua funcionando

  const restored = await core.unarchiveTask(t.id, CTX);
  assert.equal(restored.archived_at, null);
  assert.equal((await core.listTasks({ q: 'zebra' })).length, 1);

  const journal = await core.journal({ limit: 500 });
  const types = journal.filter((e) => e.task_id === t.id).map((e) => e.type);
  assert.equal(types.filter((x) => x === 'task.archived').length, 1);
  assert.equal(types.filter((x) => x === 'task.unarchived').length, 1);
});

test('projeto arquivado sai da resolução de captura e das listagens', async () => {
  const p = await core.createProject({ name: 'Projeto Girafa Arquivável' });
  await core.archiveProject(p.id, CTX);
  assert.equal((await core.listProjects({ q: 'Girafa' })).length, 0);
  assert.equal((await core.listProjects({ q: 'Girafa', include_archived: true })).length, 1);
  const cap = await core.capture({ text: 'anotar algo do Projeto Girafa Arquivável' });
  assert.equal(cap.task?.project_id, null); // não associa a projeto arquivado
  await core.unarchiveProject(p.id, CTX);
  const cap2 = await core.capture({ text: 'anotar algo do Projeto Girafa Arquivável' });
  assert.equal(cap2.task?.project_id, p.id);
});

test('remover tarefa preserva o histórico com o id em metadata', async () => {
  const t = await core.createTask({ title: 'tarefa descartável' });
  await core.completeTask(t.id);
  const removed = await core.deleteTask(t.id, CTX);
  assert.equal(removed.id, t.id);
  assert.equal(await core.getTask(t.id), null);
  await assert.rejects(
    core.deleteTask(t.id),
    (e: unknown) => e instanceof BordoError && e.code === 'not_found',
  );
  const events = await core.journal({ limit: 500 });
  const del = events.find((e) => e.type === 'task.deleted' && e.metadata.task_id === t.id);
  assert.ok(del);
  assert.equal(del?.text, 'tarefa descartável');
  // eventos antigos da tarefa continuam, agora sem vínculo (FK SET NULL)
  assert.ok(events.some((e) => e.type === 'task.created' && e.text === 'tarefa descartável'));
});

test('remover projeto solta as tarefas e registra project.deleted', async () => {
  const p = await core.createProject({ name: 'Projeto Efêmero' });
  const t = await core.createTask({ title: 'filha do efêmero', project_id: p.id });
  await core.deleteProject(p.id, CTX);
  assert.equal(await core.getProject(p.id), null);
  assert.equal((await core.getTask(t.id))?.project_id, null);
  const del = (await core.journal({ limit: 500 })).find(
    (e) => e.type === 'project.deleted' && e.metadata.project_id === p.id,
  );
  assert.equal(del?.metadata.tasks_detached, 1);
});

test('paginação por cursor percorre tudo sem repetir nem perder (inclui empates de timestamp)', async () => {
  // 25 tarefas criadas na mesma transação-lógica: timestamps próximos/iguais.
  await db.pool.query(
    `INSERT INTO tasks (title, updated_at)
     SELECT 'paginada ' || g, '2026-01-01T00:00:00Z' FROM generate_series(1, 25) g`,
  );
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page: { items: { id: string; title: string }[]; next_cursor: string | null } =
      await core.listTasksPage({ q: 'paginada', limit: 10, cursor });
    assert.ok(page.items.length <= 10);
    seen.push(...page.items.map((t) => t.id));
    cursor = page.next_cursor;
    pages += 1;
  } while (cursor);
  assert.equal(pages, 3);
  assert.equal(seen.length, 25);
  assert.equal(new Set(seen).size, 25);

  await assert.rejects(
    core.listTasksPage({ cursor: 'lixo' }),
    (e: unknown) => e instanceof BordoError && e.code === 'validation_error',
  );
});

test('journalPage pagina eventos em ordem decrescente', async () => {
  for (let i = 0; i < 7; i += 1) await core.logEvent({ text: `evento paginado ${i}` });
  const first = await core.journalPage({ limit: 5 });
  assert.equal(first.items.length, 5);
  assert.ok(first.next_cursor);
  const second = await core.journalPage({ limit: 5, cursor: first.next_cursor });
  const ids = new Set(first.items.map((e) => e.id));
  assert.ok(second.items.every((e) => !ids.has(e.id)));
  const times = [...first.items, ...second.items].map((e) => e.created_at);
  assert.deepEqual(times, [...times].sort().reverse());
});

test('busca/filtros tratam % e _ como texto literal (sem curinga)', async () => {
  await core.createTask({ title: 'meta de 50% do trimestre' });
  await core.createTask({ title: 'meta de 5000 do trimestre' });
  const hits = await core.listTasks({ q: '50%' });
  assert.deepEqual(
    hits.map((t) => t.title),
    ['meta de 50% do trimestre'],
  );
  const underscore = await core.listTasks({ q: 'a_c' });
  assert.equal(underscore.length, 0); // `_` não pode casar qualquer caractere
  const s = await core.search('50%', { types: ['task'] });
  assert.ok(s.results.some((r) => r.title.includes('50%')));
});

test('metadados e prazo: definem, mesclam, removem com null e geram evento', async () => {
  const p = await core.createProject({ name: 'Projeto meta', metadata: { client: 'Acme' } });
  assert.deepEqual(p.metadata, { client: 'Acme' });
  const p2 = await core.updateProject(p.id, { metadata: { repo: 'x/y', client: null } }, CTX);
  assert.deepEqual(p2.metadata, { repo: 'x/y' });

  const t = await core.createTask({
    title: 'tarefa com prazo',
    due_date: '2026-10-05',
    metadata: { priority: 'high' },
  });
  assert.equal(t.due_date, '2026-10-05'); // sem deslocar por fuso
  assert.equal(t.completed_at, null);
  const t2 = await core.updateTask(t.id, { metadata: { waiting_on: 'Ana' }, due_date: null }, CTX);
  assert.deepEqual(t2.metadata, { priority: 'high', waiting_on: 'Ana' });
  assert.equal(t2.due_date, null);

  const journal = await core.journal({ task_id: t.id });
  assert.ok(journal.some((e) => e.type === 'task.updated'));
  assert.ok(journal.every((e) => e.task_id === t.id));

  await assert.rejects(core.createTask({ title: 'x', due_date: '2026-02-30' }), BordoError);
  await assert.rejects(core.updateTask(t.id, { metadata: [] as never }), BordoError);
});

test('completed_at: preenchido ao concluir e limpo ao reabrir', async () => {
  const t = await core.createTask({ title: 'ciclo de conclusão' });
  const done = await core.completeTask(t.id, CTX);
  assert.ok(done.completed_at);
  const reopened = await core.updateTask(t.id, { status: 'open' }, CTX);
  assert.equal(reopened.completed_at, null);
  const viaPatch = await core.updateTask(t.id, { status: 'completed' }, CTX);
  assert.ok(viaPatch.completed_at);
  const born = await core.createTask({ title: 'já nasce concluída', status: 'completed' });
  assert.ok(born.completed_at);
});

test('now().due lista só pendentes com prazo, da data mais antiga para a mais nova', async () => {
  const late = await core.createTask({ title: 'due tardia', due_date: '2031-01-02' });
  const early = await core.createTask({ title: 'due cedo', due_date: '2031-01-01' });
  const done = await core.createTask({ title: 'due concluída', due_date: '2030-12-31' });
  await core.completeTask(done.id);
  const { due } = await core.now();
  const ids = due.map((t) => t.id);
  assert.ok(!ids.includes(done.id));
  assert.ok(ids.indexOf(early.id) < ids.indexOf(late.id));
});
