import { describe, expect, it, vi } from 'vitest';
import type { MemoryFact, Project, SessionRecord, TaskItem } from '@bordo/domain';
import { buildGraph } from '../../../packages/atlas/src/original/graph';
import type { Project as CoreProject } from '../../../packages/atlas/src/original/types';
import {
  montaMapa,
  parado,
  posicoesDe,
  situaAgentes,
  type SinalAgente,
} from '../../../packages/atlas/src/vilas/dados';
import { abertasPorProjeto, eventosDesde, prazoTxt } from '../../../packages/atlas/src/vilas/acompanha';
import { chaveLigacao, liga, soTipos, temasComuns } from '../../../packages/atlas/src/vilas/ligacoes';
import { ateODia, mapaDoDia } from '../../../packages/atlas/src/vilas/passado';
import { inicioDenso } from '../../../packages/atlas/src/original/time';
import { deduz, SEM_FICHA, TEMAS } from '../../../packages/atlas/src/vilas/geografia';
import { HABITATS } from '../../../packages/atlas/src/vilas/habitats.js';
import { camposDaFicha, desfazMudanca, mudaTerritorio } from '../../../packages/atlas/src/vilas/territorio';

const HOJE = '2026-12-28T12:00:00Z';
const agora = Date.parse(HOJE) / 1000;
const projeto = (id: string, extra: Partial<Project> = {}): Project => ({
  id,
  name: id,
  root: `/tmp/${id}`,
  source: 'hybrid',
  apiId: `api-${id}`,
  status: 'active',
  tags: [],
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: HOJE,
  lastActivityAt: HOJE,
  activity14d: [],
  ...extra,
});
const sessao = (id: string, projectId: string, extra: Partial<SessionRecord> = {}) =>
  ({ uid: id, id, tool: 'Codex', projectId, title: id, updatedAt: HOJE, ...extra }) as SessionRecord;
const tarefa = (id: string, projectId: string): TaskItem => ({
  id,
  projectId,
  title: id,
  status: 'open',
  tags: [],
  createdAt: '2026-12-02T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
});

const grafo = (projects: Project[], territories: Record<string, string> = {}) =>
  buildGraph({
    projects: projects.map(
      (p) =>
        ({
          id: p.id,
          name: p.name,
          subtitle: null,
          description: null,
          status: 'active',
          category: p.category ?? null,
          tags: p.tags,
          metadata: {},
          created_at: p.createdAt,
          updated_at: p.updatedAt,
          archived_at: null,
          first_observed_at: p.createdAt,
        }) as CoreProject,
    ),
    tasks: [],
    relations: [],
    constellations: ['clube', 'jogos'].map((tag) => ({
      tag,
      name: tag === 'clube' ? 'Clube dos Agentes' : 'Jogos',
      state: 'declared' as const,
      created_at: HOJE,
      updated_at: HOJE,
    })),
    last_activity: new Map(),
    recent_events: [],
    positions: new Map(),
    territories: new Map(Object.entries(territories)),
    now: new Date(HOJE),
    today: '2026-12-28',
  });
const base = [
  ...['a', 'b', 'c', 'd', 'e'].map((id) => projeto(`clube-${id}`, { tags: ['clube'] })),
  ...['a', 'b', 'c'].map((id) => projeto(`jogo-${id}`, { tags: ['jogos'] })),
  projeto('ambos', { tags: ['clube', 'jogos'] }),
  ...['a', 'b', 'c'].map((id) => projeto(`prod-${id}`, { category: 'Produto' })),
];
const mapa = (
  projects = base,
  territorios: Record<string, string> = {},
  extra: Partial<Parameters<typeof montaMapa>[0]> = {},
) =>
  montaMapa({
    graph: grafo(projects, territorios),
    projects,
    sessions: [],
    tasks: [],
    memoryFacts: [],
    territorios,
    agora,
    ...extra,
  });
const vila = (m: ReturnType<typeof mapa>, id: string) => m.vilas.find((v) => v.id === id)!;

