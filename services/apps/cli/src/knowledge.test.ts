import assert from 'node:assert/strict';
import test from 'node:test';
import { readKnowledge } from '@bordo/client/local-knowledge';
import { parseKnowledge } from './knowledge.js';

test('a CLI traduz filtros locais sem resolver projetos pela rede', async () => {
  const { operation, args } = parseKnowledge([
    'history',
    '--project',
    'exemplo-1',
    '--project',
    'exemplo-2',
    '--limit',
    '4',
    '--known-at',
    '2026-12-18T00:00:00Z',
    '--encrypted',
    'false',
    '--query',
    'mudanças',
  ]);
  assert.equal(operation, 'get_project_history');
  const result = await readKnowledge(operation, args, undefined, async (input) => {
    assert.deepEqual(input, {
      op: 'queryMemory',
      action: 'knowledge.v1',
      operation: 'get_project_history',
      projects: ['exemplo-1', 'exemplo-2'],
      limit: 4,
      known_at: '2026-12-18T00:00:00Z',
      encrypted: false,
      query: 'mudanças',
    });
    return { answer: 'ok', evidence: [] };
  });
  assert.equal(result.answer, 'ok');
});
test('nunca consulta sem projeto explícito ou com chave reservada', async () => {
  await assert.rejects(
    readKnowledge('get_project_history', {}, undefined, async () => assert.fail()),
  );
  for (const args of [
    ['delete'],
    ['state', '--project'],
    ['state', '--op', 'open'],
    ['state', '--__proto__', 'true'],
  ]) {
    assert.throws(() => parseKnowledge(args));
  }
});

test('CLI usa agente singular na gravação e plural no filtro legado', () => {
  const write = parseKnowledge([
    'record-outcome',
    '--agent',
    'Hermes',
    '--project',
    'a',
    '--key',
    'x',
    '--text',
    'Done',
  ]);
  assert.equal(write.operation, 'record_outcome');
  assert.equal(write.args.agent, 'Hermes');
  assert.deepEqual(parseKnowledge(['activity', '--agent', 'Claude']).args.agents, ['Claude']);
  assert.equal(parseKnowledge(['get_handoff', '--key', 'x']).args.key, 'x');
  assert.equal(
    parseKnowledge(['thread', '--session-id', 'hermes:.hermes/abc']).args.session_id,
    'hermes:.hermes/abc',
  );
});
