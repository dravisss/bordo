/**
 * Montagem da aplicação Fastify (auth, CORS, observabilidade, erros; rotas em `routes.ts`).
 * `buildApp` é pura (não abre porta) para permitir testes via `app.inject()`.
 */

import { randomUUID } from 'node:crypto';

import cors from '@fastify/cors';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';

import { BordoError } from '@bordo/core';
import type { BordoCore } from '@bordo/core';
import type { HermesAdapter } from '@bordo/hermes';

import { CSRF_HEADER, CSRF_VALUE, SESSION_COOKIE, TokenRegistry, readCookie } from './auth';
import type { Scope, TokenSpec } from './auth';
import { errorEnvelope, mapError } from './errors';
import { originFromRequest } from './http';
import { Metrics } from './metrics';
import { OpenApiCollector } from './openapi';
import { registerApiRoutes } from './routes';
import { namedResultSchemas, namedSchemas } from './schemas';

export const API_PREFIX = '/api/v1';

declare module 'fastify' {
  interface FastifyRequest {
    /** Nome do cliente autenticado (`default` para `BORDO_TOKEN`). */
    authClient?: string;
    authScope?: Scope;
  }
  interface FastifySchema {
    /** Metadados usados só pela geração de OpenAPI. */
    summary?: string;
    tags?: string[];
    'x-paginated'?: boolean;
  }
}

export interface BuildAppOptions {
  core: BordoCore;
  /** Token legado (`BORDO_TOKEN`): cliente `default`, escopo `rw`. Vazio = desabilitado. */
  token: string;
  /** Tokens nomeados adicionais (`BORDO_TOKENS`), com escopo `ro`/`rw`. */
  tokens?: TokenSpec[];
  version?: string;
  /** Origens CORS permitidas. Vazio = CORS fechado (default). */
  corsOrigins?: string[];
  logger?: boolean | { level: string };
  hermes?: HermesAdapter;
  /** Confia em `X-Forwarded-*` (atrás de nginx/proxy): IP do cliente e cookie `Secure`. */
  trustProxy?: boolean;
}

const SAFE_METHODS = new Set(['GET', 'HEAD']);
const ALL_SCHEMAS = [...namedSchemas, ...namedResultSchemas];

function pathOf(url: string | undefined): string {
  return (url ?? '').split('?')[0] ?? '';
}

