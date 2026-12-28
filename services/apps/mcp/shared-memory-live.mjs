/** Read-only parity probe for the installed CLI, stdio MCP and authenticated loopback API. */
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { config } from './knowledge-http.mjs';

const settings = config();
const project = process.argv[2];
if (!settings.allowed.has(project)) throw Error('Selecione um projeto da API local.');
const env = {
  HOME: userInfo().homedir,
  PATH: process.env.PATH,
  BORDO_TOKEN: '',
  BORDO_KNOWLEDGE_PROJECTS: project,
};
const client = new Client({ name: 'bordo-shared-memory-check', version: '1' });
const endpoint = 'http://127.0.0.1:3317/api/v1/knowledge/';
async function post(alias, args, auth = true) {
  return fetch(endpoint + alias, {
    redirect: 'error',
    signal: AbortSignal.timeout(100000),
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Authorization: 'Bearer ' + settings.token } : {}),
    },
    body: JSON.stringify(args),
  });
}
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('./dist/index.js', import.meta.url))],
      env,
    }),
  );
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.equal(names.length, 23);
  assert(!names.includes('knowledge_record_outcome'));
  assert.equal((await post('health', {}, false)).status, 401);
  assert.equal((await post('briefing', { projects: ['out-of-scope'] })).status, 403);
  for (const alias of ['health', 'briefing', 'handoff']) {
    const args = { projects: [project], limit: 4 };
    if (alias === 'health') delete args.limit;
    const c = spawnSync(
      join(env.HOME, '.local/bin/bordo'),
      ['knowledge', alias, '--project', project, ...(args.limit ? ['--limit', '4'] : []), '--json'],
      { env, encoding: 'utf8', timeout: 100000 },
    );
    assert.equal(c.status, 0);
    const cli = JSON.parse(c.stdout);
    const mcp = (
      await client.callTool({ name: 'knowledge_' + alias, arguments: args }, undefined, {
        timeout: 100000,
      })
    ).structuredContent?.data;
    const r = await post(alias, args);
    assert.equal(r.status, 200);
    const http = await r.json();
    assert.equal(cli.schema, 'result.v1');
    for (const x of [mcp, http]) {
      assert.equal(x.schema, cli.schema);
      assert.equal(x.revision, cli.revision);
      assert.deepEqual(x.evidence, cli.evidence);
      assert(
        x.records.every((item) => item.projectId === project && !Object.hasOwn(item, 'excerpt')),
      );
    }
    console.log(
      JSON.stringify({
        alias,
        equalRevision: true,
        records: cli.records.length,
        evidence: cli.evidence.length,
      }),
    );
  }
  console.log('Autenticação e escopo restrito validados.');
} catch (error) {
  console.error(
    'Verificação interrompida. Confirme o runtime, o projeto, a porta e a estabilidade do índice.',
    error.code || error.name,
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
