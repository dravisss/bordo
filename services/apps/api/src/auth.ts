/**
 * Autenticação: registro de tokens (com escopo) e sessão por cookie HttpOnly.
 *
 * - `BORDO_TOKEN` continua valendo (cliente `default`, escopo `rw`).
 * - `BORDO_TOKENS="cli:rw:tokenA,leitor:ro:tokenB"` adiciona tokens nomeados. Vários tokens
 *   ativos ao mesmo tempo permitem rotação sem downtime: adicione o novo, migre os clientes,
 *   remova o antigo.
 * - `POST /api/v1/session` troca um token válido por um cookie `HttpOnly; SameSite=Strict`,
 *   para a SPA não precisar guardar o token em `localStorage`/URL.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

import { BordoError } from '@bordo/core';

export type Scope = 'ro' | 'rw';

export interface TokenSpec {
  name: string;
  scope: Scope;
  token: string;
}

export const SESSION_COOKIE = 'bordo_session';
/** Header exigido em requisições que mutam estado autenticadas por cookie (força preflight CORS). */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'bordo';
export const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30;

/** Interpreta `nome:escopo:token` separados por vírgula. Falha cedo, sem ecoar o segredo. */
export function parseTokens(raw: string | undefined): TokenSpec[] {
  const out: TokenSpec[] = [];
  for (const [i, entry] of (raw ?? '').split(',').entries()) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const [name, scope, ...rest] = trimmed.split(':');
    const token = rest.join(':');
    if (!name || (scope !== 'ro' && scope !== 'rw') || !token) {
      throw new Error(`BORDO_TOKENS: entrada ${i + 1} inválida (formato nome:ro|rw:token)`);
    }
    if (out.some((t) => t.name === name)) {
      throw new Error(`BORDO_TOKENS: nome duplicado "${name}"`);
    }
    out.push({ name, scope, token });
  }
  return out;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Comparação em tempo constante (evita timing attack no token). */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

export class TokenRegistry {
  private readonly specs: Array<TokenSpec & { hash: Buffer }>;

  constructor(specs: TokenSpec[]) {
    this.specs = specs.filter((s) => s.token !== '').map((s) => ({ ...s, hash: digest(s.token) }));
  }

  get size(): number {
    return this.specs.length;
  }

  /** Percorre todos os tokens sem interromper no primeiro acerto (tempo independente do resultado). */
  match(candidate: string): TokenSpec | null {
    const hash = digest(candidate);
    let found: TokenSpec | null = null;
    for (const spec of this.specs) {
      if (timingSafeEqual(hash, spec.hash) && found === null) {
        found = { name: spec.name, scope: spec.scope, token: spec.token };
      }
    }
    return found;
  }
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function sessionCookie(token: string, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_S}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export function clearedSessionCookie(secure: boolean): string {
  return [
    `${SESSION_COOKIE}=`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    'Max-Age=0',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

/** Limitador de tentativas de login por chave (IP), em memória. */
export class AttemptLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max = 10,
    private readonly windowMs = 60_000,
  ) {}

  /** Registra uma tentativa; lança `rate_limited` (429) ao exceder. */
  hit(key: string, now = Date.now()): void {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 1000) this.prune(now);
    if (recent.length > this.max) {
      throw new BordoError('rate_limited', 'Too many attempts, try again later');
    }
  }

  private prune(now: number): void {
    for (const [key, times] of this.hits) {
      if (times.every((t) => now - t >= this.windowMs)) this.hits.delete(key);
    }
  }
}
