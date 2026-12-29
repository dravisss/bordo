/** Monta os dados do mapa de vilas a partir do que o Atlas já calcula. Funções puras. */
import type {
  DeliverableItem,
  MemoryFact,
  ProcessInfo,
  Project,
  SessionRecord,
  TaskItem,
} from '@bordo/domain';
import type { GraphResult } from '../original/types';
import {
  deduz,
  escolheTemas,
  estradas,
  posiciona,
  RAIOS,
  SEM_FICHA,
  type Estrada,
  type Ligacao,
  type Lugar,
  type Posicoes,
  type Tema,
} from './geografia';

export const PARADO_DIAS = 14;
const DIA = 86_400;

/** O que a altura do mapa mede. */
export type Relevo = 'tarefas' | 'atividade' | 'recencia' | 'memoria';
export const RELEVOS: Record<Relevo, { nome: string; mede: string }> = {
  tarefas: { nome: 'Tarefas abertas', mede: 'mais alto, mais tarefas abertas' },
  atividade: { nome: 'Atividade recente', mede: 'mais alto, mais sessões nos últimos 30 dias' },
  recencia: { nome: 'Mexido há pouco', mede: 'mais alto, mexido há menos tempo' },
  memoria: { nome: 'Memória', mede: 'mais alto, mais registros na memória' },
};
/** Degraus de altura: o do projeto soma com o do território. */
const DEGRAUS = 4;

export type EstadoAgente = 'executa' | 'escreve' | 'pensa' | 'espera' | 'parou' | 'descansa';
/** Um agente em um projeto: qual, o que faz, desde quando e em quantas sessões. */
export interface Agente {
  h: string;
  e: EstadoAgente;
  t: number;
  n: number;
  /** Conversa em que ele está, quando o Bordo a conhece. */
  s?: string;
}
export type Agentes = Record<string, Agente[]>;
export interface SinalAgente {
  tool: string;
  id: string;
  cwd: string | null;
  child: boolean;
  state: EstadoAgente;
  at: number;
}

export interface Vila extends Lugar {
  apiId?: string;
  tags: string[];
  categoria: string;
  /** Território: escolhido pela pessoa, deduzido pelo nome ou vindo da regra do Bordo. */
  origem: 'escolha' | 'nome' | 'regra';
  sessoes: number;
  concluidas: number;
  ultima: number | null;
  /** Dias desde o último registro de qualquer tipo; `null` se não houver nenhum. */
  mexido: number | null;
  agentes: Record<string, number>;
  recentes: Record<string, number>;
  /** Fatos dos últimos 31 dias: sessão, tarefa aberta, tarefa concluída. */
  fatos: Array<[number, 's' | 'a' | 'c']>;
  quadros: Record<string, number[]>;
  /** Registros na memória. */
  fatosMemoria: number;
  /** Valor da medida de relevo escolhida e degraus acima do território. */
  medida: number;
  alto: number;
  /** Dia passado: não há como afirmar que o projeto estava parado. */
  semParada?: boolean;
}
export interface Territorio {
  id: string;
  nome: string;
  tipo: 'constellation' | 'category' | 'other' | 'folder';
  n: number;
  abertas: number;
  tema: Tema;
  /** Degraus acima da mesa. */
  alto: number;
}
export interface Mapa {
  agora: number;
  vilas: Vila[];
  territorios: Territorio[];
  estradas: Estrada[];
  relevo: Relevo;
  /** Maior valor de um projeto e de um território: é o que vale a altura máxima. */
  teto: { vila: number; terra: number };
}

export const parado = (v: Vila): boolean =>
  !v.semParada && v.abertas > 0 && (v.mexido === null || v.mexido >= PARADO_DIAS);
export const porte = (n: number): number => (n >= 36 ? 4 : n >= 19 ? 3 : n >= 6 ? 2 : n ? 1 : 0);

