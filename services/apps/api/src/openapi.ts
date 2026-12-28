/**
 * Gera o documento OpenAPI 3.1 a partir dos schemas das próprias rotas Fastify
 * (sem dependência extra). A contrapartida em disco é `docs/openapi.json`; um teste
 * garante que os dois não divergem.
 */

import type { FastifyInstance } from 'fastify';

import { ref } from './schemas';
import type { Schema } from './schemas';

interface RouteDoc {
  method: string;
  url: string;
  schema: Record<string, unknown>;
}

export class OpenApiCollector {
  private readonly routes: RouteDoc[] = [];

  /** Deve ser chamado ANTES de registrar as rotas. */
  attach(app: FastifyInstance): void {
    app.addHook('onRoute', (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) {
        if (method === 'HEAD' || method === 'OPTIONS') continue;
        this.routes.push({
          method: method.toLowerCase(),
          url: route.url,
          schema: (route.schema ?? {}) as Record<string, unknown>,
        });
      }
    });
  }

  build(opts: { version: string; components: Schema[] }): Record<string, unknown> {
    const errorSchema: Schema = {
      type: 'object',
      required: ['error'],
      properties: {
        error: {
          type: 'object',
          required: ['code', 'message', 'details'],
          properties: {
            code: { type: 'string' },
            message: { type: 'string' },
            details: { type: 'object', additionalProperties: true },
          },
        },
      },
    };

    const paths: Record<string, Record<string, unknown>> = {};
    const sorted = [...this.routes].sort(
      (a, b) => a.url.localeCompare(b.url) || a.method.localeCompare(b.method),
    );
    for (const route of sorted) {
      if (route.url === '/api/v1/openapi.json') continue;
      const path = route.url.replace(/:([A-Za-z_]+)/g, '{$1}');
      (paths[path] ??= {})[route.method] = operation(route);
    }

    const schemas: Record<string, unknown> = { Error: errorSchema };
    for (const component of opts.components) {
      const { $id, ...rest } = component;
      schemas[String($id)] = rest;
    }

    return rewriteRefs({
      openapi: '3.1.0',
      info: {
        title: 'Bordo API',
        version: opts.version,
        description:
          'Contrato canônico HTTP do Bordo. Autenticação: `Authorization: Bearer <token>` ou cookie de sessão (`POST /api/v1/session`). Listagens paginadas devolvem um array e o próximo cursor no header `X-Next-Cursor`.',
      },
      security: [{ bearer: [] }, { session: [] }],
      paths,
      components: {
        securitySchemes: {
          bearer: { type: 'http', scheme: 'bearer' },
          session: { type: 'apiKey', in: 'cookie', name: 'bordo_session' },
        },
        schemas,
      },
    }) as Record<string, unknown>;
  }
}

const PUBLIC_PATHS = new Set(['/health', '/ready']);

function operation(route: RouteDoc): Record<string, unknown> {
  const s = route.schema;
  const parameters: unknown[] = [];
  const addParams = (where: 'path' | 'query', schema: unknown) => {
    const obj = schema as { properties?: Record<string, unknown>; required?: string[] } | undefined;
    for (const [name, sch] of Object.entries(obj?.properties ?? {})) {
      parameters.push({
        name,
        in: where,
        required: where === 'path' || (obj?.required ?? []).includes(name),
        schema: sch,
      });
    }
  };
  addParams('path', s.params);
  addParams('query', s.querystring);
  // Parâmetros de path sem schema (rotas sem `params`): derivados da URL.
  for (const m of route.url.matchAll(/:([A-Za-z_]+)/g)) {
    if (!parameters.some((p) => (p as { name: string }).name === m[1])) {
      parameters.push({ name: m[1], in: 'path', required: true, schema: { type: 'string' } });
    }
  }

  const responses: Record<string, unknown> = {};
  const declared = (s.response ?? {}) as Record<string, Schema>;
  for (const [code, schema] of Object.entries(declared)) {
    responses[code] = {
      description: 'Sucesso',
      ...(s['x-paginated'] && code === '200'
        ? {
            headers: {
              'X-Next-Cursor': {
                description: 'Cursor da próxima página; ausente na última.',
                schema: { type: 'string' },
              },
            },
          }
        : {}),
      content: { 'application/json': { schema } },
    };
  }
  if (Object.keys(responses).length === 0) responses['200'] = { description: 'Sucesso' };

  const errorRef = { content: { 'application/json': { schema: ref({ $id: 'Error' }) } } };
  if (!PUBLIC_PATHS.has(route.url))
    responses['401'] = { description: 'Não autenticado', ...errorRef };
  if (s.body || s.params || s.querystring)
    responses['400'] = { description: 'Requisição inválida', ...errorRef };
  if (route.url.includes(':')) responses['404'] = { description: 'Não encontrado', ...errorRef };
  if (route.method !== 'get')
    responses['422'] = { description: 'Transição de estado inválida', ...errorRef };

  return {
    ...(s.summary ? { summary: s.summary } : {}),
    ...(s.tags ? { tags: s.tags } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(s.body
      ? { requestBody: { required: true, content: { 'application/json': { schema: s.body } } } }
      : {}),
    responses,
    ...(PUBLIC_PATHS.has(route.url) ? { security: [] } : {}),
  };
}

/** `{ $ref: 'Project#' }` → `{ $ref: '#/components/schemas/Project' }`, recursivamente. */
function rewriteRefs(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(rewriteRefs);
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$ref' && typeof v === 'string' && !v.startsWith('#/')) {
        out[k] = `#/components/schemas/${v.replace(/#$/, '')}`;
      } else {
        out[k] = rewriteRefs(v);
      }
    }
    return out;
  }
  return node;
}
