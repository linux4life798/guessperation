import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the real install and activation handlers without a network or browser.
const site = new URL('../site/', import.meta.url);
const source = readFileSync(new URL('sw.js', site), 'utf8');
const assets = readdirSync(site).filter((file) => !['sw.js', '.DS_Store', 'Thumbs.db'].includes(file)).sort();
const scope = 'https://example.org/party/';

function worker(cacheNames = [], missing) {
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
        return {
          addAll: (requests) => installed.push(...requests),
          match: (path) => path === missing ? undefined : { ok: true },
        };
      },
      async keys() { return [...cacheNames, active]; },
      async delete(name) { deleted.push(name); },
    },
  });
  return {
    installed,
    deleted,
    dispatch: (event, fields = {}) => new Promise((resolve) => handlers[event]({ ...fields, waitUntil: resolve })),
    get active() { return active; },
  };
}

test('a new worker requests fresh bytes for the entire static game', async () => {
  const sw = worker();
  await sw.dispatch('install');
  const urls = assets.map((f) => new URL(f === 'index.html' ? './' : f, scope).href);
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

test('the worker only confirms a complete installation', async () => {
  for (const missing of [undefined, './words.json', './']) {
    const sw = worker([], missing);
    let reply;
    await sw.dispatch('message', {
      data: 'check-offline',
      ports: [{ postMessage: (value) => { reply = value; } }],
    });
    assert.equal(reply, missing === undefined);
  }
});

test('the cache ID follows the files it serves', async () => {
  const hash = createHash('sha256');
  for (const file of assets) {
    hash.update(file).update(readFileSync(new URL(file, site)));
  }
  const suffix = hash.digest('hex').slice(0, 12);
  const sw = worker();
  await sw.dispatch('install');
  const id = sw.active.split(':').at(-1);
  assert.match(id, /^v[0-9]+-/);
  const expected = `${id.split('-')[0]}-${suffix}`;
  assert.equal(id, expected, `Set the cache ID in site/sw.js to ${expected}`);
});