const unix = (iso: string | undefined): number => {
  const t = iso ? Date.parse(iso) / 1000 : NaN;
  return t > DIA * 365 ? t : NaN;
};
function agrupa<T>(rows: T[], chave: (r: T) => string | null | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = chave(r);
    if (!k) continue;
    const l = m.get(k);
    if (l) l.push(r);
    else m.set(k, [r]);
  }
  return m;
}
const conta = (rows: string[]): Record<string, number> => {
  const m: Record<string, number> = {};
  for (const r of rows) m[r] = (m[r] ?? 0) + 1;
  return m;
};

export interface Entrada {
  graph: GraphResult;
  projects: Project[];
  sessions: SessionRecord[];
  tasks: TaskItem[];
  memoryFacts: MemoryFact[];
  deliverables?: DeliverableItem[];
  processes?: ProcessInfo[];
  /** Território escolhido, por projeto. */
  territorios?: Record<string, string>;
  /** Tema escolhido, por território. */
  temas?: Record<string, string>;
  posicoes?: Posicoes;
  temasAnteriores?: Record<string, string>;
  relevo?: Relevo;
  /** Mapa de hoje: em um dia passado, terrenos e escala de altura são os dele. */
  base?: Mapa;
  agora?: number;
}

export function montaMapa(e: Entrada): Mapa {
  const agora = e.agora ?? Date.now() / 1000;
  const projeto = new Map(e.projects.map((p) => [p.id, p]));
  const grupos = new Map(e.graph.groups.map((g) => [g.key, g]));
  const sessoes = agrupa(e.sessions, (s) => s.projectId);
  const tarefas = agrupa(e.tasks, (t) => t.projectId);
  const fatosDe = agrupa(e.memoryFacts, (f) => f.projectId);
  const entregas = agrupa(e.deliverables ?? [], (d) => d.projectId);
  const processos = agrupa(e.processes ?? [], (p) => p.projectId);
  const nos = e.graph.nodes.filter((n) => n.type === 'project');
  const fichas = nos
    .filter((n) => projeto.get(n.id)?.apiId)
    .map((n) => ({ nome: n.title, regiao: n.group ?? '~outros' }));

  const serie = (ts: number[], n: number, dias: number): number[] =>
    Array.from(
      { length: n },
      (_, i) =>
        ts.filter((t) => {
          const d = (agora - t) / DIA;
          return d >= (n - 1 - i) * dias && d < (n - i) * dias;
        }).length,
    );

  const lote = new Map(e.base?.vilas.map((v) => [v.id, v.r]));
  const vilas = nos.map((n): Vila => {
    const p = projeto.get(n.id);
    const escolha = e.territorios?.[n.id];
    const valida = !!escolha && n.group === escolha;
    const nome = valida || p?.apiId ? null : deduz(n.title, fichas);
    const regiao = valida || p?.apiId ? (n.group ?? '~outros') : (nome ?? SEM_FICHA);

    const ss = sessoes.get(n.id) ?? [];
    const ts = tarefas.get(n.id) ?? [];
    const ms = fatosDe.get(n.id) ?? [];
    const quando = ss.map((s) => unix(s.updatedAt)).filter(Number.isFinite);
    const idade = (t: number) => Math.max(0, Math.floor((agora - t) / DIA));
    const recentes: Record<string, number> = {};
    for (const s of ss) {
      const t = unix(s.updatedAt);
      const h = s.tool.toLowerCase();
      if (Number.isFinite(t)) recentes[h] = Math.min(recentes[h] ?? Infinity, idade(t));
    }
    const fatos: Vila['fatos'] = quando.map((t) => [t, 's']);
    for (const t of ts) {
      const aberta = unix(t.createdAt);
      const feita = t.status === 'completed' ? unix(t.updatedAt) : NaN;
      if (Number.isFinite(aberta)) fatos.push([aberta, 'a']);
      if (Number.isFinite(feita)) fatos.push([feita, 'c']);
    }
    const memoria = ms.map((f) => unix(f.recordedAt || f.validFrom)).filter(Number.isFinite);
    // a memória é importada em lote: só serve de data quando não há sessão nem tarefa
    const toques = fatos.length ? fatos.map((f) => f[0]) : memoria;
    const concluidas = ts.filter((t) => t.status === 'completed').length;
    const abertas = ts.length - concluidas;
    const tamanho = ss.length + concluidas;
    const pr = processos.get(n.id) ?? [];
    const k = porte(tamanho);
    const esc = tamanho || abertas ? 1 : 0.6;
    return {
      id: n.id,
      apiId: p?.apiId,
      nome: n.title,
      tags: p?.tags ?? n.tags,
      categoria: p?.category ?? n.category ?? '',
      regiao,
      origem: valida ? 'escolha' : nome ? 'nome' : 'regra',
      porte: k,
      esc,
      r: lote.get(n.id) ?? Math.round(RAIOS[k]! * esc * 1000) / 1000,
      tamanho,
      sessoes: ss.length,
      concluidas,
      abertas,
      ultima: quando.length ? idade(Math.max(...quando)) : null,
      mexido: toques.length ? idade(Math.max(...toques)) : null,
      agentes: Object.fromEntries(
        Object.entries(conta(ss.map((s) => s.tool.toLowerCase()))).sort((a, b) => b[1] - a[1]),
      ),
      recentes,
      fatos: fatos.filter(([t]) => agora - t < 31 * DIA).sort((a, b) => b[0] - a[0]),
      quadros: {
        visao: serie(quando, 7, 2),
        sessoes: serie(quando, 7, 13),
        entregas: Object.values(conta((entregas.get(n.id) ?? []).map((d) => d.kind)))
          .sort((a, b) => b - a)
          .slice(0, 7),
        ambiente: [pr.length, pr.reduce((s, x) => s + x.ports.length, 0)].filter(Boolean),
        memoria: serie(memoria, 7, 7),
      },
      fatosMemoria: ms.length,
      medida: 0,
      alto: 0,
      ...(e.base ? { semParada: true } : {}),
      x: 0,
      z: 0,
    };
  });

  const existe = new Set(vilas.map((v) => v.id));
  const ligacoes: Ligacao[] = [];
  const vistas = new Set<string>();
  for (const l of e.graph.edges) {
    const par = l.source < l.target ? `${l.source}\n${l.target}` : `${l.target}\n${l.source}`;
    if (l.source === l.target || !existe.has(l.source) || !existe.has(l.target) || vistas.has(par)) continue;
    vistas.add(par);
    ligacoes.push({ a: l.source, b: l.target, peso: l.weight, prova: l.evidence });
  }
  posiciona(vilas, e.posicoes ?? {}, ligacoes);

  const porRegiao = agrupa(vilas, (v) => v.regiao);
  const base = [...porRegiao].map(([id, vs]) => ({
    id,
    nome:
      id === SEM_FICHA
        ? 'Sem ficha no Bordo'
        : (grupos.get(id)?.name ?? (id.startsWith('cat:') ? id.slice(4) : id)),
    n: vs.length,
    x: vs.reduce((s, v) => s + v.x, 0) / vs.length,
    z: vs.reduce((s, v) => s + v.z, 0) / vs.length,
  }));
  const temas = escolheTemas(base, e.temas ?? {}, e.temasAnteriores ?? {});
  const m: Mapa = {
    agora,
    relevo: e.relevo ?? 'tarefas',
    teto: { vila: 1, terra: 1 },
    vilas,
    estradas: estradas(vilas, ligacoes),
    territorios: base.map((g) => ({
      id: g.id,
      nome: g.nome,
      tipo: g.id === SEM_FICHA ? 'folder' : (grupos.get(g.id)?.kind ?? 'other'),
      n: g.n,
      abertas: porRegiao.get(g.id)!.reduce((s, v) => s + v.abertas, 0),
      tema: temas[g.id]!,
      alto: 0,
    })),
  };
  ergue(m, e.base);
  return m;
}

