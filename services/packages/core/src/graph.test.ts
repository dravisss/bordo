import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assignGroups, buildGraph, deriveConstellations, hash01, layoutProjects } from './graph';
import type { ActivityEvent, GraphInput } from './graph';
import type { Project, Relation, Task } from './types';

const T0 = '2026-09-01T00:00:00.000Z';
let n = 0;
const uuid = (): string => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function project(over: Partial<Project> = {}): Project {
  return {
    id: uuid(),
    name: 'P',
    subtitle: null,
    description: null,
    status: 'active',
    category: null,
    tags: [],
    metadata: {},
    archived_at: null,
    created_at: T0,
    updated_at: T0,
    ...over,
  };
}
function task(over: Partial<Task> = {}): Task {
  return {
    id: uuid(),
    project_id: null,
    title: 'T',
    description: null,
    status: 'open',
    due_date: null,
    completed_at: null,
    metadata: {},
    archived_at: null,
    created_at: T0,
    updated_at: T0,
    ...over,
  };
}
function input(over: Partial<GraphInput> = {}): GraphInput {
  return {
    projects: [],
    tasks: [],
    relations: [],
    constellations: [],
    last_activity: new Map(),
    recent_events: [],
    positions: new Map(),
    now: new Date('2026-10-03T12:00:00.000Z'),
    today: '2026-10-03',
    ...over,
  };
}
function relation(over: Partial<Relation>): Relation {
  return {
    id: uuid(),
    source_type: 'project',
    source_id: '',
    target_type: 'project',
    target_id: '',
    relation_type: 'related_to',
    state: 'declared',
    origin: 'user',
    metadata: {},
    created_at: T0,
    updated_at: T0,
    ...over,
  };
}

test('hash01 é determinístico e fica em [0,1)', () => {
  assert.equal(hash01('abc'), hash01('abc'));
  assert.notEqual(hash01('abc'), hash01('abd'));
  for (const s of ['', 'a', 'bordo', 'x'.repeat(200)]) {
    const h = hash01(s);
    assert.ok(h >= 0 && h < 1);
  }
});

test('sinais: abertas, em andamento, atrasadas, próximo prazo e dias parado', () => {
  const p = project();
  const g = buildGraph(
    input({
      projects: [p],
      tasks: [
        task({ project_id: p.id, status: 'doing' }),
        task({ project_id: p.id, status: 'open', due_date: '2026-10-01' }), // atrasada
        task({ project_id: p.id, status: 'open', due_date: '2026-10-09' }),
        task({ project_id: p.id, status: 'completed', due_date: '2026-09-01' }), // concluída não conta
      ],
      last_activity: new Map([[p.id, '2026-09-23T12:00:00.000Z']]),
    }),
  );
  const s = g.nodes.find((x) => x.id === p.id)!.signals!;
  assert.deepEqual(
    {
      open: s.open,
      doing: s.doing,
      done: s.done,
      late: s.late,
      next_due: s.next_due,
      quiet: s.quiet_days,
    },
    { open: 2, doing: 1, done: 1, late: 1, next_due: '2026-10-01', quiet: 10 },
  );
});

test('tarefas: escopo open (padrão) esconde concluídas; none esconde todas; all mostra tudo', () => {
  const p = project();
  const ts = [task({ project_id: p.id }), task({ project_id: p.id, status: 'completed' })];
  const count = (tasks: 'none' | 'open' | 'all'): number =>
    buildGraph(input({ projects: [p], tasks: ts, options: { tasks } })).nodes.filter(
      (x) => x.type === 'task',
    ).length;
  assert.deepEqual([count('none'), count('open'), count('all')], [0, 1, 2]);
});

test('tarefa atrasada é marcada; concluída com prazo vencido não', () => {
  const t1 = task({ due_date: '2026-10-01' });
  const t2 = task({ due_date: '2026-10-01', status: 'completed' });
  const g = buildGraph(input({ tasks: [t1, t2], options: { tasks: 'all' } }));
  assert.equal(g.nodes.find((x) => x.id === t1.id)!.late, true);
  assert.equal(g.nodes.find((x) => x.id === t2.id)!.late, false);
});

