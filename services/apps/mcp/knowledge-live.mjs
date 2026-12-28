/** Integrates the installed Mac app, the actual CLI executable and stdio SDK.
 * No harness, remote API, shell interpolation or saved payloads. */
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

function check(value, message) {
  if (!value) throw new Error(message);
}
const project = process.argv[2];
check(
  process.platform === 'darwin' && project && !project.includes(','),
  'Informe um único ID local do Mac.',
);
const env = { HOME: homedir(), PATH: process.env.PATH };
const cli = spawnSync(
  join(homedir(), '.local/bin/bordo'),
  ['knowledge', 'history', '--project', project, '--limit', '4', '--json'],
  { env, encoding: 'utf8', timeout: 100000 },
);
check(cli.status === 0, 'O CLI instalado não retornou o histórico local.');
const history = JSON.parse(cli.stdout);
check(
  history.schema === 'result.v1' &&
    history.revision &&
    history.evidence?.length &&
    history.items?.every((item) => item.project_id === project) &&
    !history.gaps?.includes('graph_unavailable'),
  'Histórico local sem projeção de grafo comprovada ou sem evidência.',
);
const client = new Client({ name: 'bordo-knowledge-acceptance', version: '1' });
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('./dist/index.js', import.meta.url))],
      env: { ...env, BORDO_KNOWLEDGE_PROJECTS: project, BORDO_TOKEN: '' },
    }),
  );
  check((await client.listTools()).tools.length === 23, 'Esperadas 23 consultas locais, sem HTTP.');
  const read = async (args) =>
    (
      await client.callTool({ name: 'knowledge_history', arguments: args }, undefined, {
        timeout: 100000,
      })
    ).structuredContent?.data;
  const result = await read({ projects: [project], limit: 4 });
  check(
    result?.revision === history.revision &&
      JSON.stringify(result.evidence) === JSON.stringify(history.evidence),
    'CLI e MCP leram revisões ou fontes diferentes. Refaça com índice estável.',
  );
  if (history.next_cursor) {
    const next = await read({ projects: [project], limit: 4, cursor: history.next_cursor });
    check(
      next?.revision === history.revision &&
        next.evidence?.length &&
        next.evidence.every((id) => !history.evidence.includes(id)),
      'Falha ao retomar o cursor da CLI no MCP.',
    );
  }
  let denied = false;
  try {
    await read({ projects: ['out-of-scope-not-a-project'] });
  } catch (error) {
    denied = error.code === -32000;
  }
  check(denied, 'Escopo negado não confirmado.');
  console.log(
    JSON.stringify({
      ok: true,
      tools: 23,
      revisionMatched: true,
      graphAvailable: true,
      evidence: history.evidence.length,
      cursorChecked: !!history.next_cursor,
      denied,
    }),
  );
} finally {
  await client.close();
}