/** Põe cada projeto e território na altura da medida escolhida. */
export function ergue(m: Mapa, base?: Mapa): void {
  const recencia = m.relevo === 'recencia';
  const mede = (v: Vila): number =>
    m.relevo === 'tarefas'
      ? v.abertas
      : m.relevo === 'atividade'
        ? v.fatos.filter(([t, k]) => k === 's' && m.agora - t < 30 * DIA).length
        : m.relevo === 'memoria'
          ? v.fatosMemoria
          : v.mexido === null
            ? 0
            : Math.exp(-v.mexido / 14);
  const valor = new Map(m.vilas.map((v) => [v.id, mede(v)]));
  const daTerra = new Map(
    m.territorios.map((g) => {
      const l = m.vilas.filter((v) => v.regiao === g.id).map((v) => valor.get(v.id)!);
      const soma = l.reduce((s, n) => s + n, 0);
      return [g.id, recencia ? soma / Math.max(1, l.length) : soma];
    }),
  );
  m.teto = recencia
    ? { vila: 1, terra: 1 }
    : {
        vila: Math.max(1, base?.teto.vila ?? 0, ...valor.values()),
        terra: Math.max(1, base?.teto.terra ?? 0, ...daTerra.values()),
      };
  const degrau = (n: number, teto: number) =>
    Math.round(DEGRAUS * (recencia ? n : Math.sqrt(Math.min(1, n / teto))));
  for (const v of m.vilas) {
    v.medida = valor.get(v.id)!;
    v.alto = degrau(v.medida, m.teto.vila);
  }
  for (const g of m.territorios)
    g.alto = g.id === SEM_FICHA ? 0 : 1 + degrau(daTerra.get(g.id)!, m.teto.terra);
}

