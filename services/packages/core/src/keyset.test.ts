import assert from 'node:assert/strict';
import test from 'node:test';

import { decodeCursor, encodeCursor } from './keyset';

const ID = '3f2b6a86-0d0a-4a54-9d3a-6f1d1a2b3c4d';

test('cursor faz round-trip preservando microssegundos', () => {
  const ts = '2026-09-28 21:04:05.123456+00';
  assert.deepEqual(decodeCursor(encodeCursor(ts, ID)), { ts, id: ID });
});

test('cursor inválido é rejeitado (inclui tentativa de injeção)', () => {
  for (const bad of [
    'lixo',
    '',
    Buffer.from('[1,2]').toString('base64url'),
    Buffer.from(JSON.stringify(["2026-01-01'; DROP TABLE tasks;--", ID])).toString('base64url'),
    Buffer.from(JSON.stringify(['2026-01-01 00:00:00', 'nao-uuid'])).toString('base64url'),
  ]) {
    assert.throws(() => decodeCursor(bad), /Invalid cursor/);
  }
});
