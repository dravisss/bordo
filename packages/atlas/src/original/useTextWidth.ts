let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

/** Largura de texto em pixels (canvas); resultado em cache, para a colisão de rótulos ser barata. */
export function textWidth(text: string, font: string): number {
  const key = `${font}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  ctx ??= document.createElement('canvas').getContext('2d');
  let w = text.length * 6.6;
  if (ctx) {
    ctx.font = font
      .replace('Inter', 'Inter, system-ui, sans-serif')
      .replace('Georgia', 'Georgia, serif');
    w = ctx.measureText(text).width;
  }
  if (cache.size > 2000) cache.clear();
  cache.set(key, w);
  return w;
}
