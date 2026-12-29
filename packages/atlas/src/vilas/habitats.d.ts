import type { Tema } from './geografia';
/** Cenário de cada tema: chão (`g`), copas (`f`) e barranco (`t`) são as cores vistas de longe. */
export const HABITATS: Record<Tema, { g: string; f: [string, string, string]; t: string }>;
