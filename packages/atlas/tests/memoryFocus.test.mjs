import test from 'node:test';
import assert from 'node:assert/strict';
import { readMemoryFocus, resolveMemorySession } from '../src/memoryFocus.ts';

const request = { projectId: 'p', sessionId: 'codex:37', source: 'índice', excerpt: 'Trecho', revision: 0 };
const session = { projectId: 'p', uid: 'codex:37', id: '37' };
const projects = [{ id: 'p' }];

test('preserva UID e revisão, recusa respostas incompletas', () => {
  assert.deepEqual(readMemoryFocus(request), { ...request, revision: '0' });
  for (const key of Object.keys(request)) {
    assert.equal(readMemoryFocus({ ...request, [key]: ' ' }), undefined);
  }
  assert.equal(readMemoryFocus({ ...request, revision: NaN }), undefined);
  assert.equal(readMemoryFocus({ ...request, excerpt: {} }), undefined);
});

test('resolve o UID da conversa sem confundir clientes ou projetos', () => {
  const other = { ...session, uid: 'claude:37' };
  assert.equal(resolveMemorySession(request, projects, [other, session]), session);
  assert.equal(resolveMemorySession({ ...request, sessionId: '37' }, projects, [session]), undefined);
  assert.equal(resolveMemorySession(request, projects, [{ ...session, projectId: 'q' }]), undefined);
  assert.equal(resolveMemorySession(request, projects, [session, session]), undefined);
});

test('não exibe o trecho após perda de acesso, remoção ou ambiguidade', () => {
  for (const current of [[], [{ id: 'p', private: true }], [...projects, ...projects]]) {
    assert.equal(resolveMemorySession(request, current, [session]), undefined);
  }
  assert.equal(resolveMemorySession(request, projects, []), undefined);
});
