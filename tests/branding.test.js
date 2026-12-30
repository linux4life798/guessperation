import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const html = read('site/index.html');
const manifest = JSON.parse(read('site/manifest.webmanifest'));
const pkg = JSON.parse(read('package.json'));
const tagline = 'The faster it ticks, the worse the clues get.';

test('the browser, install prompt and project agree on the game name', () => {
  assert.equal(pkg.name, 'guessperation');
  assert.equal(pkg.license, 'Apache-2.0');
  assert.ok(read('README.md').includes(`(${pkg.homepage})`));
  assert.ok(read('README.md').includes('(LICENSE)'));
  assert.equal(manifest.name, 'Guessperation');
  assert.equal(manifest.short_name, manifest.name);
  assert.match(html, /<title>Guessperation[ —]/);
  assert.match(html, /Guessperation needs JavaScript/);
  assert.match(read('README.md'), /^# Guessperation\n/);
  assert.match(read('WORD_BANK.md'), /^# Guessperation/);
});

test('home and install copy share the tagline and a real example', () => {
  const home = html.split('id="home-screen"')[1].split('id="play-screen"')[0];
  const text = home.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(text.includes(tagline), 'home tagline');
  assert.ok(manifest.description.includes(tagline), 'installed description');
  assert.equal(pkg.description, manifest.description);
  assert.equal(html.match(/name="description"\s+content="([^"]+)"/)[1], manifest.description);
  assert.ok(read('README.md').includes(tagline), 'README tagline');
  const bank = JSON.parse(read('site/words.json'));
  assert.ok(bank.categories.some((c) => c.words.includes('Waffle')));
  assert.match(text, /Waffle.*A pancake with abs/);
});
