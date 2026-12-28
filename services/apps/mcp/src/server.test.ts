/** Testes do servidor MCP via transporte em memória (protocolo real do SDK, client falso). */
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';

import { BordoClient, BordoClientError } from '@bordo/client';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { createServer, replyToUnreadableInput } from './server.js';
import { createTools } from './tools.js';

const EXPECTED_TOOLS = [
  'capture',
  'search',
  'get_context',
  'list_projects',
  'get_project',
  'create_project',
  'update_project',
  'create_task',
  'update_task',
  'complete_task',
  'log_event',
  'get_now',
  'get_journal',
  'get_graph',
  'relate',
  'declare_constellation',
];

/** Client HTTP com `fetch` falso: registra as chamadas e responde conforme `reply`. */
function fakeClient(reply: (path: string, init: RequestInit) => Response) {
  const calls: Array<{ path: string; init: RequestInit }> = [];
  const client = new BordoClient({
    baseUrl: 'http://api',
    token: 't',
    fetch: async (url, init) => {
      const path = String(url).replace('http://api/api/v1', '');
      calls.push({ path, init: init ?? {} });
      return reply(path, init ?? {});
    },
  });
  return { client, calls };
}

async function connect(client: BordoClient) {
  const server = createServer(client);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(a), mcp.connect(b)]);
  return { mcp, close: () => mcp.close() };
}

test('expõe exatamente as 16 tools do contrato, com inputSchema', async () => {
  const { client } = fakeClient(() => new Response('{}'));
  const { mcp, close } = await connect(client);
  const { tools } = await mcp.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [...EXPECTED_TOOLS].sort());
  assert.ok(tools.every((t) => t.inputSchema.type === 'object'));
  assert.equal(createTools(client).length, 16);
  await close();
});

test('tool retorna { message, data } em content e structuredContent', async () => {
  const { client, calls } = fakeClient(() => new Response(JSON.stringify({ id: 'p1' })));
  const { mcp, close } = await connect(client);
  const res = await mcp.callTool({ name: 'get_project', arguments: { project_id: 'p1' } });
  assert.deepEqual(res.structuredContent, { message: 'Projeto carregado.', data: { id: 'p1' } });
  const text = (res.content as Array<{ text: string }>)[0]!.text;
  assert.deepEqual(JSON.parse(text), res.structuredContent);
  assert.equal(calls[0]!.path, '/projects/p1');
  await close();
});

test('update_task só envia campos presentes e preserva null explícito', async () => {
  const { client, calls } = fakeClient(() => new Response('{}'));
  const { mcp, close } = await connect(client);
  await mcp.callTool({ name: 'update_task', arguments: { task_id: 'x', project_id: null } });
  assert.equal(calls[0]!.init.method, 'PATCH');
  assert.equal(calls[0]!.init.body, JSON.stringify({ project_id: null }));
  await close();
});

