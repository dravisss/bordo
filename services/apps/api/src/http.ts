/**
 * Helpers de parsing/validação de entrada na fronteira HTTP.
 * Validação estrutural fica aqui; regras de domínio ficam no core (nunca
 * duplicadas na API).
 */

import { BordoError, SEARCH_TYPES } from '@bordo/core';
import type { OriginContext, SearchType } from '@bordo/core';
import type { FastifyRequest } from 'fastify';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Identidade de origem (X-Bordo-Agent / X-Bordo-Host / X-Bordo-Origin). */
export function originFromRequest(req: FastifyRequest): OriginContext {
  const get = (name: string): string | null => {
    const value = req.headers[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
  };
  return {
    agent: get('x-bordo-agent'),
    host: get('x-bordo-host'),
    origin: get('x-bordo-origin'),
  };
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/** Valida um id de rota/corpo; lança `validation_error` se não for UUID. */
export function parseId(value: unknown, field = 'id'): string {
  if (typeof value !== 'string' || !isUuid(value)) {
    throw new BordoError('validation_error', `Invalid ${field}: ${String(value)}`);
  }
  return value;
}

/**
 * Valida um id opcional distinguindo ausente (`undefined`), nulo (`null`) e
 * presente (string UUID). Essencial para PATCH onde `project_id: null` solta a
 * tarefa (doc 09 §7 e MCP §13).
 */
export function parseOptionalId(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return parseId(value, field);
}

/** Limita e valida um `limit` de listagem (string vinda do querystring). */
export function parseLimit(raw: unknown, fallback: number, max = 200): number {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return fallback;
  return Math.min(n, max);
}

/** Parseia `types` (comma-separated) de `/search`, validando contra o core. */
export function parseTypes(raw: unknown): SearchType[] {
  if (raw === undefined || raw === '') return [...SEARCH_TYPES];
  const parts = String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return [...SEARCH_TYPES];
  const valid = parts.filter((t): t is SearchType =>
    (SEARCH_TYPES as readonly string[]).includes(t),
  );
  if (valid.length !== parts.length) {
    throw new BordoError('validation_error', `Invalid types: ${String(raw)}`);
  }
  return valid;
}

/** Parseia um parâmetro de data ISO 8601; lança `validation_error` se inválido. */
export function parseDateParam(raw: unknown, name: string): Date | undefined {
  if (raw === undefined || raw === '') return undefined;
  const value = String(raw);
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new BordoError('validation_error', `Invalid ${name}: ${value}`);
  return new Date(time);
}
