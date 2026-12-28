/**
 * Configuração da API a partir de variáveis de ambiente (ver `.env.example`).
 * Segredos nunca são logados e nunca entram no git.
 */

import type { PgConfig } from '@bordo/core';

import { parseTokens } from './auth';
import type { TokenSpec } from './auth';

export const SERVICE_NAME = 'bordo-api';
export const API_VERSION = '0.1.0';
export const DEFAULT_PORT = 3300;
/** Token padrão usado apenas para desenvolvimento; produção deve definir `BORDO_TOKEN`. */
export const DEFAULT_TOKEN = 'change-me';

export interface ApiConfig {
  host: string;
  port: number;
  token: string;
  /** Tokens nomeados com escopo (`BORDO_TOKENS=nome:ro|rw:token,...`). */
  tokens: TokenSpec[];
  trustProxy: boolean;
  corsOrigins: string[];
  logLevel: string;
  pg: PgConfig;
}

function parsePort(raw: string | undefined): number {
  const port = Number(raw ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`[${SERVICE_NAME}] PORT inválida: "${raw}"`);
  }
  return port;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const tokens = parseTokens(env.BORDO_TOKENS);
  // O token de desenvolvimento só vale quando nenhum outro segredo foi configurado.
  const token = env.BORDO_TOKEN?.trim() ?? (tokens.length > 0 ? '' : DEFAULT_TOKEN);
  const corsOrigins = (env.BORDO_CORS_ORIGIN ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    host: env.HOST?.trim() || '127.0.0.1',
    port: parsePort(env.PORT),
    token,
    tokens,
    trustProxy: /^(1|true|yes)$/i.test(env.BORDO_TRUST_PROXY?.trim() ?? ''),
    corsOrigins,
    logLevel: env.BORDO_LOG_LEVEL?.trim() || 'info',
    pg: {
      host: env.BORDO_PG_HOST ?? 'localhost',
      port: Number(env.BORDO_PG_PORT ?? '5433'),
      user: env.BORDO_PG_USER ?? 'bordo',
      password: env.BORDO_PG_PASSWORD ?? 'bordo',
      database: env.BORDO_PG_DB ?? 'bordo',
    },
  };
}
