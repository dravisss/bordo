import type { Agentes, Mapa } from './dados';

export interface Destaque {
  /** Projetos acesos; `null` acende todos. */
  on: Set<string> | null;
  /** Prioridade extra do nome de cada projeto. */
  peso: Record<string, number>;
  /** Mostra o nome de todos os projetos acesos, em qualquer distância. */
  todos: boolean;
  /** Nomes que aparecem em qualquer distância. */
  nomes?: Set<string>;
}
/** Uma ligação desenhada como arco entre duas vilas. */
export interface Fio {
  id: string;
  a: string;
  b: string;
  cor: string;
  /** Espessura em pixels. */
  larg: number;
  traco?: boolean;
  forte?: boolean;
}
export interface Motor {
  monta(
    mapa: Mapa,
    estado?: { agentes?: Agentes | null; filtro?: Destaque; sel?: string | null; fios?: Fio[] },
  ): Promise<boolean>;
  atualiza(mapa: Mapa): void;
  agentes(e: Agentes | null): void;
  filtra(d: Destaque): void;
  escolhe(id: string | null, voa?: boolean): void;
  liga(fios: Fio[]): void;
  par(a: string, b: string): void;
  /** Enquadra várias vilas de uma vez. */
  grupo(ids: string[]): void;
  aponta(id: string | null): void;
  foca(territorio: string | null): void;
  tudo(): void;
  regiao(territorio: string): void;
  noite(sim: boolean): void;
  planta(sim: boolean): void;
  tamanho(): void;
  pausa(sim: boolean): void;
  mover(sim: boolean): void;
  fim(): void;
  raioX(): { mundo: any; renderer: any; scene: any; camera: any; ctl: any; frame: (dt: number) => void };
}
export const COR: Record<string, string>;
export function criaMotor(op: {
  palco: HTMLElement;
  rotulos: HTMLElement;
  /** Pasta dos objetos assados, com barra no fim. */
  assets: string;
  /** Área livre de painéis dentro do palco: esquerda, topo, direita, base. */
  livre: () => [number, number, number, number];
  ao: {
    projeto?: (id: string | null) => void;
    /** Clique duplo numa vila. */
    entra?: (id: string) => void;
    fio?: (id: string) => void;
    regiao?: (id: string) => void;
    sobre?: (id: string | null) => void;
    mira?: (territorio: string | null) => void;
    destino?: (territorio: string) => void;
  };
}): Promise<Motor>;
