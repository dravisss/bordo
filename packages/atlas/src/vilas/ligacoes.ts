/** O que liga um projeto a outro, com a prova: relações declaradas, memória do Bordo e Graphiti. */
import type { MemoryEdge, Project, SessionRecord } from '@bordo/domain';
import type { GraphEdge, Relation } from '../original/types';
import { network, type Change, type Kind, type Proof, type Snapshot } from '../universeModel';

export type TipoLigacao = Kind | 'consulta';
export type Prova = Omit<Proof, 'kind'> & { kind: TipoLigacao };
export interface Ligado {
  id: string;
  a: string;
  b: string;
  provas: Prova[];
  tipos: TipoLigacao[];
  forca: number;
}
export interface TemaComum {
  id: string;
  nome: string;
  tipo: 'session' | 'tag';
  projetos: Set<string>;
}

export const TIPOS: Record<TipoLigacao, { nome: string; cor: string; peso: number }> = {
  declared: { nome: 'Declarada', cor: '#c2452a', peso: 6 },
  semantic: { nome: 'Afinidade por IA', cor: '#7a55b8', peso: 2 },
  derived: { nome: 'Memória do Bordo', cor: '#2c7a5c', peso: 2 },
  session: { nome: 'Tema no Graphiti', cor: '#2b74a6', peso: 1 },
  consulta: { nome: 'Consulta de temas', cor: '#b5790a', peso: 1.5 },
  tag: { nome: 'Tag em comum', cor: '#8a7b62', peso: 0.25 },
};
export const ORDEM_TIPOS = Object.keys(TIPOS) as TipoLigacao[];

export const chaveLigacao = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

export interface EntradaLigacoes {
  /** Resposta do Graphiti; sem ela valem só as relações do próprio Bordo. */
  snapshot?: Snapshot | null;
  projects: Project[];
  sessions: SessionRecord[];
  relations: Relation[];
  memory: MemoryEdge[];
  /** Arestas da consulta de temas aberta na ficha. */
  consulta?: GraphEdge[];
  /** Só o que já estava registrado até este instante, em segundos. */
  corte?: number | null;
}

export function liga(e: EntradaLigacoes): Ligado[] {
  const ate = e.corte == null ? Infinity : e.corte * 1000;
  const antes = (iso: string) => ate === Infinity || Date.parse(iso) <= ate;
  const s = e.snapshot;
  const data: Snapshot = {
    ...s,
    projects: s?.projects ?? e.projects.map((p) => p.id),
    mentions: (s?.mentions ?? []).filter((m) => antes(m.at)),
    semantic: (s?.semantic ?? []).filter((x) => antes(x.left.at) && antes(x.right.at)),
    engine: s?.engine ?? '',
  };
  const { pairs } = network(
    data,
    e.projects,
    e.sessions,
    e.relations.filter((r) => antes(r.updated_at)),
    e.memory.filter((m) => antes(m.createdAt)),
  );
  const m = new Map<string, Ligado>();
  const poe = (a: string, b: string, provas: Prova[]) => {
    const id = chaveLigacao(a, b);
    const l = m.get(id) ?? { id, a, b, provas: [], tipos: [], forca: 0 };
    l.provas.push(...provas);
    m.set(id, l);
  };
  for (const p of pairs) poe(p.a, p.b, p.proofs);
  for (const c of e.consulta ?? [])
    poe(c.source, c.target, [
      { kind: 'consulta', from: c.source, to: c.target, label: c.evidence.join(' · ') },
    ]);
  for (const l of m.values()) {
    l.provas.sort((x, y) => ORDEM_TIPOS.indexOf(x.kind) - ORDEM_TIPOS.indexOf(y.kind));
    l.tipos = [...new Set(l.provas.map((p) => p.kind))];
    // muitas provas do mesmo tipo contam até três: volume não vira certeza
    l.forca = l.tipos.reduce((n, t) => {
      const ps = l.provas.filter((p) => p.kind === t);
      return (
        n + TIPOS[t].peso * Math.min(3, ps.length) + (t === 'semantic' && ps.some((p) => p.reviewed) ? 2 : 0)
      );
    }, 0);
  }
  return [...m.values()].sort((a, b) => b.forca - a.forca || a.id.localeCompare(b.id));
}

/** Fica só com as provas dos tipos escolhidos; ligação sem prova some. */
export function soTipos(l: Ligado[], tipos: ReadonlySet<TipoLigacao>): Ligado[] {
  return l.flatMap((x) => {
    const provas = x.provas.filter((p) => tipos.has(p.kind));
    return provas.length ? [{ ...x, provas, tipos: x.tipos.filter((t) => tipos.has(t)) }] : [];
  });
}

/** Assuntos presentes em dois projetos ou mais: do Graphiti primeiro, depois tags. */
export function temasComuns(l: Ligado[]): TemaComum[] {
  const m = new Map<string, TemaComum>();
  for (const x of l)
    for (const p of x.provas) {
      if (p.kind !== 'session' && p.kind !== 'tag') continue;
      const id = `${p.kind}:${p.label}`;
      const t = m.get(id) ?? { id, nome: p.label, tipo: p.kind, projetos: new Set<string>() };
      t.projetos.add(x.a).add(x.b);
      m.set(id, t);
    }
  return [...m.values()].sort(
    (a, b) =>
      a.tipo.localeCompare(b.tipo) || b.projetos.size - a.projetos.size || a.nome.localeCompare(b.nome),
  );
}

/** Mudanças de rumo que a memória encontrou entre conversas do projeto, da mais nova para a mais antiga. */
export function mudancasDe(s: Snapshot | null | undefined, projeto: string, corte?: number | null): Change[] {
  const ate = corte == null ? Infinity : corte * 1000;
  return (s?.coverage?.[projeto]?.changes ?? [])
    .filter((c) => ate === Infinity || Date.parse(c.end) <= ate)
    .sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
}
