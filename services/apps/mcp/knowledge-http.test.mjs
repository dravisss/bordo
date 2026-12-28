import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { makeHandler } from './knowledge-http.mjs';

test('HTTP recusa origem, autorização, escopo e gravação inválidos antes de acessar os dados', async () => {
  const config = () => ({ allowed: new Set(['a']), token: 'test', write: false });
  let calls = 0;
  const handler = makeHandler(config, async (input) => {
    calls++;
    assert.deepEqual(input.projects, ['a']);
    return {
      schema: 'result.v1',
      answer: 'ok',
      evidence: [],
      records: [{ projectId: 'a', excerpt: 'abc' }],
    };
  });
  async function post(alias, args, headers = {}) {
    const req = Readable.from([Buffer.from(JSON.stringify(args))]);
    req.url = '/api/v1/knowledge/' + alias;
    req.method = 'POST';
    req.headers = {
      host: '127.0.0.1:3317',
      authorization: 'Bearer test',
      'content-type': 'application/json',
      ...headers,
    };
    const res = {
      setHeader() {},
      writeHead(code) {
        this.status = code;
      },
      end(data) {
        this.value = JSON.parse(data);
      },
    };
    await handler(req, res);
    return res;
  }
  assert.equal((await post('health', {}, { authorization: '' })).status, 401);
  assert.equal((await post('health', {}, { host: 'example.com' })).status, 403);
  assert.equal((await post('health', {}, { origin: 'http://localhost' })).status, 403);
  assert.equal((await post('resolve', { projects: ['b'] })).status, 403);
  assert.equal((await post('resolve', { projects: ['a'], op: 'recordFact' })).status, 400);
  assert.equal((await post('record-outcome', { projects: ['a'] })).status, 403);
  assert.equal((await post('resolve', { query: 'x'.repeat(70000) })).status, 413);
  assert.equal(calls, 0);
  const ok = await post('resolve', { path: '/tmp' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.value.records, [{ projectId: 'a', snippet: 'abc' }]);
  assert.equal(calls, 1);
});
