import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the real install and activation handlers without a network or browser.
const site = new URL('../site/', import.meta.url);
const source = readFileSync(new URL('sw.js', site), 'utf8');
const scope = 'https://example.org/party/';

function worker(cacheNames = []) {
  const handlers = {};
  const installed = [];
  const deleted = [];
  let active;
  runInNewContext(source, {
    self: {
      registration: { scope },
      addEventListener: (name, fn) => (handlers[name] = fn),
      clients: { claim() {} },
    },
    URL,
    Request: class extends Request {
      constructor(path, options) {
        super(new URL(path, scope), options);
      }
    },
    caches: {
      async open(name) {
        active = name;
        return { addAll: (assets) => installed.push(...assets) };
      },
      async keys() { return [...cacheNames, active]; },
      async delete(name) { deleted.push(name); },
    },
  });
  return {
    installed,
    deleted,
    dispatch: (event) => new Promise((resolve) => handlers[event]({ waitUntil: resolve })),
    get active() { return active; },
  };
}

test('a new worker requests fresh bytes for the entire static game', async () => {
  const sw = worker();
  await sw.dispatch('install');
  const expected = readdirSync(site).filter((f) => f !== 'sw.js');
  const urls = expected.map((f) => new URL(f === 'index.html' ? './' : f, scope).href);
  assert.deepEqual(sw.installed.map((r) => r.url).sort(), urls.sort());
  assert.ok(sw.installed.every((r) => r.cache === 'reload'));
});

test('activation retires both names only for the current installation', async () => {
  const old = [`pass-it:${scope}:v4`, `guessperation:${scope}:v0`];
  const sw = worker([...old, `pass-it:${scope}other/:v4`, `guessperation:${scope}other/:v1`, 'unrelated']);
  await sw.dispatch('install');
  assert.ok(sw.active.startsWith(`guessperation:${scope}:`));
  await sw.dispatch('activate');
  assert.deepEqual(sw.deleted, old);
});
