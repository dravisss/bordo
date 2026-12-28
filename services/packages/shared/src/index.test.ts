import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BORDO_VERSION, getVersion } from './index';

test('expõe a versão canônica do Bordo', () => {
  assert.equal(getVersion(), BORDO_VERSION);
  assert.equal(BORDO_VERSION, '0.1.0');
});
