import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { BordoError } from './index';
import { setupTestDb } from './test-db';
import type { TestDb } from './test-db';

let db: TestDb;
before(async () => {
  db = await setupTestDb();
});
after(async () => {
  await db.teardown();
});

const AGENT = { origin: 'cli', agent: 'codex', host: 'mac' };

test('cronologia: observação precede cadastro sem reescrever registros ou antecipar tarefas', async () => {
  const p = await db.core.createProject({ name: 'Projeto recuperado' });
  const task = await db.core.createTask({ title: 'Tarefa cadastrada depois', project_id: p.id });
  const note = await db.core.logEvent({
    project_id: p.id,
    type: 'historical.note',
    text: 'Observado antes',
    metadata: { observed_date: '2025-09-09', source: 'Computer History preservado' },
  });
  const later = await db.core.logEvent({
    project_id: p.id,
    type: 'historical.note',
    text: 'Outra observação',
    metadata: { observed_at: '2025-09-10T18:00:00Z', observed_date: '2025-09-10' },
  });
  const invalid = await db.core.logEvent({
    project_id: p.id,
    type: 'historical.note',
    text: 'Data inválida',
    metadata: { observed_date: '2025-02-30', observed_at: '2025-02-30T12:00:00Z' },
  });
  const ordinary = await db.core.logEvent({
    project_id: p.id,
    text: 'Registro comum',
    metadata: { observed_date: '1900-01-01' },
  });
  const activity = await db.core.activity({ entity_id: p.id });
  assert.equal(activity.domain.start, '2025-09-09T15:00:00.000Z');
  assert.equal(activity.coverage.observed_from, activity.domain.start);
  assert.equal(activity.buckets[0]!.mine, 2);
  const past = await db.core.graph({ at: '2025-09-09' });
  assert.ok(past.nodes.some((n) => n.id === p.id));
  assert.ok(!past.nodes.some((n) => n.id === task.id));
  assert.equal(past.nodes.find((n) => n.id === p.id)!.created_at, p.created_at);
  assert.equal(past.nodes.find((n) => n.id === p.id)!.first_observed_at, activity.domain.start);
  assert.equal(past.meta.approximate, true);
  assert.equal(past.meta.today, '2025-09-09');
  assert.ok(!(await db.core.graph({ at: '2025-09-08' })).nodes.some((n) => n.id === p.id));
  const marks = (await db.core.lanes({ from: '2025-09-01', to: '2025-09-30' })).lanes.find(
    (l) => l.project_id === p.id,
  )!.marks;
  assert.equal(marks[0]!.k, 'observed');
  assert.equal(marks[0]!.recorded_at, note.created_at);
  assert.equal(marks[0]!.source, 'Computer History preservado');
  assert.deepEqual(
    (
      await db.core.journal({
        project_id: p.id,
        to: '2025-09-09T23:59:59Z',
        time_basis: 'observed',
      })
    ).map((e) => e.id),
    [note.id],
  );
  assert.equal((await db.core.journal({ project_id: p.id, to: '2025-09-09T23:59:59Z' })).length, 0);
  const page = await db.core.journalPage({
    project_id: p.id,
    time_basis: 'observed',
    to: '2025-09-30',
    limit: 1,
  });
  assert.equal(page.items[0]!.id, later.id);
  const next = await db.core.journalPage({
    project_id: p.id,
    time_basis: 'observed',
    to: '2025-09-30',
    limit: 1,
    cursor: page.next_cursor,
  });
  assert.equal(next.items[0]!.id, note.id);
  const today = await db.core.journal({
    project_id: p.id,
    time_basis: 'observed',
    from: new Date(Date.now() - 60_000).toISOString(),
  });
  assert.ok(today.some((e) => e.id === invalid.id) && today.some((e) => e.id === ordinary.id));
  await db.core.deleteProject(p.id);
});

test('migration 0009 cria relations, constellations e atlas_positions', async () => {
  const { rows } = await db.pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public'`,
  );
  const t = rows.map((r) => r.table_name);
  for (const name of ['relations', 'constellations', 'atlas_positions'])
    assert.ok(t.includes(name), name);
});

