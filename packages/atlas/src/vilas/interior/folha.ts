/** O papel do quadro na tela: encaixa um bloco de interface nos quatro cantos do quadro 3D. */
export type Ponto = [number, number];
export interface Folha {
  /** Cantos do papel na tela: alto à esquerda, alto à direita, baixo à direita, baixo à esquerda. */
  cantos: [Ponto, Ponto, Ponto, Ponto];
  /** Quanto o quadro já chegou, de 0 a 1. */
  k: number;
  /** A câmera parou: o tamanho do bloco pode seguir o do papel. */
  parada: boolean;
}

/** `transform` que leva o retângulo de `w` × `h` aos quatro cantos, com a perspectiva do quadro. */
export function encaixa(w: number, h: number, [a, b, c, d]: Folha['cantos']): string {
  // de frente e já no tamanho certo, só desloca em pixels inteiros: o texto fica nítido
  const reto = (p: Ponto, x: number, y: number) => Math.abs(p[0] - x) < 1.2 && Math.abs(p[1] - y) < 1.2;
  if (reto(b, a[0] + w, a[1]) && reto(c, a[0] + w, a[1] + h) && reto(d, a[0], a[1] + h))
    return `translate(${Math.round(a[0])}px,${Math.round(a[1])}px)`;
  const dx1 = b[0] - c[0];
  const dx2 = d[0] - c[0];
  const dy1 = b[1] - c[1];
  const dy2 = d[1] - c[1];
  const sx = a[0] - b[0] + c[0] - d[0];
  const sy = a[1] - b[1] + c[1] - d[1];
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / det;
  const i = (dx1 * sy - sx * dy1) / det;
  const m = [
    (b[0] - a[0] + g * b[0]) / w,
    (b[1] - a[1] + g * b[1]) / w,
    0,
    g / w,
    (d[0] - a[0] + i * d[0]) / h,
    (d[1] - a[1] + i * d[1]) / h,
    0,
    i / h,
    0,
    0,
    1,
    0,
    a[0],
    a[1],
    0,
    1,
  ];
  return `matrix3d(${m.map((n) => +n.toFixed(8)).join(',')})`;
}