test('relação derivada exige 2+ tags em comum; 1 tag não basta', () => {
  const a = project({ tags: ['jogos', 'trabalho', 'x'] });
  const b = project({ tags: ['jogos', 'trabalho'] });
  const c = project({ tags: ['jogos'] });
  const g = buildGraph(input({ projects: [a, b, c] }));
  const derived = g.edges.filter((e) => e.origin === 'derived');
  assert.equal(derived.length, 1);
  assert.deepEqual(derived[0]!.kinds, ['shares_tags']);
  assert.match(derived[0]!.evidence[0]!, /#jogos, #trabalho/);
});

test('mesmo cliente (sem diferenciar caixa) gera sinal', () => {
  const a = project({ metadata: { client: 'Unimed' } });
  const b = project({ metadata: { client: ' unimed ' } });
  const g = buildGraph(input({ projects: [a, b] }));
  assert.deepEqual(g.edges[0]!.kinds, ['same_client']);
});

test('co-atividade só reforça: sozinha não cria relação; com tags em comum entra como evidência', () => {
  const tags = ['x', 'y'];
  const a = project({ tags });
  const b = project({ tags });
  const c = project();
  const d = project();
  const h = 3_600_000;
  const t = Date.parse('2026-09-10T00:00:00Z');
  const ev = (p: Project, agent: string, dt: number): ActivityEvent => ({
    project_id: p.id,
    agent,
    t: t + dt,
  });
  const together = (p: Project, q: Project, agent = 'codex') => [
    ev(p, agent, 0),
    ev(q, agent, h),
    ev(p, agent, 100 * h),
    ev(q, agent, 101 * h),
  ];
  // sem outro motivo: nenhuma relação, por mais que co-ocorram
  assert.equal(
    buildGraph(input({ projects: [c, d], recent_events: together(c, d) })).edges.length,
    0,
  );
  // com tags em comum: a co-atividade vira evidência extra
  const withTags = buildGraph(input({ projects: [a, b], recent_events: together(a, b) })).edges[0]!;
  assert.deepEqual(withTags.kinds, ['shares_tags', 'co_activity']);
  assert.ok(withTags.evidence.some((e) => /mesmo agente/.test(e)));
  // agentes diferentes ou eventos distantes não contam como co-atividade
  const diff = [
    ev(a, 'codex', 0),
    ev(b, 'hermes', h),
    ev(a, 'codex', 100 * h),
    ev(b, 'hermes', 101 * h),
  ];
  assert.deepEqual(buildGraph(input({ projects: [a, b], recent_events: diff })).edges[0]!.kinds, [
    'shares_tags',
  ]);
  const far = [
    ev(a, 'codex', 0),
    ev(b, 'codex', 500 * h),
    ev(a, 'codex', 1000 * h),
    ev(b, 'codex', 1500 * h),
  ];
  assert.deepEqual(buildGraph(input({ projects: [a, b], recent_events: far })).edges[0]!.kinds, [
    'shares_tags',
  ]);
});

test('tag presente em mais de 35% dos projetos não vira constelação sugerida (declarada continua)', () => {
  const ps = Array.from({ length: 12 }, (_, i) =>
    project({ tags: i < 6 ? ['geral'] : i < 9 ? ['nicho'] : [] }),
  );
  const signals = new Map(
    ps.map((p) => [
      p.id,
      { open: 0, doing: 0, done: 0, late: 0, quiet_days: 1, last_activity: null, next_due: null },
    ]),
  );
  assert.deepEqual(
    deriveConstellations(ps, [], signals).map((c) => c.tag),
    ['nicho'],
  );
  const declared = deriveConstellations(
    ps,
    [{ tag: 'geral', name: 'Geral', state: 'declared', created_at: T0, updated_at: T0 }],
    signals,
  );
  assert.deepEqual(
    declared.map((c) => c.tag),
    ['geral', 'nicho'],
  );
});

test('relação declarada ou rejeitada suprime a derivada do mesmo par', () => {
  const a = project({ tags: ['x', 'y'] });
  const b = project({ tags: ['x', 'y'] });
  const declared = buildGraph(
    input({
      projects: [a, b],
      relations: [relation({ source_id: a.id, target_id: b.id, relation_type: 'inspired_by' })],
    }),
  );
  assert.deepEqual(
    declared.edges.map((e) => [e.origin, e.type]),
    [['declared', 'inspired_by']],
  );
  const rejected = buildGraph(
    input({
      projects: [a, b],
      relations: [relation({ source_id: b.id, target_id: a.id, state: 'rejected' })],
    }),
  );
  assert.equal(rejected.edges.length, 0);
});

test('relação declarada leva evidência do metadata e ignora extremos fora do grafo', () => {
  const a = project();
  const b = project();
  const g = buildGraph(
    input({
      projects: [a, b],
      relations: [
        relation({
          source_id: a.id,
          target_id: b.id,
          relation_type: 'originated_from',
          metadata: { evidence: ['3 decisões', 7] },
        }),
        relation({ source_id: a.id, target_id: uuid() }), // destino inexistente
      ],
    }),
  );
  assert.equal(g.edges.length, 1);
  assert.deepEqual(g.edges[0]!.evidence, ['3 decisões']);
  assert.equal(g.edges[0]!.origin, 'declared');
});

test('constelações: declarada, sugerida (3+), oculta (2 sem declaração) e rejeitada', () => {
  const ps = [
    project({ tags: ['jogos', 'saude', 'raro'] }),
    project({ tags: ['jogos', 'saude', 'raro'] }),
    project({ tags: ['jogos', 'saude'] }),
  ];
  const signals = new Map(
    ps.map((p) => [
      p.id,
      { open: 0, doing: 1, done: 0, late: 0, quiet_days: 5, last_activity: null, next_due: null },
    ]),
  );
  const out = deriveConstellations(
    ps,
    [{ tag: 'saude', name: 'Saúde mental', state: 'rejected', created_at: T0, updated_at: T0 }],
    signals,
  );
  assert.deepEqual(
    out.map((c) => [c.tag, c.state]),
    [['jogos', 'suggested']],
  ); // raro tem 2 membros; saude foi rejeitada
  const decl = deriveConstellations(
    ps,
    [{ tag: 'raro', name: 'Raro', state: 'declared', created_at: T0, updated_at: T0 }],
    signals,
  );
  assert.deepEqual(
    decl.map((c) => [c.tag, c.state, c.name]),
    [
      ['jogos', 'suggested', 'jogos'],
      ['raro', 'declared', 'Raro'],
      ['saude', 'suggested', 'saude'],
    ],
  );
  assert.equal(decl[0]!.stats.doing, 3);
});

test('layout: determinístico e sem sobreposição entre projetos novos', () => {
  const ps = Array.from({ length: 30 }, (_, i) =>
    project({ name: `p${i}`, tags: [i % 2 ? 'a' : 'b'] }),
  );
  const g1 = buildGraph(input({ projects: ps }));
  const g2 = buildGraph(input({ projects: [...ps].reverse() }));
  const at = (g: typeof g1): string => JSON.stringify(g.nodes.map((x) => [x.id, x.x, x.y]));
  assert.equal(at(g1), at(g2), 'mesma entrada, mesmas posições, independente da ordem');
  const pts = g1.nodes.map((x) => [x.x, x.y]);
  let minD = Infinity;
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++)
      minD = Math.min(minD, Math.hypot(pts[i]![0]! - pts[j]![0]!, pts[i]![1]! - pts[j]![1]!));
  assert.ok(minD >= 60, `projetos sobrepostos: distância mínima ${minD.toFixed(1)}`);
  assert.equal(g1.meta.positions_created, 30);
});

