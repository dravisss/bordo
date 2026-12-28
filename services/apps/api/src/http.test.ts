import assert from 'node:assert/strict';
import test from 'node:test';

import { parseDateParam, parseId, parseLimit, parseOptionalId, parseTypes } from './http';

const ID = '3f2b6a86-0d0a-4a54-9d3a-6f1d1a2b3c4d';

test('parseId valida UUID', () => {
  assert.equal(parseId(ID), ID);
  assert.throws(() => parseId('x'), /Invalid id/);
  assert.throws(() => parseId(undefined, 'project_id'), /Invalid project_id/);
});

test('parseOptionalId distingue ausente, nulo e presente', () => {
  assert.equal(parseOptionalId(undefined, 'p'), undefined);
  assert.equal(parseOptionalId(null, 'p'), null);
  assert.equal(parseOptionalId(ID, 'p'), ID);
  assert.throws(() => parseOptionalId('x', 'p'));
});

test('parseLimit aplica default, teto e ignora inválidos', () => {
  assert.equal(parseLimit(undefined, 50, 100), 50);
  assert.equal(parseLimit('500', 50, 100), 100);
  assert.equal(parseLimit('-1', 50, 100), 50);
  assert.equal(parseLimit('abc', 50, 100), 50);
  assert.equal(parseLimit('7', 50, 100), 7);
});

test('parseTypes e parseDateParam', () => {
  assert.deepEqual(parseTypes('project,task'), ['project', 'task']);
  assert.throws(() => parseTypes('project,foo'));
  assert.equal(parseDateParam('', 'from'), undefined);
  assert.equal(
    parseDateParam('2026-01-01T00:00:00Z', 'from')?.toISOString(),
    '2026-01-01T00:00:00.000Z',
  );
  assert.throws(() => parseDateParam('ontem', 'from'));
});
