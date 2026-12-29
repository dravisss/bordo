/** O mapa como estava em um dia: só o que já tinha registro, com os terrenos no lugar de hoje. */
import type { GraphResult } from '../original/types';
import { ergue, montaMapa, posicoesDe, type Entrada, type Mapa } from './dados';

const ms = (iso: string | undefined): number => (iso ? Date.parse(iso) : NaN);

export function ateODia(
  e: Pick<Entrada, 'sessions' | 'tasks' | 'memoryFacts'>,
  corte: number,
): Pick<Entrada, 'sessions' | 'tasks' | 'memoryFacts'> {
  const c = corte * 1000;
  return {
    sessions: e.sessions.filter((s) => ms(s.updatedAt) <= c),
    // concluída depois daquele dia ainda estava aberta nele
    tasks: e.tasks
      .filter((t) => ms(t.createdAt) <= c)
      .map((t) => (t.status === 'completed' && ms(t.updatedAt) > c ? { ...t, status: 'open' as const } : t)),
    memoryFacts: e.memoryFacts.filter((f) => ms(f.recordedAt || f.validFrom) <= c),
  };
}

export function mapaDoDia(e: Entrada, dia: GraphResult, hoje: Mapa, corte: number): Mapa {
  const m = montaMapa({
    ...e,
    ...ateODia(e, corte),
    graph: { ...e.graph, edges: dia.edges },
    deliverables: [],
    processes: [],
    posicoes: posicoesDe(hoje),
    temasAnteriores: Object.fromEntries(hoje.territorios.map((g) => [g.id, g.tema])),
    base: hoje,
    agora: corte,
  });
  const nos = new Map(dia.nodes.filter((n) => n.type === 'project').map((n) => [n.id, n]));
  // o histórico do Bordo guarda cada mudança de estado; a lista de tarefas só guarda a última
  for (const v of m.vilas) {
    const n = nos.get(v.id);
    if (!n) v.abertas = 0;
    else if (n.signals) v.abertas = n.signals.open + n.signals.doing;
  }
  for (const g of m.territorios) {
    const vs = m.vilas.filter((v) => v.regiao === g.id && nos.has(v.id));
    g.n = vs.length;
    g.abertas = vs.reduce((s, v) => s + v.abertas, 0);
  }
  ergue(m, hoje);
  return m;
}
