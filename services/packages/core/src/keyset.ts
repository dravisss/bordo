/**
 * Paginação por cursor (keyset) para listagens ordenadas por `(timestamp DESC, id DESC)`.
 * O timestamp trafega como texto do próprio Postgres (`col::text`), preservando os
 * microssegundos que um `Date` do JS truncaria e que quebrariam a igualdade do cursor.
 */

import { BordoError } from './errors';

const TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?([+-]\d{2}(:?\d{2})?|Z)?$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify([ts, id]), 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): { ts: string; id: string } {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string' &&
      TS_RE.test(parsed[0]) &&
      UUID_RE.test(parsed[1])
    ) {
      return { ts: parsed[0], id: parsed[1] };
    }
  } catch {
    // cai no erro de validação abaixo
  }
  throw new BordoError('validation_error', 'Invalid cursor');
}
