import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanWords, wordsFor, WordBag } from '../site/core.js';
const bank = JSON.parse(fs.readFileSync(new URL('../site/words.json', import.meta.url), 'utf8'));

// Independent expectation: a data-only addition must not expand the default game.
const base = [
  'everyday', 'food', 'nature', 'places', 'people', 'sports',
  'actions', 'entertainment', 'expressions', 'personal',
];
const fold = (s) => s.normalize('NFKC').toLowerCase();

test('all categories have stable, playable IDs and distinct names', () => {
  assert.deepEqual(Object.keys(bank).sort(), ['categories', 'version']);
  assert.equal(bank.version, 1);
  const ids = new Set(['general']);
  const names = new Set(['general']);
  for (const { id, name, words, ...other } of bank.categories) {
    assert.deepEqual(other, {});
    assert.equal(typeof id, 'string');
    assert.match(id, /^[a-z][a-z-]{0,38}$/);
    assert.ok(!ids.has(id), id);
    ids.add(id);
    assert.ok(typeof name === 'string' && name && name === name.trim());
    assert.ok(!names.has(fold(name)), name);
    names.add(fold(name));
    assert.ok(Array.isArray(words) && words.length >= 30, id);
    assert.deepEqual(words.map(fold), words.map(fold).sort(), id);
    assert.deepEqual(wordsFor(bank, id), words);
  }
  for (const id of base) assert.ok(ids.has(id), `Missing base category: ${id}`);
});

test('prompts are short, title-cased and unique across the entire catalog', () => {
  const all = bank.categories.flatMap((category) => category.words);
  const keys = new Set();
  for (const word of all) {
    assert.equal(typeof word, 'string');
    assert.ok(word.length <= 32 && word.length > 1, word);
    assert.equal(word.trim().split(/\s+/).join(' '), word);
    assert.ok(word.split(' ').length <= 4, word);
    assert.doesNotMatch(word, /[<>\p{C}]/u);
    for (const part of word.replaceAll(',', '').split(/[ -]/)) {
      if (word !== 'USB Drive') assert.match(part, /^\p{Lu}\p{Ll}*$/u, word);
    }
    const key = fold(word).replace(/[^\p{L}\p{N}]/gu, '');
    assert.ok(key && !keys.has(key), word);
    keys.add(key);
  }
  assert.deepEqual(cleanWords(all), all);
  const general = bank.categories.filter((c) => base.includes(c.id)).flatMap((c) => c.words);
  assert.ok(general.length >= 1200);
  assert.deepEqual(wordsFor(bank), general);
  console.log(`${general.length} General; ${all.length} overall; ${bank.categories.length} categories`);
});

test('every category can be played through once without repeats', () => {
  for (const { id, words } of bank.categories) {
    const bag = new WordBag(words);
    assert.deepEqual(new Set(words.map(() => bag.next())), new Set(words), id);
  }
});
