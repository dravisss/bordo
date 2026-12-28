import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { PROJECT_STATUSES, TASK_STATUSES } from '@bordo/core';

import { openapiDocument } from './app';

const DOC_PATH = fileURLToPath(new URL('../../../docs/openapi.json', import.meta.url));

type Doc = {
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
  components: { schemas: Record<string, { properties?: Record<string, { enum?: string[] }> }> };
};

test('OpenAPI cobre as rotas do contrato e os enums vêm do core', async () => {
  const doc = (await openapiDocument()) as unknown as Doc;
  const routes = Object.entries(doc.paths).flatMap(([path, ops]) =>
    Object.keys(ops).map((method) => `${method.toUpperCase()} ${path}`),
  );
  for (const expected of [
    'POST /api/v1/capture',
    'GET /api/v1/projects',
    'DELETE /api/v1/projects/{id}',
    'POST /api/v1/projects/{id}/archive',
    'GET /api/v1/tasks/{id}',
    'POST /api/v1/tasks/{id}/complete',
    'DELETE /api/v1/tasks/{id}',
    'POST /api/v1/tasks/{id}/unarchive',
    'GET /api/v1/journal',
    'GET /api/v1/search',
    'GET /api/v1/now',
    'POST /api/v1/session',
    'GET /ready',
    'GET /metrics',
  ]) {
    assert.ok(routes.includes(expected), `rota ausente no OpenAPI: ${expected}`);
  }
  assert.deepEqual(doc.components.schemas.Project?.properties?.status?.enum, [...PROJECT_STATUSES]);
  assert.deepEqual(doc.components.schemas.Task?.properties?.status?.enum, [...TASK_STATUSES]);
  assert.ok(doc.components.schemas.Task?.properties?.archived_at);
});

test('docs/openapi.json está em dia (rode `pnpm --filter @bordo/api openapi:write`)', async () => {
  const generated = `${JSON.stringify(await openapiDocument(), null, 2)}\n`;
  const committed = readFileSync(DOC_PATH, 'utf8');
  assert.equal(committed, generated);
});