describe('território escolhido', () => {
  it('vale mais que a maior constelação, a categoria e a deduzida, em qualquer vista', () => {
    expect(vila(mapa(), 'ambos').regiao).toBe('clube');
    const pasta = projeto('solta', { apiId: undefined, source: 'mac' });
    const m = mapa([...base, pasta], { ambos: 'jogos', 'clube-a': 'cat:Produto', solta: 'jogos' });
    expect(vila(m, 'ambos')).toMatchObject({ regiao: 'jogos', origem: 'escolha' });
    expect(vila(m, 'clube-a').regiao).toBe('cat:Produto');
    expect(vila(m, 'solta')).toMatchObject({ regiao: 'jogos', origem: 'escolha' });
    const g = grafo(base, { ambos: 'jogos' });
    expect(g.groups.find((x) => x.key === 'jogos')!.members).toContain('ambos');
  });
  it('volta à regra quando a constelação escolhida deixa de existir', () => {
    expect(vila(mapa(base, { ambos: 'extinta' }), 'ambos')).toMatchObject({
      regiao: 'clube',
      origem: 'regra',
    });
  });
  it('muda só o projeto: os outros ficam onde estavam e ninguém fica ilhado', () => {
    const antes = mapa();
    const depois = mapa(base, { 'clube-b': 'jogos' }, { posicoes: posicoesDe(antes) });
    for (const v of depois.vilas.filter((x) => x.regiao === 'clube' || x.regiao === 'cat:Produto'))
      expect([v.x, v.z]).toEqual([vila(antes, v.id).x, vila(antes, v.id).z]);
    const v = vila(depois, 'clube-b');
    const perto = depois.vilas
      .filter((q) => q !== v && q.regiao === 'jogos')
      .map((q) => Math.hypot(q.x - v.x, q.z - v.z) - q.r - v.r);
    expect(Math.min(...perto)).toBeLessThan(7);
  });
  it('nunca sobrepõe vilas', () => {
    const { vilas } = mapa(base, { 'clube-b': 'jogos', 'jogo-a': 'cat:Produto' });
    for (const a of vilas)
      for (const b of vilas)
        if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.r + b.r + 1);
  });
});

describe('gravar e desfazer', () => {
  it('acrescenta a tag sem apagar nenhuma e o desfazer devolve tudo', async () => {
    const pedido = vi.fn().mockResolvedValue({});
    const guarda = vi.fn().mockResolvedValue(undefined);
    const m = await mudaTerritorio(vila(mapa(), 'clube-a'), 'jogos', null, guarda, pedido);
    expect(pedido).toHaveBeenCalledWith('updateProject', { tags: ['clube', 'jogos'] }, 'api-clube-a');
    expect(guarda).toHaveBeenCalledWith('clube-a', 'jogos');
    await desfazMudanca(m, guarda, pedido);
    expect(pedido).toHaveBeenLastCalledWith('updateProject', { tags: ['clube'] }, 'api-clube-a');
    expect(guarda).toHaveBeenLastCalledWith('clube-a', null);
  });
  it('se a escolha não for gravada, a ficha volta ao que era', async () => {
    const pedido = vi.fn().mockResolvedValue({});
    const guarda = vi.fn().mockRejectedValue(new Error('falhou'));
    await expect(mudaTerritorio(vila(mapa(), 'prod-a'), 'cat:Outra', null, guarda, pedido)).rejects.toThrow(
      'falhou',
    );
    expect(pedido).toHaveBeenLastCalledWith('updateProject', { category: 'Produto' }, 'api-prod-a');
  });
  it('não toca na ficha quando não precisa ou quando só há a pasta', () => {
    expect(camposDaFicha(vila(mapa(), 'ambos'), 'jogos')).toBeNull();
    expect(camposDaFicha({ tags: [], categoria: '' }, 'jogos')).toBeNull();
    expect(camposDaFicha(vila(mapa(), 'ambos'), '~outros')).toBeNull();
  });
});

describe('dados do mapa', () => {
  it('pasta sem ficha herda o território pelo nome ou fica à parte', () => {
    expect(deduz('Bandolim estudos', [{ nome: 'Bandolim', regiao: 'cat:Pessoal' }])).toBe('cat:Pessoal');
    expect(deduz('xyz', [{ nome: 'Bandolim', regiao: 'cat:Pessoal' }])).toBeNull();
    const m = mapa([...base, projeto('zzz', { apiId: undefined, source: 'mac' })]);
    expect(vila(m, 'zzz').regiao).toBe(SEM_FICHA);
  });
  it('conta sessões e tarefas como a ficha do Atlas', () => {
    const m = mapa(
      base,
      {},
      {
        sessions: [sessao('s1', 'jogo-a'), sessao('s2', 'jogo-a')],
        tasks: [tarefa('t1', 'jogo-a'), tarefa('t2', 'jogo-b')],
      },
    );
    expect(vila(m, 'jogo-a')).toMatchObject({ sessoes: 2, abertas: 1, porte: 1, mexido: 0 });
    expect(vila(m, 'jogo-b')).toMatchObject({ sessoes: 0, abertas: 1, mexido: 26 });
  });
  it('importar memória não faz um projeto parecer mexido', () => {
    const fato = (id: string, projectId: string) =>
      ({ id, projectId, recordedAt: HOJE, validFrom: HOJE }) as MemoryFact;
    const m = mapa(
      base,
      {},
      {
        tasks: [tarefa('t', 'jogo-a')],
        memoryFacts: [fato('f1', 'jogo-a'), fato('f2', 'jogo-b')],
      },
    );
    expect(vila(m, 'jogo-a').mexido).toBe(26);
    expect(vila(m, 'jogo-b').mexido).toBe(0);
  });
  it('território novo ganha tema sem mudar o dos outros, e a escolha da pessoa vence', () => {
    const antes = mapa();
    const velhos = Object.fromEntries(antes.territorios.map((g) => [g.id, g.tema]));
    const mais = [...base, ...['a', 'b', 'c'].map((x) => projeto(`novo-${x}`, { category: 'Novo' }))];
    const depois = mapa(mais, {}, { temasAnteriores: velhos, temas: { jogos: 'neve' } });
    for (const g of depois.territorios)
      if (g.id === 'jogos') expect(g.tema).toBe('neve');
      else if (velhos[g.id]) expect(g.tema).toBe(velhos[g.id]);
    expect(new Set(depois.territorios.map((g) => g.tema)).size).toBe(depois.territorios.length);
  });
  it('os temas da interface são os mesmos do mapa 3D, na mesma ordem', () => {
    expect(Object.keys(TEMAS)).toEqual(Object.keys(HABITATS));
  });
});