function assemble(opts: BuildAppOptions): { app: FastifyInstance; openapi: OpenApiCollector } {
  const { core } = opts;
  const version = opts.version ?? '0.1.0';
  const registry = new TokenRegistry([
    ...(opts.token ? [{ name: 'default', scope: 'rw' as const, token: opts.token }] : []),
    ...(opts.tokens ?? []),
  ]);
  const metrics = new Metrics();
  const openapi = new OpenApiCollector();

  const app = Fastify({
    logger: opts.logger ?? false,
    genReqId: () => randomUUID(),
    trustProxy: opts.trustProxy ?? false,
  });

  // Corpo JSON vazio com `Content-Type: application/json` (ex.: POST de ação sem payload) é
  // aceito como "sem corpo"; JSON inválido continua sendo 400 e a proteção contra
  // prototype poisoning do parser padrão é mantida.
  const parseJson = app.getDefaultJsonParser('error', 'error');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (String(body).trim() === '') return done(null, undefined);
    parseJson(request, String(body), done);
  });

  for (const schema of ALL_SCHEMAS) app.addSchema(schema);
  openapi.attach(app);

  // CORS configurável; default fechado (sem origens → nenhum header CORS).
  const origins = opts.corsOrigins ?? [];
  if (origins.length > 0) {
    void app.register(cors, {
      origin: origins,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'X-Bordo-Agent',
        'X-Bordo-Host',
        'X-Bordo-Origin',
        'X-Requested-With',
      ],
      exposedHeaders: ['X-Next-Cursor', 'X-Request-Id'],
    });
  }

  // Rotas sem token: liveness/readiness e a troca/limpeza da sessão (que valida o próprio corpo).
  const isPublic = (method: string, path: string): boolean =>
    path === '/health' ||
    path === '/ready' ||
    (path === `${API_PREFIX}/session` && (method === 'POST' || method === 'DELETE'));

  // Auth: `Authorization: Bearer` (tem precedência) ou cookie de sessão. A checagem não toca o banco.
  app.addHook('onRequest', async (request, reply) => {
    void reply.header('x-request-id', request.id);
    if (request.method === 'OPTIONS') return; // preflight CORS não carrega credenciais
    if (isPublic(request.method, pathOf(request.url))) return;

    const auth = request.headers.authorization;
    let viaCookie = false;
    let candidate: string | undefined;
    if (auth) {
      candidate = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length) : undefined;
    } else {
      candidate = readCookie(request.headers.cookie, SESSION_COOKIE);
      viaCookie = candidate !== undefined;
    }
    const spec = candidate === undefined ? null : registry.match(candidate);
    if (!spec) throw new BordoError('unauthorized', 'Missing or invalid token');

    const mutates = !SAFE_METHODS.has(request.method);
    if (mutates && spec.scope === 'ro') {
      throw new BordoError('forbidden', 'This token is read-only');
    }
    // Cookie é enviado automaticamente pelo navegador: exige header customizado (CSRF).
    if (mutates && viaCookie && request.headers[CSRF_HEADER] !== CSRF_VALUE) {
      throw new BordoError('forbidden', `Missing ${CSRF_HEADER} header`);
    }
    request.authClient = spec.name;
    request.authScope = spec.scope;
  });

  // Observabilidade mínima (doc 10 §11): log estruturado + métricas por rota (padrão, não URL).
  app.addHook('onResponse', async (request, reply) => {
    const origin = originFromRequest(request);
    const route = request.routeOptions?.url ?? 'unmatched';
    metrics.observe(request.method, route, reply.statusCode, reply.elapsedTime / 1000);
    request.log.info(
      {
        reqId: request.id,
        method: request.method,
        route: pathOf(request.url),
        status: reply.statusCode,
        durationMs: reply.elapsedTime,
        client: request.authClient,
        agent: origin.agent,
        host: origin.host,
        origin: origin.origin,
      },
      'request',
    );
  });

  app.setNotFoundHandler((_request, reply) => {
    void reply.code(404).send(errorEnvelope('not_found', 'Not found'));
  });

  app.setErrorHandler((error, request, reply) => {
    const mapped = mapError(error);
    // Erro sanitizado em log (sem stack, sem token); detalhe interno fica no servidor.
    request.log.error(
      {
        reqId: request.id,
        err: {
          code: mapped.code,
          message: error instanceof Error ? error.message : String(error),
        },
      },
      'request error',
    );
    void reply.code(mapped.status).send(errorEnvelope(mapped.code, mapped.message, mapped.details));
  });

  app.get('/health', { schema: { summary: 'Liveness', tags: ['ops'] } }, async () => ({
    status: 'ok',
    version,
  }));

  app.get(
    '/ready',
    { schema: { summary: 'Readiness (verifica o banco)', tags: ['ops'] } },
    async (_request, reply) => {
      try {
        await core.ping();
        return { status: 'ok', version };
      } catch {
        return reply.code(503).send({ status: 'unavailable', version });
      }
    },
  );

  app.get(
    '/metrics',
    { schema: { summary: 'Métricas Prometheus', tags: ['ops'] } },
    async (_request, reply) => {
      void reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8');
      return metrics.render();
    },
  );

  app.get(`${API_PREFIX}/openapi.json`, async () =>
    openapi.build({ version, components: ALL_SCHEMAS }),
  );

  void app.register(registerApiRoutes, { prefix: API_PREFIX, core, hermes: opts.hermes, registry });

  return { app, openapi };
}

export function buildApp(opts: BuildAppOptions): FastifyInstance {
  return assemble(opts).app;
}

/** Documento OpenAPI do contrato atual (usado por `pnpm openapi` e pelo teste de drift). */
export async function openapiDocument(version = '0.1.0'): Promise<Record<string, unknown>> {
  const core = {} as BordoCore;
  const { app, openapi } = assemble({ core, token: 'openapi', version });
  await app.ready();
  const doc = openapi.build({ version, components: ALL_SCHEMAS });
  await app.close();
  return doc;
}
