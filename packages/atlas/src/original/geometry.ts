/** Geometria pura do mapa do Atlas: visão (pan/zoom), contornos, colisão de rótulos e navegação espacial. */

export interface Point {
  x: number;
  y: number;
}

/** Visão do mapa: `tela = mundo * k + (x, y)`. */
export interface View {
  k: number;
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 4;

export const toScreen = (v: View, p: Point): Point => ({ x: p.x * v.k + v.x, y: p.y * v.k + v.y });

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Enquadra `points` na área `width × height` com folga `pad` (em unidades do mundo). */
export function fitView(points: Point[], width: number, height: number, pad = 70): View {
  if (points.length === 0) return { k: 1, x: 0, y: 0 };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x0 = Math.min(...xs) - pad;
  const x1 = Math.max(...xs) + pad;
  const y0 = Math.min(...ys) - pad - 24; // espaço para o rótulo da constelação
  const y1 = Math.max(...ys) + pad + 14;
  const bw = Math.max(x1 - x0, 180);
  const bh = Math.max(y1 - y0, 140);
  const k = Math.min(width / bw, height / bh, 2.2);
  return { k, x: (width - (x0 + x1) * k) / 2, y: (height - (y0 + y1) * k) / 2 };
}

/** Zoom em torno do ponto de tela `(px, py)`, mantendo-o fixo. */
export function zoomAt(view: View, factor: number, px: number, py: number): View {
  const k = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.k * factor));
  const r = k / view.k;
  return { k, x: px - (px - view.x) * r, y: py - (py - view.y) * r };
}

/** Desloca a visão o mínimo para que `p` (mundo) fique dentro da área, sem recentralizar. */
export function ensureVisible(
  view: View,
  p: Point,
  width: number,
  height: number,
  margin = 70,
): View {
  const s = toScreen(view, p);
  let dx = 0;
  let dy = 0;
  if (s.x < margin) dx = margin - s.x;
  if (s.x > width - margin) dx = width - margin - s.x;
  if (s.y < margin) dy = margin - s.y;
  if (s.y > height - margin) dy = height - margin - s.y;
  return dx || dy ? { ...view, x: view.x + dx, y: view.y + dy } : view;
}

/**
 * Contorno arredondado (casco convexo suavizado) em torno de `points`, cada um com `pad` de folga.
 * Devolve um `d` de SVG; sem pontos, string vazia.
 */
export function hullPath(points: Point[], pad: number): string {
  if (points.length === 0) return '';
  const ring: Array<[number, number]> = [];
  for (const p of points) {
    for (let a = 0; a < 8; a++) {
      ring.push([p.x + Math.cos((a * Math.PI) / 4) * pad, p.y + Math.sin((a * Math.PI) / 4) * pad]);
    }
  }
  const sorted = ring.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [];
  for (const q of sorted) {
    while (lower.length > 1 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0)
      lower.pop();
    lower.push(q);
  }
  const upper: Array<[number, number]> = [];
  for (const q of sorted.slice().reverse()) {
    while (upper.length > 1 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0)
      upper.pop();
    upper.push(q);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  const mid = (a: [number, number], b: [number, number]): [number, number] => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  let d = '';
  hull.forEach((pt, i) => {
    const prev = hull[(i + hull.length - 1) % hull.length]!;
    const next = hull[(i + 1) % hull.length]!;
    const m1 = mid(prev, pt);
    const m2 = mid(pt, next);
    d += `${i ? 'L' : 'M'}${m1[0].toFixed(1)},${m1[1].toFixed(1)}Q${pt[0].toFixed(1)},${pt[1].toFixed(1)} ${m2[0].toFixed(1)},${m2[1].toFixed(1)}`;
  });
  return `${d}Z`;
}

export interface LabelItem {
  id: string;
  /** Centro e raio do nó, em coordenadas de tela. */
  x: number;
  y: number;
  r: number;
  w: number;
  h: number;
  /** Maior = coloca primeiro. */
  priority: number;
  /** Quando `true`, recebe mais tentativas de posição (seleção). */
  forced?: boolean;
}

export interface PlacedLabel extends Box {
  id: string;
}

/**
 * Posiciona rótulos sem colisão: tenta à direita, à esquerda, acima e abaixo do nó. `blocked`
 * contém o que já ocupa espaço (nós, títulos de constelação). Rótulo que não cabe em lugar
 * nenhum é omitido; seleção tenta mais posições, sem forçar colisão.
 */
export function placeLabels(
  items: LabelItem[],
  blocked: Box[],
  width: number,
  height: number,
): PlacedLabel[] {
  const placed: Box[] = [...blocked];
  const out: PlacedLabel[] = [];
  for (const it of [...items].sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1))) {
    const candidates: Box[] = [
      { x: it.x + it.r + 6, y: it.y - it.h / 2, w: it.w, h: it.h },
      { x: it.x - it.r - 6 - it.w, y: it.y - it.h / 2, w: it.w, h: it.h },
      { x: it.x - it.w / 2, y: it.y - it.r - it.h - 3, w: it.w, h: it.h },
      { x: it.x - it.w / 2, y: it.y + it.r + 4, w: it.w, h: it.h },
    ];
    let box = candidates.find(
      (c) =>
        c.x >= 4 &&
        c.x + c.w <= width - 4 &&
        c.y >= 4 &&
        c.y + c.h <= height - 4 &&
        !placed.some((q) => overlaps(q, c)),
    );
    if (!box && it.forced) {
      // Seleção recebe mais tentativas, nunca licença para cobrir outro rótulo.
      for (const dy of [-36, 36, -64, 64]) {
        const c = {
          x: Math.max(4, Math.min(width - it.w - 4, it.x - it.w / 2)),
          y: Math.max(4, Math.min(height - it.h - 4, it.y + dy)),
          w: it.w,
          h: it.h,
        };
        if (!placed.some((q) => overlaps(q, c))) {
          box = c;
          break;
        }
      }
    }
    if (!box) continue;
    placed.push(box);
    out.push({ id: it.id, ...box });
  }
  return out;
}

export type Direction = 'left' | 'right' | 'up' | 'down';
const DIRS: Record<Direction, [number, number]> = {
  left: [-1, 0],
  right: [1, 0],
  up: [0, -1],
  down: [0, 1],
};

/** Próximo nó na direção pedida (setas do teclado): o mais próximo dentro de ~60° do eixo. */
export function spatialNeighbor<T extends Point & { id: string }>(
  from: T,
  candidates: T[],
  dir: Direction,
): T | null {
  const [dx, dy] = DIRS[dir];
  let best: T | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    if (c.id === from.id) continue;
    const vx = c.x - from.x;
    const vy = c.y - from.y;
    const d = Math.hypot(vx, vy);
    if (d === 0) continue;
    const cos = (vx * dx + vy * dy) / d;
    if (cos < 0.5) continue;
    const score = d / cos;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