describe('agentes ao vivo', () => {
  const sinal = (x: Partial<SinalAgente>): SinalAgente => ({
    tool: 'codex',
    id: 'x',
    cwd: null,
    child: false,
    state: 'executa',
    at: agora,
    ...x,
  });
  it('usa a sessão atribuída antes da pasta e mostra o estado mais ativo', () => {
    const r = situaAgentes(
      [
        sinal({ id: 's1', cwd: '/tmp/jogo-a', state: 'espera' }),
        sinal({ id: 's2', cwd: '/tmp/jogo-b/sub', state: 'espera' }),
        sinal({ id: 's3', cwd: '/tmp/jogo-b' }),
        sinal({ id: 's4', cwd: '/tmp/jogo-bis' }),
      ],
      base,
      [sessao('s1', 'clube-a')],
    );
    expect(r).toEqual({
      'clube-a': [{ h: 'codex', e: 'espera', t: agora, n: 1, s: 's1' }],
      'jogo-b': [{ h: 'codex', e: 'executa', t: agora, n: 1 }],
    });
  });
  it('subagente e rotina só aparecem enquanto trabalham', () => {
    const quietos = [
      sinal({ id: 'f', cwd: '/tmp/jogo-a', child: true, state: 'espera' }),
      sinal({ id: 'r', cwd: '/tmp/jogo-a', state: 'parou' }),
    ];
    expect(situaAgentes(quietos, base, [sessao('r', 'jogo-a', { routine: 'diária' })])).toEqual({});
  });
});

describe('lista de acompanhamento', () => {
  it('mostra cada conversa e tarefa pelo nome, a mais nova primeiro', () => {
    const feita: TaskItem = { ...tarefa('t1', 'a'), status: 'completed', updatedAt: HOJE };
    const velha = sessao('s0', 'a', { updatedAt: '2026-11-01T10:00:00Z' });
    const m = eventosDesde(
      [sessao('s1', 'a', { updatedAt: '2026-12-28T11:00:00Z' }), velha],
      [feita, tarefa('t2', 'a')],
      agora - 86_400,
    );
    expect(m.get('a')!.map((e) => [e.tipo, e.titulo])).toEqual([
      ['concluida', 't1'],
      ['sessao', 's1'],
    ]);
  });
  it('ordena tarefas por prazo e só conta as abertas', () => {
    const l = abertasPorProjeto([
      tarefa('sem', 'a'),
      { ...tarefa('longe', 'a'), dueDate: '2027-02-01' },
      { ...tarefa('perto', 'a'), dueDate: '2026-12-29' },
      { ...tarefa('feita', 'a'), status: 'completed' },
    ]);
    expect(l.get('a')!.map((t) => t.id)).toEqual(['perto', 'longe', 'sem']);
  });
  it('diz o prazo pelo dia do calendário', () => {
    const hoje = new Date(2026, 11, 28, 23, 30);
    expect(prazoTxt('2026-12-28', hoje)).toBe('vence hoje');
    expect(prazoTxt('2026-12-27', hoje)).toBe('atrasada 1 dia');
    expect(prazoTxt('2027-01-04T00:00:00Z', hoje)).toBe('vence em 7 dias');
    expect(prazoTxt(undefined, hoje)).toBe('');
  });
  it('a linha do tempo começa onde há registros, com três meses no mínimo', () => {
    const b = (start: string, count: number) => ({ start, count });
    const domain = { start: '2025-07-07T00:00:00Z', end: HOJE };
    const d = inicioDenso({
      domain,
      buckets: [b('2025-07-07', 1), b('2026-08-10', 40), b('2026-12-21', 60)],
    });
    expect([d.getFullYear(), d.getMonth()]).toEqual([2026, 7]);
    const so = inicioDenso({ domain, buckets: [b('2026-12-21', 60)] });
    expect((Date.parse(HOJE) - so.getTime()) / 86_400_000).toBeGreaterThanOrEqual(91);
  });
});