test('relação: cria, é idempotente, valida extremos e gera eventos', async () => {
  const a = await db.core.createProject({ name: 'Bordo' });
  const b = await db.core.createProject({ name: 'OrgAgents' });
  const r = await db.core.createRelation(
    {
      source_id: a.id,
      target_id: b.id,
      relation_type: 'Originated From',
      metadata: { evidence: ['3 decisões'] },
    },
    AGENT,
  );
  assert.equal(r.relation_type, 'originated_from');
  assert.equal(r.origin, 'agent');
  assert.equal(r.source_type, 'project');
  // idempotente: mesma relação sem mudança não duplica nem gera novo evento
  const again = await db.core.createRelation({
    source_id: a.id,
    target_id: b.id,
    relation_type: 'originated_from',
  });
  assert.equal(again.id, r.id);
  const evs = (await db.core.journal({ project_id: a.id })).filter((e) =>
    e.type.startsWith('relation.'),
  );
  assert.deepEqual(
    evs.map((e) => e.type),
    ['relation.created'],
  );
  assert.equal(evs[0]!.agent, 'codex');

  await assert.rejects(
    db.core.createRelation({ source_id: a.id, target_id: a.id, relation_type: 'uses' }),
    (e: unknown) => e instanceof BordoError && e.code === 'validation_error',
  );
  await assert.rejects(
    db.core.createRelation({
      source_id: a.id,
      target_id: '00000000-0000-4000-8000-00000000dead',
      relation_type: 'uses',
    }),
    (e: unknown) => e instanceof BordoError && e.code === 'not_found',
  );
  await assert.rejects(
    db.core.createRelation({ source_id: a.id, target_id: b.id, relation_type: 'Tipo Inválido!' }),
    (e: unknown) => e instanceof BordoError && e.code === 'validation_error',
  );
});

test('relação entre tarefas (blocks) e rejeição de sinal derivado', async () => {
  const p = await db.core.createProject({ name: 'MCP' });
  const t1 = await db.core.createTask({ title: 'Auth', project_id: p.id });
  const t2 = await db.core.createTask({ title: 'Implementar MCP', project_id: p.id });
  const r = await db.core.createRelation({
    source_id: t1.id,
    target_id: t2.id,
    relation_type: 'blocks',
  });
  assert.deepEqual([r.source_type, r.target_type], ['task', 'task']);
  const upd = await db.core.updateRelation(r.id, { state: 'rejected' });
  assert.equal(upd.state, 'rejected');
  const evs = (await db.core.journal({ task_id: t1.id })).map((e) => e.type);
  assert.ok(evs.includes('relation.created') && evs.includes('relation.updated'));
  assert.equal((await db.core.listRelations({ entity_id: t2.id })).length, 1);
  assert.equal((await db.core.listRelations({ state: 'declared', entity_id: t2.id })).length, 0);
  const del = await db.core.deleteRelation(r.id);
  assert.equal(del.id, r.id);
  assert.equal(await db.core.getRelation(r.id), null);
  await assert.rejects(
    db.core.deleteRelation(r.id),
    (e: unknown) => e instanceof BordoError && e.code === 'not_found',
  );
});

test('apagar projeto ou tarefa remove suas relações', async () => {
  const a = await db.core.createProject({ name: 'A' });
  const b = await db.core.createProject({ name: 'B' });
  const t = await db.core.createTask({ title: 'T', project_id: a.id });
  await db.core.createRelation({ source_id: a.id, target_id: b.id, relation_type: 'uses' });
  await db.core.createRelation({ source_id: t.id, target_id: b.id, relation_type: 'references' });
  await db.core.deleteTask(t.id);
  assert.equal((await db.core.listRelations({ entity_id: b.id })).length, 1);
  await db.core.deleteProject(a.id);
  assert.equal((await db.core.listRelations({ entity_id: b.id })).length, 0);
});

