/**
 * Janelas de tempo do diário calculadas no fuso do usuário (não em UTC).
 * Antes, `today` usava `toISOString().slice(0, 10)` (data UTC): em GMT-3, depois das
 * 21h o "hoje" já virava o dia seguinte e o diário voltava vazio.
 */

export type JournalRange = 'today' | 'week';

/** Fuso padrão: `BORDO_TZ` se definido, senão o fuso do processo. */
export function defaultTimeZone(env: Record<string, string | undefined> = process.env): string {
  return env.BORDO_TZ?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Diferença (ms) entre o relógio local de `tz` e UTC no instante `at`. */
function zoneOffsetMs(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instante (UTC) em que começa o dia de `now` no fuso `tz`. */
export function startOfDayInZone(now: Date, tz: string = defaultTimeZone()): Date {
  const offset = zoneOffsetMs(now, tz);
  const local = new Date(now.getTime() + offset);
  const localMidnightAsUtc = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  );
  const guess = new Date(localMidnightAsUtc - offset);
  // Segunda passada: o offset à meia-noite pode diferir do de `now` (troca de horário de verão).
  return new Date(localMidnightAsUtc - zoneOffsetMs(guess, tz));
}

/** Limite inferior (`from`) de uma janela do diário: hoje, ou os últimos 7 dias corridos. */
export function journalFrom(
  range: JournalRange,
  now: Date = new Date(),
  tz: string = defaultTimeZone(),
): Date {
  const today = startOfDayInZone(now, tz);
  if (range === 'today') return today;
  // 6 dias antes do início de hoje = 7 dias corridos incluindo hoje.
  return startOfDayInZone(new Date(today.getTime() - 6 * 86_400_000 + 3_600_000), tz);
}
