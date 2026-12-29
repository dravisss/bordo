/** O impacto de um item visto do mapa: cadeias entre tarefas viram ligações entre as vilas delas. */
import type { ImpactResult } from '../impact';

export interface ImpactoNoMapa {
  centro: string;
  /** Bloqueio declarado, do que bloqueia para o bloqueado. */
  bloqueios: Array<{ a: string; b: string }>;
  /** Projetos que dependem do centro, direta ou indiretamente. */
  bloqueados: string[];
  /** Projetos só com indício de ligação, sem bloqueio registrado. */
  sinais: string[];
}
export function impactoNoMapa(
  entidade: string,
  impacto: ImpactResult,
  projetoDe: (id: string) => string | null | undefined,
): ImpactoNoMapa | null {
  const centro = projetoDe(entidade);
  if (!centro) return null;
  const bloqueios = new Map<string, { a: string; b: string }>();
  const bloqueados = new Set<string>();
  for (const { ids } of impacto.paths) {
    const vilas = ids.map(projetoDe);
    vilas.forEach((b, i) => {
      const a = vilas[i - 1];
      if (b && b !== centro) bloqueados.add(b);
      if (a && b && a !== b) bloqueios.set(`${a}\n${b}`, { a, b });
    });
  }
  const sinais = new Set(impacto.signals.map(projetoDe).filter((p): p is string => !!p && p !== centro));
  for (const b of bloqueados) sinais.delete(b);
  return { centro, bloqueios: [...bloqueios.values()], bloqueados: [...bloqueados], sinais: [...sinais] };
}
