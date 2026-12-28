import assert from 'node:assert/strict';
import test from 'node:test';
import { BordoClient } from '@bordo/client';
import { isWrite, operations, readKnowledge, schemaFor } from '@bordo/client/local-knowledge';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createServer } from './server.js';
import { localKnowledgeTools } from './knowledge.js';

const reply = {
  answer: 'estado local',
  evidence: ['ev-1'],
  coverage: 'partial',
  revision: 'r2',
  facts: { path: ['a', 'b'], preview: false },
  items: [{ project_id: 'a', id: 'ev-1' }],
};

test('sem adesão válida, nenhuma consulta é exposta', () => {
  for (const raw of [undefined, '', '*', 'a,*', 'a,,b', 'a,/tmp'])
    assert.deepEqual(localKnowledgeTools(raw), []);
});
test('as consultas são de leitura e recusam escopo ausente, ampliado ou adulterado', async () => {
  const calls: Record<string, unknown>[] = [];
  const tools = localKnowledgeTools('a, b', async (input) => {
    calls.push(input);
    return reply;
  });
  const client = new BordoClient({
    baseUrl: 'http://127.0.0.1:1',
    token: 'unused',
    fetch: async () => assert.fail('HTTP não permitido'),
  });
  const server = createServer(client, tools);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(a), mcp.connect(b)]);
  try {
    const list = await mcp.listTools();
    assert.equal(list.tools.filter((t) => t.name.startsWith('knowledge_')).length, 23);
    for (const [alias, operation] of operations) {
      if (isWrite(operation)) continue;
      const candidates = {
        projects: ['a', 'b'],
        session_id: 'codex:abc',
        query: 'onde?',
        known_at: '2026-10-01T04:00:00Z',
      };
      const args = Object.fromEntries(
        Object.entries(candidates).filter(([k]) =>
          Object.hasOwn(schemaFor(operation).properties, k),
        ),
      );
      const result = await mcp.callTool({ name: 'knowledge_' + alias, arguments: args });
      assert.deepEqual(result.structuredContent, { message: reply.answer, data: reply });
      assert.deepEqual(calls.at(-1), {
        ...args,
        op: 'queryMemory',
        action: 'knowledge.v1',
        operation,
      });
    }
    for (const args of [
      {},
      { projects: [] },
      { projects: ['a', 'b', 'c'] },
      { projects: ['a'], root: 'b' },
      { projects: ['a'], action: 'write' },
      { projects: ['a'], operation: 'recordFact' },
      { projects: ['a'], private: true },
      { projects: ['a'], depth: 3 },
      { projects: ['a'], limit: 51 },
      { projects: ['a'], known_at: '2020-01-01' },
    ]) {
      await assert.rejects(mcp.callTool({ name: 'knowledge_state', arguments: args }));
    }
    assert.equal(calls.length, 23);
  } finally {
    await mcp.close();
  }
});
test('o adaptador não repassa erros crus, transcrições ou evidências fora do escopo', async () => {
  for (const raw of [
    { error: 'mensagem privada' },
    { ...reply, schema: 'result.v2' },
    { ...reply, evidence: [{ id: 'ev1' }] },
    { ...reply, items: [{ project_id: 'c' }] },
    { ...reply, items: [{ private: true }] },
    { ...reply, items: [{ messages: ['segredo'] }] },
    { ...reply, facts: { preview: 'segredo' } },
    { ...reply, facts: { paths: [['a', 'c']] } },
    { ...reply, facts: { path: '/Users/data' } },
  ]) {
    await assert.rejects(
      readKnowledge(
        'get_project_state',
        { projects: ['a', 'b'] },
        new Set(['a', 'b']),
        async () => raw,
      ),
      { message: 'Consulta local indisponível neste escopo.' },
    );
  }
});

test('escrita local exige opt-in, escopo explícito e chave', async () => {
  const mock = async () => ({ answer: 'ok', evidence: [], records: [] });
  assert(!localKnowledgeTools('a,b', mock).some((t) => t.name === 'knowledge_record_outcome'));
  const all = localKnowledgeTools('a,b', mock, true);
  assert.equal(all.length, 26);
  const tool = all.find((t) => t.name === 'knowledge_record_outcome')!;
  const args = { projects: ['a'], agent: 'Codex', text: 'Verificado' };
  await assert.rejects(async () => tool.run(args));
  await assert.rejects(async () => tool.run({ ...args, key: 'x', projects: ['b', 'a'] }));
  await assert.rejects(async () => tool.run({ ...args, key: 'x', projects: ['c'] }));
  assert.deepEqual(await tool.run({ ...args, key: 'x' }), { message: 'ok', data: await mock() });
});
test('descoberta usa apenas os IDs habilitados e bloqueia o alvo fora do escopo', async () => {
  const scope = new Set(['a', 'b']);
  const result = await readKnowledge(
    'resolve_project',
    { path: '/workspace/test' },
    scope,
    async (input) => {
      assert.deepEqual(input.projects, ['a', 'b']);
      return { answer: 'ok', evidence: [], records: [{ projectId: 'a', excerpt: 'trecho' }] };
    },
  );
  assert.deepEqual(result.records, [{ projectId: 'a', snippet: 'trecho' }]);
  await assert.rejects(
    readKnowledge('get_connections', { projects: ['a'] }, scope, async () => ({
      answer: 'ok',
      evidence: [],
      records: [{ projectId: 'a', targetProjectId: 'b' }],
    })),
  );
});