test('eventos de update guardam de/para de status e prazo (base do ?at=)', async () => {
  const p = await db.core.createProject({ name: 'Hist' });
  const t = await db.core.createTask({ title: 'T', project_id: p.id, due_date: '2026-10-05' });
  await db.core.updateTask(t.id, { status: 'doing' });
  await db.core.updateTask(t.id, { due_date: '2026-10-09' });
  await db.core.completeTask(t.id);
  await db.core.updateProject(p.id, { status: 'paused' });
  const te = await db.core.journal({ task_id: t.id });
  const byType = (type: string) => te.filter((e) => e.type === type).map((e) => e.metadata);
  const updated = byType('task.updated');
  assert.deepEqual(
    updated.map((m) => m.status ?? null),
    [null, { from: 'open', to: 'doing' }],
  ); // diário: mais recente primeiro
  assert.deepEqual(updated.find((m) => m.due_date)?.due_date, {
    from: '2026-10-05',
    to: '2026-10-09',
  });
  assert.deepEqual(byType('task.completed')[0]!.status, { from: 'doing', to: 'completed' });
  const pe = (await db.core.journal({ project_id: p.id })).find(
    (e) => e.type === 'project.updated',
  );
  assert.deepEqual(pe!.metadata.status, { from: 'active', to: 'paused' });
});

test('constelação: declarar, rejeitar e idempotência', async () => {
  const c = await db.core.setConstellation({ tag: ' Jogos ', name: 'Jogos como laboratório' });
  assert.deepEqual([c.tag, c.name, c.state], ['jogos', 'Jogos como laboratório', 'declared']);
  const same = await db.core.setConstellation({ tag: 'jogos', name: 'Jogos como laboratório' });
  assert.equal(same.updated_at, c.updated_at);
  const rej = await db.core.setConstellation({ tag: 'jogos', state: 'rejected' });
  assert.deepEqual([rej.state, rej.name], ['rejected', 'Jogos como laboratório']);
  assert.equal((await db.core.listConstellations()).length, 1);
  const evs = (await db.core.journal()).filter((e) => e.type === 'constellation.updated');
  assert.equal(evs.length, 2);
});

test('graph(): projeta dados reais, persiste posições e as mantém estáveis', async () => {
  const x = await db.core.createProject({
    name: 'Fábrica',
    tags: ['ludico', 'saude'],
    metadata: { client: 'Acme' },
  });
  const y = await db.core.createProject({
    name: 'Jogo Saúde',
    tags: ['ludico', 'saude'],
    metadata: { client: 'Acme' },
  });
  const z = await db.core.createProject({ name: 'Solto', tags: ['ludico'] });
  await db.core.createTask({ title: 'Pendente', project_id: x.id, due_date: '2000-01-01' });
  await db.core.createTask({ title: 'Solta' });
  const arq = await db.core.createProject({ name: 'Arquivado', tags: ['ludico'] });
  await db.core.archiveProject(arq.id);

  const g1 = await db.core.graph({ today: '2026-10-03' });
  const ids = g1.nodes.filter((n) => n.type === 'project').map((n) => n.id);
  assert.ok(ids.includes(x.id) && ids.includes(y.id) && ids.includes(z.id));
  assert.ok(!ids.includes(arq.id), 'arquivado fora do grafo');
  const nx = g1.nodes.find((n) => n.id === x.id)!;
  assert.equal(nx.signals!.late, 1);
  const edge = g1.edges.find(
    (e) => [e.source, e.target].includes(x.id) && [e.source, e.target].includes(y.id),
  )!;
  assert.equal(edge.origin, 'derived');
  assert.deepEqual([...edge.kinds].sort(), ['same_client', 'shares_tags']);
  const cons = g1.constellations.find((c) => c.tag === 'ludico')!;
  assert.equal(cons.state, 'suggested');
  assert.ok(g1.meta.positions_created >= 3);
  const rows = await db.pool.query(`SELECT count(*)::int AS n FROM atlas_positions`);
  assert.ok(rows.rows[0].n >= 3);

  // segunda leitura: nada novo e posições idênticas
  const g2 = await db.core.graph({ today: '2026-10-03' });
  assert.equal(g2.meta.positions_created, 0);
  const pos = (g: typeof g1) =>
    JSON.stringify(g.nodes.filter((n) => n.type === 'project').map((n) => [n.id, n.x, n.y]));
  assert.equal(pos(g1), pos(g2));

  // declarar a relação a transforma em fato e some a derivada; declarar a constelação muda o estado
  await db.core.createRelation({ source_id: x.id, target_id: y.id, relation_type: 'shares_theme' });
  await db.core.setConstellation({ tag: 'ludico', name: 'Jogos como laboratório' });
  const g3 = await db.core.graph({ today: '2026-10-03' });
  const e3 = g3.edges.filter(
    (e) => [e.source, e.target].includes(x.id) && [e.source, e.target].includes(y.id),
  );
  assert.deepEqual(
    e3.map((e) => [e.origin, e.type]),
    [['declared', 'shares_theme']],
  );
  assert.deepEqual(g3.constellations.find((c) => c.tag === 'ludico')!.state, 'declared');
  assert.equal(g3.constellations.find((c) => c.tag === 'ludico')!.name, 'Jogos como laboratório');

  // escopo de tarefas e entorno
  const titles = g3.nodes.filter((n) => n.type === 'task').map((n) => n.title);
  assert.ok(titles.includes('Pendente') && titles.includes('Solta'));
  assert.equal(
    (await db.core.graph({ tasks: 'none' })).nodes.filter((n) => n.type === 'task').length,
    0,
  );
  const near = await db.core.graph({ root: x.id, depth: 1 });
  assert.ok(near.nodes.some((n) => n.id === y.id) && !near.nodes.some((n) => n.id === z.id));

  // apagar o projeto remove a posição (ON DELETE CASCADE)
  await db.core.deleteProject(z.id);
  const left = await db.pool.query(`SELECT 1 FROM atlas_positions WHERE project_id = $1`, [z.id]);
  assert.equal(left.rows.length, 0);
});