test('get_journal(today) envia `from` como instante ISO no fuso local, não data UTC', async () => {
  const { client, calls } = fakeClient(() => new Response('[]'));
  const { mcp, close } = await connect(client);
  await mcp.callTool({ name: 'get_journal', arguments: { range: 'today' } });
  const from = new URL(`http://x${calls[0]!.path}`).searchParams.get('from')!;
  assert.match(from, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(new Date(from).getTime() <= Date.now());
  assert.ok(Date.now() - new Date(from).getTime() < 25 * 3600 * 1000);
  await close();
});

test('erros da API viram JSON-RPC error (-32000) sem vazar detalhes internos', async () => {
  const { client } = fakeClient(
    () =>
      new Response(JSON.stringify({ error: { code: 'not_found', message: 'Task x not found' } }), {
        status: 404,
      }),
  );
  const { mcp, close } = await connect(client);
  await assert.rejects(
    mcp.callTool({ name: 'complete_task', arguments: { task_id: 'x' } }),
    (e: Error & { code?: number }) => e.code === -32000 && /Task x not found/.test(e.message),
  );

  const boom = new BordoClient({
    baseUrl: 'http://api',
    token: 't',
    fetch: async () => {
      throw new Error('ECONNREFUSED segredo-interno');
    },
  });
  const other = await connect(boom);
  // network_error é BordoClientError: mensagem própria do client, sem stack
  await assert.rejects(other.mcp.callTool({ name: 'get_now', arguments: {} }), (e: Error) => {
    assert.ok(!e.message.includes('stack'));
    return true;
  });
  await close();
  await other.close();

  // erro não-BordoClientError é sanitizado
  const generic = createServer(
    Object.assign(Object.create(BordoClient.prototype), {
      now: async () => {
        throw new Error('detalhe interno secreto');
      },
    }) as BordoClient,
  );
  const [a, b] = InMemoryTransport.createLinkedPair();
  const mcp2 = new Client({ name: 't', version: '1' });
  await Promise.all([generic.connect(a), mcp2.connect(b)]);
  await assert.rejects(mcp2.callTool({ name: 'get_now', arguments: {} }), (e: Error) => {
    assert.ok(!e.message.includes('secreto'));
    assert.match(e.message, /Não foi possível executar a ferramenta/);
    return true;
  });
  await mcp2.close();
  assert.ok(BordoClientError); // import usado
});

test('ferramenta inexistente → erro', async () => {
  const { client } = fakeClient(() => new Response('{}'));
  const { mcp, close } = await connect(client);
  await assert.rejects(mcp.callTool({ name: 'nao_existe', arguments: {} }), /não encontrada/);
  await close();
});

test('stdio: linha inválida → -32700; objeto que não é JSON-RPC → -32600; sessão continua', async () => {
  const { client } = fakeClient(() => new Response('{}'));
  const input = new PassThrough();
  const output = new PassThrough();
  const server = createServer(client);
  const transport = new StdioServerTransport(input, output);
  replyToUnreadableInput(server, transport);
  await server.connect(transport);

  const lines: string[] = [];
  let buffer = '';
  output.on('data', (chunk) => {
    buffer += String(chunk);
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      lines.push(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
    }
  });
  const until = async (n: number) => {
    for (let i = 0; i < 100 && lines.length < n; i += 1)
      await new Promise((r) => setTimeout(r, 10));
  };

  input.write('not-json\n');
  input.write('{"foo":1}\n');
  input.write(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 't', version: '1' },
      },
    }) + '\n',
  );
  await until(3);
  assert.equal(JSON.parse(lines[0]!).error.code, -32700);
  assert.equal(JSON.parse(lines[1]!).error.code, -32600);
  assert.equal(JSON.parse(lines[2]!).result.serverInfo.name, 'bordo'); // continuou atendendo
  assert.ok(!lines.join('').includes('at ')); // sem stack trace
  await server.close();
});

test('relate envia a relação com evidência; get_graph repassa `at` e resume as contagens', async () => {
  const graph = {
    nodes: [],
    edges: [],
    constellations: [],
    meta: { counts: { projects: 2, tasks: 1, edges: 3, constellations: 1 } },
  };
  const { client, calls } = fakeClient(
    (path) =>
      new Response(
        JSON.stringify(path.startsWith('/graph') ? graph : { id: 'r1', state: 'rejected' }),
      ),
  );
  const { mcp, close } = await connect(client);
  const r = await mcp.callTool({
    name: 'relate',
    arguments: {
      source_id: 'a',
      target_id: 'b',
      relation_type: 'blocks',
      state: 'rejected',
      evidence: ['porque sim'],
    },
  });
  assert.equal(calls[0]!.path, '/relations');
  assert.equal(calls[0]!.init.method, 'POST');
  assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), {
    source_id: 'a',
    target_id: 'b',
    relation_type: 'blocks',
    state: 'rejected',
    metadata: { evidence: ['porque sim'] },
  });
  assert.equal((r.structuredContent as { message: string }).message, 'Sinal rejeitado.');
  const g = await mcp.callTool({
    name: 'get_graph',
    arguments: { at: '2026-08-15', tasks: 'none' },
  });
  assert.equal(new URL(`http://x${calls[1]!.path}`).searchParams.get('at'), '2026-08-15');
  assert.match(
    (g.structuredContent as { message: string }).message,
    /2 projetos, 1 tarefas, 3 relações, 1 constelações/,
  );
  await mcp.callTool({ name: 'declare_constellation', arguments: { tag: 'jogos', name: 'Jogos' } });
  assert.equal(calls[2]!.path, '/constellations');
  await close();
});
