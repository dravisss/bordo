import { createInterface } from 'node:readline';
// Run with the original project's tsx. No listener and no access to the user's rows.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import assert from 'node:assert/strict';
import { dispatch } from '../packages/runtime/requests.mjs';
import { BordoClient } from '/Users/demo/Projects/bordo/packages/client/dist/index.js';
import { buildApp } from '/Users/demo/Projects/bordo/apps/api/src/app.ts';
import { migrate, createCore } from '/Users/demo/Projects/bordo/packages/core/dist/index.js';
const root = '/Users/demo/Projects/bordo';
const { Pool } = createRequire(root + '/apps/api/package.json')('pg');
const env = parseEnv(readFileSync(root + '/.env', 'utf8'));
const cfg = {
  host: '127.0.0.1',
  port: Number(env.BORDO_PG_PORT || 5433),
  user: env.BORDO_PG_USER || 'bordo',
  password: env.BORDO_PG_PASSWORD || 'bordo',
  database: env.BORDO_PG_DB || 'bordo',
  connectionTimeoutMillis: 4000,
};
const admin = new Pool(cfg),
  db = 'bordo_qa_' + randomUUID().replaceAll('-', '');
let pool,
  app,
  created = false;
try {
  await admin.query('CREATE DATABASE ' + db);
  created = true;
  pool = new Pool({ ...cfg, database: db });
  await migrate(pool, root + '/db/migrations/');
  const token = randomUUID();
  app = buildApp({ core: createCore(pool), token, logger: false });
  await app.ready();
  const c = new BordoClient({
    baseUrl: 'http://localhost',
    token,
    fetch: async (url, init) => {
      const res = await app.inject({
        method: init.method || 'GET',
        url: new URL(url).pathname + new URL(url).search,
        headers: Object.fromEntries(new Headers(init.headers)),
        payload: init.body,
      });
      return new Response(res.body, { status: res.statusCode, headers: res.headers });
    },
  });
  const run = (action, input, id) => dispatch(c, { action, input, id });
  for await (const line of createInterface({ input: process.stdin })) {
    const { key, action, input, id } = JSON.parse(line);
    try {
      const result =
        action === 'testIndex' ? (await c.listTasksPage({ limit: 100 })).items : await run(action, input, id);
      console.log(JSON.stringify({ key, ok: true, result }));
    } catch (e) {
      console.log(JSON.stringify({ key, ok: false, error: e.message }));
    }
  }
} catch (err) {
  console.error(
    err.code,
    err.status,
    err.message?.replace(/user ".+?"/g, 'user'),
    err.stack?.split('\n').slice(1, 4),
  );
  process.exitCode = 1;
} finally {
  await app?.close();
  await pool?.end();
  if (created) await admin.query('DROP DATABASE ' + db);
  await admin.end();
}