// ---------------------------------------------------------------- tempo (?at=)

test('graph({at}): cenário temporal — A em jan, B em mar, A→B em abr, C em jun, B arquivado em ago', async () => {
  const T = (s: string): string => `${s}T12:00:00.000Z`;
  const a = await db.core.createProject({ name: 'Hist A', tags: ['tempo-x'] });
  const b = await db.core.createProject({ name: 'Hist B', tags: ['tempo-x'] });
  const c = await db.core.createProject({ name: 'Hist C', tags: ['tempo-x'] });
  const rel = await db.core.createRelation({
    source_id: a.id,
    target_id: b.id,
    relation_type: 'originated_from',
  });
  await db.core.archiveProject(b.id);
  // datas retroativas (projetos, relação e eventos)
  const back = async (id: string, day: string) => {
    await db.pool.query(`UPDATE projects SET created_at = $2, updated_at = $2 WHERE id = $1`, [
      id,
      T(day),
    ]);
    await db.pool.query(
      `UPDATE events SET created_at = $2 WHERE project_id = $1 AND type = 'project.created'`,
      [id, T(day)],
    );
  };
  await back(a.id, '2026-01-10');
  await back(b.id, '2026-03-05');
  await back(c.id, '2026-06-15');
  await db.pool.query(`UPDATE relations SET created_at = $2 WHERE id = $1`, [
    rel.id,
    T('2026-04-10'),
  ]);
  await db.pool.query(
    `UPDATE events SET created_at = $2 WHERE project_id = $1 AND type = 'project.archived'`,
    [b.id, T('2026-08-20')],
  );
  await db.pool.query(
    `UPDATE events SET created_at = $2 WHERE type = 'relation.created' AND project_id = $1`,
    [a.id, T('2026-04-10')],
  );

  const snap = async (day: string) => {
    const g = await db.core.graph({ at: day, tasks: 'none' });
    const mine = g.nodes
      .filter((n) => [a.id, b.id, c.id].includes(n.id))
      .map((n) => n.title)
      .sort();
    const edge = g.edges.some((e) => e.relation_id === rel.id);
    return { mine, edge, at: g.meta.at };
  };
  assert.deepEqual((await snap('2026-02-01')).mine, ['Hist A']);
  assert.deepEqual(await snap('2026-04-15').then((s) => [s.mine, s.edge]), [
    ['Hist A', 'Hist B'],
    true,
  ]);
  assert.deepEqual(
    await snap('2026-03-20').then((s) => [s.mine, s.edge]),
    [['Hist A', 'Hist B'], false],
    'antes de abril a relação ainda não existia',
  );
  assert.deepEqual((await snap('2026-07-01')).mine, ['Hist A', 'Hist B', 'Hist C']);
  assert.deepEqual(
    (await snap('2026-09-15')).mine,
    ['Hist A', 'Hist C'],
    'B arquivado em agosto some em setembro',
  );
  // hoje (sem at): B segue arquivado e fora
  const now = await db.core.graph({ tasks: 'none' });
  assert.ok(!now.nodes.some((n) => n.id === b.id));
  assert.equal(now.meta.at, null);
  // olhar o passado não grava posições novas
  const before = await db.pool.query(`SELECT count(*)::int AS n FROM atlas_positions`);
  await db.core.graph({ at: '2026-07-01' });
  const after = await db.pool.query(`SELECT count(*)::int AS n FROM atlas_positions`);
  assert.equal(after.rows[0].n, before.rows[0].n);
  // data futura equivale a agora; data inválida é erro
  assert.equal((await db.core.graph({ at: '2999-01-01' })).meta.at, null);
  await assert.rejects(
    db.core.graph({ at: 'ontem' }),
    (e: unknown) => e instanceof BordoError && e.code === 'validation_error',
  );
});

