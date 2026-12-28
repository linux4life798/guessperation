import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanWords, wordsFor, WordBag } from '../site/core.js';
const bank = JSON.parse(fs.readFileSync(new URL('../site/words.json', import.meta.url), 'utf8'));

test('bank has at least 1,200 unique, compact, categorized original prompts', () => {
  assert.equal(bank.version, 1);
  assert.ok(bank.categories.length >= 8);
  const ids = bank.categories.map(category => category.id);
  assert.equal(new Set(ids).size, ids.length);
  const all = bank.categories.flatMap(category => category.words);
  assert.ok(all.length >= 1200, `Only ${all.length} words`);
  assert.equal(cleanWords(all).length, all.length, 'No duplicates across categories');
  const normalized = all.map(word => word.toLowerCase().replace(/[^a-z0-9]/g, ''));
  assert.equal(new Set(normalized).size, all.length, 'No punctuation-only duplicates');
  for (const word of all) {
    assert.equal(typeof word, 'string');
    assert.equal(word.trim(), word);
    assert.ok(word.length <= 32 && word.length > 1, word);
    assert.ok(word.split(/\s+/).length <= 4, word);
    assert.ok(!/[<>\u0000-\u001f]/.test(word), word);
  }
  assert.deepEqual(wordsFor(bank), all);
  console.log(`Validated ${all.length} prompts across ${bank.categories.length} categories`);
});

test('every category can be played through once without repeats', () => {
  for (const category of bank.categories) {
    assert.match(category.id, /^[a-z][a-z-]*$/);
    assert.ok(category.words.length >= 30, category.id);
    const bag = new WordBag(category.words);
    const played = Array.from({ length: category.words.length }, () => bag.next());
    assert.equal(new Set(played).size, category.words.length, category.id);
  }
});