export const posicoesDe = (m: Mapa): Posicoes =>
  Object.fromEntries(m.vilas.map((v) => [v.id, { x: v.x, z: v.z, regiao: v.regiao }]));

const ORDEM: EstadoAgente[] = ['executa', 'escreve', 'pensa', 'parou', 'espera', 'descansa'];

/** Que agente está em que projeto: pela sessão que o Bordo já atribuiu ou pela pasta de trabalho. */
export function situaAgentes(sinais: SinalAgente[], projects: Project[], sessions: SessionRecord[]): Agentes {
  const donos = new Map<string, SessionRecord>();
  for (const s of sessions) donos.set(`${s.tool.toLowerCase()}:${s.id.replace(/^\.hermes\//, '')}`, s);
  const pastas = projects
    .flatMap((p) => {
      const roots = (p as Project & { roots?: string[] }).roots ?? [];
      return [...new Set([p.root, ...roots])].filter(Boolean).map((r) => [r, p.id] as const);
    })
    .sort((a, b) => b[0].length - a[0].length);
  const por = new Map<string, Map<string, Agente>>();
  for (const s of sinais) {
    const sessao = donos.get(`${s.tool}:${s.id}`);
    const lugar = sessao?.projectId || pastas.find(([r]) => s.cwd === r || s.cwd?.startsWith(`${r}/`))?.[1];
    const quieto = s.state === 'espera' || s.state === 'parou' || s.state === 'descansa';
    if (!lugar || (quieto && (s.child || sessao?.routine))) continue;
    const l = por.get(lugar) ?? new Map<string, Agente>();
    por.set(lugar, l);
    const q = l.get(s.tool);
    if (!q || ORDEM.indexOf(s.state) < ORDEM.indexOf(q.e))
      l.set(s.tool, {
        h: s.tool,
        e: s.state,
        t: s.at,
        n: 1,
        ...(sessao ? { s: sessao.uid } : {}),
      });
    else if (q.e === s.state) {
      q.n++;
      if (s.at > q.t) {
        q.t = s.at;
        if (sessao) q.s = sessao.uid;
      }
    }
  }
  return Object.fromEntries(
    [...por].map(([k, l]) => [
      k,
      [...l.values()].sort((a, b) => ORDEM.indexOf(a.e) - ORDEM.indexOf(b.e) || b.t - a.t),
    ]),
  );
}

/** O que muda o desenho do mapa. Se for igual, basta atualizar números e agentes. */
export const forma = (m: Mapa): string =>
  JSON.stringify([
    m.vilas.map((v) => [v.id, v.x, v.z, v.porte, v.regiao, v.esc, Object.keys(v.agentes)[0], v.alto]),
    m.estradas.map((e) => [e.a, e.b, e.via.length]),
    m.territorios.map((g) => [g.id, g.tema, g.alto]),
  ]);