test('graph({at}): sinais usam a data da consulta (atrasada hoje não estava atrasada em janeiro)', async () => {
  const p = await db.core.createProject({ name: 'Prazo' });
  const t = await db.core.createTask({
    title: 'Com prazo',
    project_id: p.id,
    due_date: '2026-03-01',
  });
  await db.pool.query(`UPDATE projects SET created_at = '2026-01-01T12:00:00Z' WHERE id = $1`, [
    p.id,
  ]);
  await db.pool.query(`UPDATE tasks SET created_at = '2026-01-05T12:00:00Z' WHERE id = $1`, [t.id]);
  const jan = await db.core.graph({ at: '2026-01-20' });
  const apr = await db.core.graph({ at: '2026-04-20' });
  assert.equal(jan.nodes.find((n) => n.id === t.id)!.late, false);
  assert.equal(apr.nodes.find((n) => n.id === t.id)!.late, true);
});

test('activity(): histograma semanal contínuo, domínio e destaque da entidade', async () => {
  const p = await db.core.createProject({ name: 'Atividade' });
  await db.core.logEvent({ text: 'um', project_id: p.id });
  await db.core.logEvent({ text: 'dois', project_id: p.id });
  const a = await db.core.activity({ entity_id: p.id });
  assert.ok(a.buckets.length >= 1);
  const total = a.buckets.reduce((s, x) => s + x.count, 0);
  const mine = a.buckets.reduce((s, x) => s + x.mine, 0);
  assert.ok(total >= 3 && mine === 3, `total ${total}, mine ${mine}`); // project.created + 2 logs
  assert.ok(new Date(a.domain.start) <= new Date(a.domain.end));
  const gaps = a.buckets.every(
    (x, i, arr) =>
      i === 0 ||
      new Date(x.start).getTime() - new Date(arr[i - 1]!.start).getTime() === 7 * 86_400_000,
  );
  assert.ok(gaps, 'semanas contíguas');
  const none = await db.core.activity({});
  assert.equal(
    none.buckets.reduce((s, x) => s + x.mine, 0),
    0,
  );
});

test('lanes(): marcas por projeto, com conclusão distinguida e criação omitida', async () => {
  const p = await db.core.createProject({ name: 'Faixa' });
  const t = await db.core.createTask({ title: 'Feita', project_id: p.id });
  await db.core.logEvent({ text: 'registro', project_id: p.id });
  await db.core.completeTask(t.id);
  const l = await db.core.lanes();
  const lane = l.lanes.find((x) => x.project_id === p.id)!;
  assert.deepEqual(lane.marks.map((m) => m.k).sort(), ['done', 'e']);
});

test('deleteConstellation: remove o registro e é idempotente', async () => {
  await db.core.setConstellation({ tag: 'apagavel', name: 'Apagável' });
  assert.equal((await db.core.deleteConstellation('apagavel'))?.name, 'Apagável');
  assert.equal(await db.core.deleteConstellation('apagavel'), null);
});
