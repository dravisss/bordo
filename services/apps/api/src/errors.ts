/**
 * Envelope de erro padronizado (doc 09 §2):
 *   { error: { code, message, details } }
 * Códigos: validation_error, unauthorized, forbidden, not_found, conflict,
 * invalid_state, rate_limited, internal_error (+ hermes_*).
 */

import { BordoError } from '@bordo/core';
import type { FastifyError } from 'fastify';

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details: Record<string, unknown>;
  };
}

/** Mapeia códigos de erro canônicos para status HTTP. */
export const STATUS_BY_CODE: Record<string, number> = {
  validation_error: 400,
  unauthorized: 401,
  forbidden: 403,
  rate_limited: 429,
  not_found: 404,
  project_not_found: 404,
  conflict: 409,
  invalid_state: 422,
  internal_error: 500,
  hermes_unavailable: 503,
  hermes_error: 502,
};

export function errorEnvelope(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): ErrorEnvelope {
  return { error: { code, message, details } };
}

export interface MappedError {
  status: number;
  code: string;
  message: string;
  details: Record<string, unknown>;
}

/**
 * Converte qualquer erro em um `MappedError` com código canônico e status HTTP.
 * Nunca vaza mensagem interna de erros inesperados para o cliente.
 */
export function mapError(err: unknown): MappedError {
  if (err instanceof BordoError) {
    return {
      status: STATUS_BY_CODE[err.code] ?? 500,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }

  const fe = err as FastifyError;

  // Falha de validação de schema do Fastify (Ajv).
  if (fe.validation) {
    return {
      status: 400,
      code: 'validation_error',
      message: 'Request validation failed',
      details: { errors: fe.validation },
    };
  }

  // Body JSON inválido, payload grande demais, etc. — tudo 400 com código canônico.
  if (fe.statusCode === 400) {
    return { status: 400, code: 'validation_error', message: fe.message, details: {} };
  }

  if (fe.statusCode === 404) {
    return { status: 404, code: 'not_found', message: 'Not found', details: {} };
  }

  // Qualquer outro erro inesperado é sanitizado para o cliente.
  return { status: 500, code: 'internal_error', message: 'Internal server error', details: {} };
}
