/** Tempo do Atlas: mapeia o slider para datas, gera marcas de mês e quadros do playback. Funções puras. */

export const DAY_MS = 86_400_000;

export interface Window {
  label: string;
  days: number;
}
/** Janela de mudança: quanto tempo para trás conta como "novo" e como "o que mudou". */
export const WINDOWS: readonly Window[] = [
  { label: '14 dias', days: 14 },
  { label: '1 mês', days: 30 },
  { label: '3 meses', days: 91 },
];

const pad = (n: number): string => String(n).padStart(2, '0');

/** `YYYY-MM-DD` no fuso local (a mesma chave que o hash e a API usam em `at`). */
export function dayString(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Meio-dia local do dia (evita virar o dia por causa de fuso/horário de verão). */
export function parseDay(s: string | null | undefined): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y!, m! - 1, d!, 12, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Posição 0..1 do slider → dia no eixo [start, end]; 1 (ou além) = hoje (`null`). */
export function sliderToAt(v: number, start: Date, end: Date): string | null {
  if (v >= 0.999) return null;
  const t = start.getTime() + Math.max(0, v) * (end.getTime() - start.getTime());
  return dayString(new Date(t));
}

/** Dia (ou `null` = hoje) → posição 0..1 no eixo. */
export function atToSlider(at: string | null, start: Date, end: Date): number {
  const d = parseDay(at);
  if (!d) return 1;
  const span = end.getTime() - start.getTime();
  if (span <= 0) return 1;
  return Math.max(0, Math.min(1, (d.getTime() - start.getTime()) / span));
}

const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

/** Marcas de início de mês dentro do eixo (posição 0..1). Com eixo longo, só meses alternados/trimestres. */
export function monthTicks(
  start: Date,
  end: Date,
  maxTicks = 8,
): Array<{ pos: number; label: string }> {
  const span = end.getTime() - start.getTime();
  if (span <= 0) return [];
  const all: Array<{ pos: number; label: string; month: number }> = [];
  all.push({ pos: 0, label: MONTHS[start.getMonth()]!, month: start.getMonth() });
  const c = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  while (c.getTime() < end.getTime()) {
    all.push({
      pos: (c.getTime() - start.getTime()) / span,
      label: MONTHS[c.getMonth()]!,
      month: c.getMonth(),
    });
    c.setMonth(c.getMonth() + 1);
  }
  const step = Math.max(1, Math.ceil(all.length / maxTicks));
  return all.filter((_, i) => i % step === 0).map(({ pos, label }) => ({ pos, label }));
}

/** Largura do pincel da janela, como fração do eixo. */
export function brushSpan(win: Window, start: Date, end: Date): number {
  const span = end.getTime() - start.getTime();
  return span <= 0 ? 0 : Math.min(1, (win.days * DAY_MS) / span);
}

/** Quadros do playback: um por semana do começo até hoje; o último é `null` (hoje). */
export function playbackFrames(start: Date, end: Date, stepDays = 7): Array<string | null> {
  const out: Array<string | null> = [];
  for (
    let t = start.getTime();
    t < end.getTime() - stepDays * DAY_MS * 0.5;
    t += stepDays * DAY_MS
  ) {
    out.push(dayString(new Date(t)));
  }
  out.push(null);
  return out;
}

/** "15 ago 2026" — rótulo curto de um dia. */
export function shortDay(day: string): string {
  const d = parseDay(day);
  if (!d) return day;
  return `${d.getDate()} ${MONTHS[d.getMonth()]!.toLowerCase()} ${d.getFullYear()}`;
}

function validObservationDay(day: string): boolean {
  const candidate = new Date(`${day}T15:00:00.000Z`);
  return Number.isFinite(candidate.getTime()) && candidate.toISOString().slice(0, 10) === day;
}

/** Mesma data da projeção SQL; sem observação válida, mantém a data de registro. */
export function eventTime(e: {
  type: string;
  metadata: Record<string, unknown>;
  created_at: string;
}): string {
  if (e.type !== 'historical.note') return e.created_at;
  const precise = e.metadata.observed_at;
  if (
    typeof precise === 'string' &&
    /^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/.test(precise) &&
    validObservationDay(precise.slice(0, 10)) &&
    Number.isFinite(Date.parse(precise))
  )
    return new Date(precise).toISOString();
  const day = e.metadata.observed_date;
  if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const candidate = new Date(`${day}T15:00:00.000Z`);
    if (Number.isFinite(candidate.getTime()) && candidate.toISOString().slice(0, 10) === day)
      return candidate.toISOString();
  }
  return e.created_at;
}

/** Começo do mês em que os registros deixam de ser esparsos (3% do total já aconteceu). */
export function inicioDenso(a: {
  domain: { start: string; end: string };
  buckets: ReadonlyArray<{ start: string; count: number }>;
}): Date {
  const start = new Date(a.domain.start);
  const total = a.buckets.reduce((s, b) => s + b.count, 0);
  let soma = 0;
  for (const b of a.buckets) {
    soma += b.count;
    if (soma < total * 0.03) continue;
    const d = new Date(b.start);
    const mes = new Date(d.getFullYear(), d.getMonth(), 1);
    // um eixo curto demais esconde o contexto: no mínimo três meses
    const teto = new Date(new Date(a.domain.end).getTime() - 91 * DAY_MS);
    return new Date(Math.max(start.getTime(), Math.min(mes.getTime(), teto.getTime())));
  }
  return start;
}
