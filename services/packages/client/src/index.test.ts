import assert from 'node:assert/strict';
import test from 'node:test';
import { BordoClient, BordoClientError } from './index';

test('client envia bearer e headers de origem e decodifica resposta', async () => {
  let seen: RequestInit | undefined;
  const client = new BordoClient({
    baseUrl: 'http://localhost:3300/',
    token: 'secret',
    agent: 'test-agent',
    host: 'test-host',
    origin: 'test',
    fetch: async (_url, init) => {
      seen = init;
      return new Response(JSON.stringify([]), { status: 200 });
    },
  });
  assert.deepEqual(await client.listProjects(), []);
  const headers = seen?.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer secret');
  assert.equal(headers['X-Bordo-Agent'], 'test-agent');
  assert.equal(headers['X-Bordo-Host'], 'test-host');
});

test('client mapeia envelope de erro', async () => {
  const client = new BordoClient({
    baseUrl: 'http://localhost:3300',
    token: 'secret',
    fetch: async () =>
      new Response(JSON.stringify({ error: { code: 'not_found', message: 'missing' } }), {
        status: 404,
      }),
  });
  await assert.rejects(client.getProject('id'), (error: unknown) => {
    assert.ok(error instanceof BordoClientError);
    assert.equal(error.code, 'not_found');
    assert.equal(error.status, 404);
    return true;
  });
});

test('context envia query e max_items', async () => {
  let requested = '';
  const client = new BordoClient({
    baseUrl: 'http://localhost:3300',
    token: 'secret',
    fetch: async (url) => {
      requested = String(url);
      return new Response(
        JSON.stringify({ projects: [], tasks: [], recent_events: [], text: '' }),
        {
          status: 200,
        },
      );
    },
  });
  await client.context({ query: 'Hex Map', max_items: 7 });
  assert.equal(requested, 'http://localhost:3300/api/v1/context?q=Hex+Map&max_items=7');
});

test('paginação: corpo array + X-Next-Cursor viram Page', async () => {
  const urls: string[] = [];
  const client = new BordoClient({
    baseUrl: 'http://x',
    token: 't',
    fetch: async (url) => {
      urls.push(String(url));
      return new Response(JSON.stringify([{ id: 'a' }]), {
        status: 200,
        headers: urls.length === 1 ? { 'x-next-cursor': 'CUR' } : {},
      });
    },
  });
  const first = await client.listTasksPage({ limit: 1 });
  assert.equal(first.next_cursor, 'CUR');
  const second = await client.listTasksPage({ limit: 1, cursor: first.next_cursor! });
  assert.equal(second.next_cursor, null);
  assert.match(urls[1]!, /cursor=CUR/);
});

test('token dinâmico é lido a cada requisição; vazio não envia Authorization; csrf opcional', async () => {
  let token = 'um';
  const seen: Array<Record<string, string>> = [];
  const client = new BordoClient({
    baseUrl: '',
    allowRelativeBase: true,
    csrf: true,
    token: () => token,
    fetch: async (url, init) => {
      assert.equal(String(url), '/api/v1/now');
      seen.push(init?.headers as Record<string, string>);
      return new Response('{}', { status: 200 });
    },
  });
  await client.now();
  token = '';
  await client.now();
  assert.equal(seen[0]!.Authorization, 'Bearer um');
  assert.equal(seen[1]!.Authorization, undefined);
  assert.equal(seen[1]!['X-Requested-With'], 'bordo');
});

test('exige baseUrl e token quando estáticos', () => {
  assert.throws(() => new BordoClient({ baseUrl: '', token: 't' }), /BORDO_URL/);
  assert.throws(() => new BordoClient({ baseUrl: 'http://x', token: '' }), /BORDO_TOKEN/);
});

test('métodos de ciclo de vida usam verbo e rota corretos', async () => {
  const calls: string[] = [];
  const client = new BordoClient({
    baseUrl: 'http://x',
    token: 't',
    fetch: async (url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url).replace('http://x/api/v1', '')}`);
      return new Response('{}', { status: 200 });
    },
  });
  await client.archiveTask('1');
  await client.unarchiveTask('1');
  await client.deleteTask('1');
  await client.archiveProject('2');
  await client.deleteProject('2');
  await client.updateProject('2', { name: 'n' });
  await client.login('tok');
  await client.logout();
  assert.deepEqual(calls, [
    'POST /tasks/1/archive',
    'POST /tasks/1/unarchive',
    'DELETE /tasks/1',
    'POST /projects/2/archive',
    'DELETE /projects/2',
    'PATCH /projects/2',
    'POST /session',
    'DELETE /session',
  ]);
});

test('sem fetch injetado usa globalThis.fetch (chamado como função, não como método)', async () => {
  const original = globalThis.fetch;
  let called = 0;
  globalThis.fetch = (async () => {
    called += 1;
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    await new BordoClient({ baseUrl: 'http://x', token: 't' }).now();
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(called, 1);
});