test('layout: posição existente nunca se move; projeto novo nasce perto do vizinho', () => {
  const a = project({ tags: ['x', 'y'] });
  const b = project({ tags: ['x', 'y'] });
  const pinned = new Map([[a.id, { x: 123, y: 456 }]]);
  const g = buildGraph(input({ projects: [a, b], positions: pinned }));
  const na = g.nodes.find((x) => x.id === a.id)!;
  const nb = g.nodes.find((x) => x.id === b.id)!;
  assert.deepEqual([na.x, na.y], [123, 456]);
  assert.deepEqual(
    g.new_positions.map((p) => p.id),
    [b.id],
  );
  assert.ok(Math.hypot(nb.x - 123, nb.y - 456) < 140, 'b nasce no entorno de a (mesma ilha)');
  // segunda leitura com tudo persistido: nada novo
  const again = buildGraph(
    input({ projects: [a, b], positions: new Map(g.nodes.map((x) => [x.id, { x: x.x, y: x.y }])) }),
  );
  assert.equal(again.new_positions.length, 0);
});

test('layoutProjects: sem nada novo devolve vazio', () => {
  const m = layoutProjects({
    ids: ['a'],
    existing: new Map([['a', { x: 1, y: 2 }]]),
    neighbors: new Map(),
    groups: [],
  });
  assert.equal(m.size, 0);
});

