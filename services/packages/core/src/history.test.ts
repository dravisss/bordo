import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reconstruct, valueAt } from './history';
import type { HistEvent } from './history';
import type { Project, Task } from './types';

const d = (s: string): number => new Date(s).getTime();
let n = 0;
const id = (): string => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function project(over: Partial<Project> = {}): Project {
  return {
    id: id(),
    name: 'P',
    subtitle: null,
    description: null,
    status: 'active',
    category: null,
    tags: [],
    metadata: {},
    archived_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}
function task(over: Partial<Task> = {}): Task {
  return {
    id: id(),
    project_id: null,
    title: 'T',
    description: null,
    status: 'open',
    due_date: null,
    completed_at: null,
    metadata: {},
    archived_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}
const ev = (over: Partial<HistEvent> & { type: string; t: number }): HistEvent => ({
  project_id: null,
  task_id: null,
  metadata: {},
  ...over,
});

test('valueAt: usa o último "to" até a data, senão o "from" do primeiro evento depois, senão o atual', () => {
  const ch = [
    { t: 10, from: 'a', to: 'b' },
    { t: 20, from: 'b', to: 'c' },
  ];
  assert.deepEqual(valueAt(ch, 15, 'c'), { value: 'b', exact: true });
  assert.deepEqual(valueAt(ch, 25, 'c'), { value: 'c', exact: true });
  assert.deepEqual(valueAt(ch, 5, 'c'), { value: 'a', exact: true });
  assert.deepEqual(valueAt([], 5, 'x'), { value: 'x', exact: true });
  assert.equal(
    valueAt([{ t: 20 }], 5, 'x').exact,
    false,
    'evento posterior sem de→para: valor atual é só palpite',
  );
});

test('projeto criado depois da data não existe; arquivado antes da data some; desarquivado volta', () => {
  const late = project({ created_at: '2026-06-01T00:00:00.000Z' });
  const arch = project({ archived_at: '2026-08-20T00:00:00.000Z' });
  const back = project();
  const events = [
    ev({ project_id: arch.id, type: 'project.archived', t: d('2026-08-20') }),
    ev({ project_id: back.id, type: 'project.archived', t: d('2026-03-01') }),
    ev({ project_id: back.id, type: 'project.unarchived', t: d('2026-05-01') }),
  ];
  const at = (s: string) =>
    reconstruct({ projects: [late, arch, back], tasks: [], events, at: new Date(s) }).projects.map(
      (p) => p.id,
    );
  assert.deepEqual(at('2026-02-01'), [arch.id, back.id]);
  assert.deepEqual(at('2026-04-01'), [arch.id]);
  assert.deepEqual(at('2026-07-01'), [late.id, arch.id, back.id]);
  assert.deepEqual(at('2026-09-01'), [late.id, back.id]);
});

test('arquivado sem evento (legado) vale a partir de archived_at', () => {
  const p = project({ archived_at: '2026-05-01T00:00:00.000Z' });
  const at = (s: string) =>
    reconstruct({ projects: [p], tasks: [], events: [], at: new Date(s) }).projects.length;
  assert.deepEqual([at('2026-04-01'), at('2026-06-01')], [1, 0]);
});

test('status do projeto pelos eventos enriquecidos e pelo legado project.completed', () => {
  const rich = project({ status: 'completed' });
  const legacy = project({ status: 'completed' });
  const events = [
    ev({
      project_id: rich.id,
      type: 'project.updated',
      t: d('2026-03-01'),
      metadata: { status: { from: 'active', to: 'paused' } },
    }),
    ev({
      project_id: rich.id,
      type: 'project.completed',
      t: d('2026-06-01'),
      metadata: { from: 'paused', status: { from: 'paused', to: 'completed' } },
    }),
    ev({
      project_id: legacy.id,
      type: 'project.completed',
      t: d('2026-06-01'),
      metadata: { from: 'active' },
    }),
  ];
  const st = (when: string, p: Project) =>
    reconstruct({ projects: [p], tasks: [], events, at: new Date(when) }).projects[0]!.status;
  assert.deepEqual(
    [st('2026-02-01', rich), st('2026-04-01', rich), st('2026-07-01', rich)],
    ['active', 'paused', 'completed'],
  );
  assert.equal(st('2026-07-01', legacy), 'completed');
  assert.equal(
    st('2026-04-01', legacy),
    'active',
    'legado sem "from": antes da conclusão não estava concluído',
  );
  const r = reconstruct({ projects: [legacy], tasks: [], events, at: new Date('2026-04-01') });
  assert.equal(r.approximate, true, 'a inferência é marcada como aproximada');
});

test('tags e categoria no tempo via classification.updated (com previous)', () => {
  const p = project({ tags: ['x', 'y'], category: 'B' });
  const events = [
    ev({
      project_id: p.id,
      type: 'classification.updated',
      t: d('2026-05-01'),
      metadata: { tags: ['x', 'y'], category: 'B', previous: { tags: ['x'], category: 'A' } },
    }),
  ];
  const at = (s: string) =>
    reconstruct({ projects: [p], tasks: [], events, at: new Date(s) }).projects[0]!;
  assert.deepEqual([at('2026-04-01').tags, at('2026-04-01').category], [['x'], 'A']);
  assert.deepEqual([at('2026-06-01').tags, at('2026-06-01').category], [['x', 'y'], 'B']);
});

test('classificação antiga sem previous marca o resultado como aproximado', () => {
  const p = project({ tags: ['x', 'y'] });
  const events = [
    ev({
      project_id: p.id,
      type: 'classification.updated',
      t: d('2026-05-01'),
      metadata: { tags: ['x', 'y'], category: null },
    }),
  ];
  const r = reconstruct({ projects: [p], tasks: [], events, at: new Date('2026-04-01') });
  assert.equal(r.approximate, true);
});

test('tarefa: criada depois some; concluída/reaberta pelos eventos; prazo pelo de→para', () => {
  const p = project();
  const t = task({ project_id: p.id, status: 'open', due_date: '2026-09-30' });
  const later = task({ project_id: p.id, created_at: '2026-07-01T00:00:00.000Z' });
  const events = [
    ev({
      project_id: p.id,
      task_id: t.id,
      type: 'task.updated',
      t: d('2026-02-01'),
      metadata: { status: { from: 'open', to: 'doing' } },
    }),
    ev({
      project_id: p.id,
      task_id: t.id,
      type: 'task.completed',
      t: d('2026-03-01'),
      metadata: { from: 'doing', status: { from: 'doing', to: 'completed' } },
    }),
    ev({
      project_id: p.id,
      task_id: t.id,
      type: 'task.reopened',
      t: d('2026-04-01'),
      metadata: { status: { from: 'completed', to: 'open' } },
    }),
    ev({
      project_id: p.id,
      task_id: t.id,
      type: 'task.updated',
      t: d('2026-05-01'),
      metadata: { due_date: { from: '2026-05-10', to: '2026-09-30' } },
    }),
  ];
  const at = (s: string) =>
    reconstruct({ projects: [p], tasks: [t, later], events, at: new Date(s) });
  const row = (s: string) => at(s).tasks.find((x) => x.id === t.id)!;
  assert.deepEqual(
    [
      row('2026-01-15').status,
      row('2026-02-15').status,
      row('2026-03-15').status,
      row('2026-04-15').status,
    ],
    ['open', 'doing', 'completed', 'open'],
  );
  assert.deepEqual(
    [row('2026-04-15').due_date, row('2026-06-01').due_date],
    ['2026-05-10', '2026-09-30'],
  );
  assert.equal(
    at('2026-06-01').tasks.some((x) => x.id === later.id),
    false,
  );
  assert.equal(
    at('2026-08-01').tasks.some((x) => x.id === later.id),
    true,
  );
});

test('tarefa concluída sem eventos usa completed_at; "doing" sem eventos vira aberta (aproximado)', () => {
  const done = task({ status: 'completed', completed_at: '2026-05-01T00:00:00.000Z' });
  const doing = task({ status: 'doing' });
  const run = (s: string) =>
    reconstruct({ projects: [], tasks: [done, doing], events: [], at: new Date(s) });
  const before = run('2026-04-01');
  assert.equal(before.tasks.find((x) => x.id === done.id)!.status, 'open');
  assert.equal(run('2026-06-01').tasks.find((x) => x.id === done.id)!.status, 'completed');
  assert.equal(before.tasks.find((x) => x.id === doing.id)!.status, 'open');
  assert.equal(before.approximate, true);
});

test('tarefa movida de projeto: lê o projeto da época e some se ele não existia', () => {
  const a = project();
  const b = project({ created_at: '2026-06-01T00:00:00.000Z' });
  const t = task({ project_id: b.id });
  const events = [
    ev({
      project_id: b.id,
      task_id: t.id,
      type: 'task.moved',
      t: d('2026-06-10'),
      metadata: { from_project_id: a.id, to_project_id: b.id },
    }),
  ];
  const at = (s: string) =>
    reconstruct({ projects: [a, b], tasks: [t], events, at: new Date(s) }).tasks.map(
      (x) => x.project_id,
    );
  assert.deepEqual(at('2026-06-05'), [a.id]);
  assert.deepEqual(at('2026-07-01'), [b.id]);
});
