import type { Folha } from './folha';
import type { Alvo, Area, Retrato } from './retrato';

/** Um agente na vila: o que o boneco faz e o que a etiqueta diz. */
export interface Morador {
  h: string;
  faz: 'work' | 'rest' | 'idle';
  /** Estado ao vivo; sem ele, o boneco segue a última sessão. */
  e?: string;
  n: number;
  texto: string;
}
export interface Cena {
  atualiza(r: Retrato): void;
  moradores(l: Morador[]): void;
  /** Aproxima de um prédio; `null` mostra a vila inteira. */
  ajusta(): void;
  foca(a: Area | null, ja?: boolean): void;
  /** Volta um nível dentro do quadro; falso se já estava no painel. */
  volta(): boolean;
  /** Percorre as marcas do quadro em foco. */
  seta(d: 1 | -1): void;
  entra(): void;
  noite(sim: boolean): void;
  fim(): void;
  raioX(): any;
}
export function criaCena(op: {
  palco: HTMLElement;
  rotulos: HTMLElement;
  dados: Retrato;
  /** Harnesses que têm boneco na vila. */
  bonecos: string[];
  habitat: string;
  noite: boolean;
  /** Pedaço do palco sem nada por cima: esquerda, topo, direita, base, em pixels. */
  livre: () => [number, number, number, number];
  /** Áreas em que o Bordo põe a própria interface sobre o papel do quadro. */
  vivas?: Area[];
  ao: {
    /** Onde está o papel do quadro vivo em foco; `null` quando não há um. */
    folha?: (f: Folha | null) => void;
    area?: (a: Area) => void;
    abre?: (alvo: Alvo) => void;
    morador?: (h: string) => void;
    /** Frase do quadro em foco, para leitor de tela. */
    fala?: (texto: string) => void;
  };
}): Cena;