test('tarefas orbitam o projeto; soltas formam uma ilha abaixo do mapa', () => {
  const p = project();
  const t1 = task({ project_id: p.id });
  const l1 = task();
  const l2 = task();
  const g = buildGraph(input({ projects: [p], tasks: [t1, l1, l2] }));
  const np = g.nodes.find((x) => x.id === p.id)!;
  const nt = g.nodes.find((x) => x.id === t1.id)!;
  assert.ok(Math.abs(Math.hypot(nt.x - np.x, nt.y - np.y) - 40) < 1);
  const loose = g.nodes.filter((x) => x.id === l1.id || x.id === l2.id);
  assert.ok(loose.every((x) => x.y >= np.y + 90));
  assert.equal(loose[0]!.y, loose[1]!.y);
});

test('root/depth: entorno inclui tarefas do projeto e vizinhos a até N arestas', () => {
  const a = project();
  const b = project();
  const c = project();
  const ta = task({ project_id: a.id });
  const g = buildGraph(
    input({
      projects: [a, b, c],
      tasks: [ta],
      relations: [
        relation({ source_id: a.id, target_id: b.id }),
        relation({ source_id: b.id, target_id: c.id }),
      ],
      options: { root: a.id, depth: 1 },
    }),
  );
  assert.deepEqual(new Set(g.nodes.map((x) => x.id)), new Set([a.id, b.id, ta.id]));
  assert.equal(g.meta.counts.projects, 2);
  const none = buildGraph(input({ projects: [a], options: { root: 'inexistente' } }));
  assert.equal(none.nodes.length, 0);
});

// ---------------------------------------------------------------- ilhas

const emptySignals = {
  open: 0,
  doing: 0,
  done: 0,
  late: 0,
  quiet_days: 5,
  last_activity: null,
  next_due: null,
};
const cons = (tag: string, members: string[], state: 'declared' | 'suggested' = 'declared') => ({
  tag,
  name: tag.toUpperCase(),
  state,
  members,
  stats: { projects: members.length, doing: 0, late: 0, quiet_days: 5 },
});

test('ilhas: a MAIOR constelação declarada vence (as pequenas viram pontes); sem ela, categoria (3+); senão "outros"', () => {
  const [a, b, c, d, e, f] = ['a', 'b', 'c', 'd', 'e', 'f'].map((n) =>
    project({ name: n, category: n < 'd' ? 'Produto' : n === 'd' ? 'Raro' : null }),
  );
  const ps = [a!, b!, c!, d!, e!, f!];
  const big = cons('grande', [a!.id, b!.id, c!.id, d!.id]);
  const small = cons('pequena', [a!.id, b!.id]);
  const signals = new Map(ps.map((p) => [p.id, { ...emptySignals }]));
  const { groups, of } = assignGroups(ps, [big, small], signals);
  assert.equal(of.get(a!.id), 'grande', 'a pertence às duas; vence a maior (a pequena vira ponte)');
  assert.equal(of.get(c!.id), 'grande');
  assert.equal(of.get(e!.id), '~outros', 'sem constelação, sem categoria de 3+');
  assert.equal(of.get(d!.id), 'grande', 'd está na grande, que ganha da categoria');
  // partição: cada projeto em exatamente uma ilha
  assert.equal(
    groups.reduce((s, g) => s + g.members.length, 0),
    ps.length,
  );
  assert.ok(groups.every((g) => g.stats.projects === g.members.length));
  // categoria vira ilha quando não há constelação para o projeto
  const onlyCat = assignGroups(ps, [], signals);
  assert.equal(onlyCat.of.get(a!.id), 'cat:Produto');
  assert.equal(onlyCat.groups.find((g) => g.key === 'cat:Produto')!.kind, 'category');
});

test('ilhas: sem declaradas, as sugeridas fazem o papel; com declaradas, sugeridas são ignoradas', () => {
  const ps = [project(), project(), project()];
  const signals = new Map(ps.map((p) => [p.id, { ...emptySignals }]));
  const sug = cons(
    'sug',
    ps.map((p) => p.id),
    'suggested',
  );
  assert.equal(assignGroups(ps, [sug], signals).of.get(ps[0]!.id), 'sug');
  const decl = cons('decl', [ps[0]!.id]);
  const withDecl = assignGroups(ps, [sug, decl], signals);
  assert.equal(withDecl.of.get(ps[0]!.id), 'decl');
  assert.equal(withDecl.of.get(ps[1]!.id), '~outros');
});