describe('ligações entre projetos', () => {
  const ps = ['a', 'b', 'c'].map((id) => projeto(id, { private: false, tags: ['x'] }));
  const ss = [sessao('sa', 'a'), sessao('sb', 'b'), sessao('sc', 'c', { updatedAt: '2026-12-01T10:00:00Z' })];
  const snapshot = {
    projects: ['a', 'b', 'c'],
    engine: 'Graphiti / Relate',
    mentions: [
      { project: 'a', session: 'sa', topics: ['MCP'], at: HOJE },
      { project: 'b', session: 'sb', topics: ['MCP'], at: HOJE },
    ],
    semantic: [
      {
        left: { project: 'a', session: 'sa', at: HOJE },
        right: { project: 'c', session: 'sc', at: '2026-12-01T10:00:00Z' },
        label: 'mesma busca',
        question: 'Vale reaproveitar?',
        evidence: [],
        reviewed: true,
      },
    ],
  };
  const base = { snapshot, projects: ps, sessions: ss, relations: [], memory: [] };

  it('junta as provas de cada par e separa por tipo', () => {
    const l = liga(base);
    const ab = l.find((x) => x.id === chaveLigacao('b', 'a'))!;
    expect(ab.tipos).toEqual(['session', 'tag']);
    expect(ab.provas[0]!.sessions!.map((s) => s.uid).sort()).toEqual(['sa', 'sb']);
    // afinidade revisada vem antes de tag em comum
    expect(l[0]!.id).toBe(chaveLigacao('a', 'c'));
    expect(soTipos(l, new Set(['session'])).map((x) => x.id)).toEqual([chaveLigacao('a', 'b')]);
    expect(temasComuns(l).map((t) => [t.nome, t.projetos.size])).toEqual([
      ['MCP', 2],
      ['x', 3],
    ]);
  });
  it('sem o Graphiti ficam as relações do Bordo', () => {
    const l = liga({ ...base, snapshot: null });
    expect(new Set(l.flatMap((x) => x.tipos))).toEqual(new Set(['tag']));
  });
  it('em um dia passado não mostra prova que ainda não existia', () => {
    const l = liga({ ...base, corte: Date.parse('2026-12-10T00:00:00Z') / 1000 });
    expect(l.flatMap((x) => x.tipos)).not.toContain('session');
    expect(l.flatMap((x) => x.tipos)).not.toContain('semantic');
  });
});

describe('relevo e dia passado', () => {
  const ps = ['a', 'b', 'c'].map((id) => projeto(id));
  const tasks = [
    tarefa('t1', 'a'),
    tarefa('t2', 'a'),
    { ...tarefa('t3', 'b'), status: 'completed' as const, updatedAt: '2026-12-20T10:00:00Z' },
  ];
  const sessions = [sessao('s1', 'c'), sessao('s2', 'c', { updatedAt: '2026-12-05T10:00:00Z' })];
  const entrada = { graph: grafo(ps), projects: ps, sessions, tasks, memoryFacts: [] };
  const alturas = (m: ReturnType<typeof montaMapa>) => Object.fromEntries(m.vilas.map((v) => [v.id, v.alto]));

  it('a altura segue a medida escolhida', () => {
    expect(alturas(montaMapa({ ...entrada, agora }))).toEqual({ a: 4, b: 0, c: 0 });
    expect(alturas(montaMapa({ ...entrada, relevo: 'atividade', agora }))).toEqual({ a: 0, b: 0, c: 4 });
  });
  it('reabre o que foi concluído depois, mantém os terrenos e não acusa projeto parado', () => {
    const hoje = montaMapa({ ...entrada, agora });
    const antes = structuredClone(posicoesDe(hoje));
    const corte = Date.parse('2026-12-10T23:59:59Z') / 1000;
    const m = mapaDoDia(entrada, { ...grafo(ps.slice(0, 2)), edges: [] }, hoje, corte);
    const v = Object.fromEntries(m.vilas.map((x) => [x.id, x]));
    expect(ateODia(entrada, corte).tasks.find((t) => t.id === 't3')!.status).toBe('open');
    expect(v.c!.sessoes).toBe(1);
    expect(v.c!.abertas).toBe(0);
    expect(posicoesDe(m)).toEqual(antes);
    expect(m.vilas.map((x) => x.r)).toEqual(hoje.vilas.map((x) => x.r));
    expect(m.vilas.some(parado)).toBe(false);
  });
});
