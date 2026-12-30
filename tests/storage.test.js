import test from 'node:test';
import assert from 'node:assert/strict';
import { hasUnsaved, readStored, saveStored, storedChanged } from '../site/storage.js';

test('failed writes take precedence over older saves until storage recovers', (t) => {
  const values = new Map([['guessperation.v1.scores', '[1,2]']]);
  let blocked = true;
  globalThis.localStorage = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      if (blocked) throw new Error('Full');
      values.set(key, value);
    },
  };
  t.after(() => { delete globalThis.localStorage; });
  assert.deepEqual(readStored('scores'), [1, 2]);
  assert.equal(saveStored('scores', [2, 2]), false);
  assert.equal(hasUnsaved(), true);
  assert.equal(storedChanged('scores'), false);
  assert.deepEqual(readStored('scores'), [2, 2]);
  blocked = false;
  assert.equal(saveStored('scores', [3, 2]), true);
  assert.equal(hasUnsaved(), false);
  values.set('guessperation.v1.scores', '[3,3]');
  assert.equal(storedChanged('scores'), true);
  assert.deepEqual(readStored('scores'), [3, 3]);
});