test('ilhas: resumo traz os 3 projetos ativos mais recentes e ignora pausados', () => {
  const ps = [0, 1, 2, 3, 4].map((i) =>
    project({ name: `p${i}`, status: i === 0 ? 'paused' : 'active' }),
  );
  const signals = new Map(ps.map((p, i) => [p.id, { ...emptySignals, quiet_days: i }]));
  const { groups } = assignGroups(
    ps,
    [
      cons(
        'g',
        ps.map((p) => p.id),
      ),
    ],
    signals,
  );
  const g = groups[0]!;
  assert.deepEqual(g.top, [ps[1]!.id, ps[2]!.id, ps[3]!.id], 'p0 pausado (quiet 0) fica de fora');
  assert.deepEqual([g.stats.active, g.stats.paused], [4, 1]);
});

test('layout em ilhas: membros da mesma ilha ficam juntos e ilhas não se sobrepõem', () => {
  const mk = (n: number) => Array.from({ length: n }, () => project({ tags: [] }));
  const g1 = mk(12);
  const g2 = mk(8);
  const g3 = mk(4);
  const all = [...g1, ...g2, ...g3];
  const graph1 = buildGraph(input({ projects: all, constellations: [], relations: [] }));
  // sem constelações nem categoria tudo cai em "outros": use categorias para separar
  const withCat = [
    ...g1.map((p) => ({ ...p, category: 'A' })),
    ...g2.map((p) => ({ ...p, category: 'B' })),
    ...g3.map((p) => ({ ...p, category: 'C' })),
  ];
  const g = buildGraph(input({ projects: withCat }));
  void graph1;
  const pos = (ps: Project[]) => ps.map((p) => g.nodes.find((n) => n.id === p.id)!);
  const centroid = (ns: Array<{ x: number; y: number }>) => ({
    x: ns.reduce((s, n) => s + n.x, 0) / ns.length,
    y: ns.reduce((s, n) => s + n.y, 0) / ns.length,
  });
  const spread = (ns: Array<{ x: number; y: number }>) => {
    const c = centroid(ns);
    return Math.max(...ns.map((n) => Math.hypot(n.x - c.x, n.y - c.y)));
  };
  const [A, B, C] = [pos(g1), pos(g2), pos(g3)];
  for (const [x, y] of [
    [A, B],
    [A, C],
    [B, C],
  ] as const) {
    const d = Math.hypot(centroid(x!).x - centroid(y!).x, centroid(x!).y - centroid(y!).y);
    assert.ok(
      d > spread(x!) + spread(y!) - 20,
      `ilhas se sobrepõem: d=${d.toFixed(0)} < ${(spread(x!) + spread(y!)).toFixed(0)}`,
    );
  }
  assert.equal(g.groups.filter((x) => x.kind === 'category').length, 3);
  assert.ok(g.nodes.every((n) => n.type !== 'project' || n.group?.startsWith('cat:')));
});

test('layout em ilhas: projeto novo entra na ilha existente; ilha nova não encosta nas antigas', () => {
  const old = Array.from({ length: 5 }, () => project({ category: 'A' }));
  const first = buildGraph(input({ projects: old }));
  const pinned = new Map(first.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const novo = project({ category: 'A' });
  const outra = Array.from({ length: 4 }, () => project({ category: 'Z' }));
  const second = buildGraph(input({ projects: [...old, novo, ...outra], positions: pinned }));
  for (const o of old)
    assert.deepEqual(
      [second.nodes.find((n) => n.id === o.id)!.x, second.nodes.find((n) => n.id === o.id)!.y],
      [pinned.get(o.id)!.x, pinned.get(o.id)!.y],
    );
  const cA = {
    x: old.reduce((s, o) => s + pinned.get(o.id)!.x, 0) / 5,
    y: old.reduce((s, o) => s + pinned.get(o.id)!.y, 0) / 5,
  };
  const nn = second.nodes.find((n) => n.id === novo.id)!;
  assert.ok(Math.hypot(nn.x - cA.x, nn.y - cA.y) < 160, 'novo perto da própria ilha');
  for (const z of outra) {
    const nz = second.nodes.find((n) => n.id === z.id)!;
    for (const o of old)
      assert.ok(
        Math.hypot(nz.x - pinned.get(o.id)!.x, nz.y - pinned.get(o.id)!.y) >= 60,
        'ilha nova não cola na antiga',
      );
  }
});
