import test from 'node:test';
import assert from 'node:assert/strict';
import { WordBag, RoundClock, normalizeSettings, normalizeScores, durationFor, cleanWords, wordsFor, PRESETS } from '../site/core.js';

test('defaults stay general, surprise-timed, audible and optional-score friendly', () => {
  assert.deepEqual(normalizeSettings(null), {
    category: 'general', pace: 'classic', sound: true, haptics: true,
    showCountdown: false, keepAwake: true, scoring: true, teamNames: ['Team 1', 'Team 2'],
  });
});

test('untrusted stored settings cannot introduce invalid values or HTML', () => {
  const s = normalizeSettings({ category: {}, pace: 'forever', sound: 'false', scoring: false, teamNames: ['', 'x'.repeat(100)] });
  assert.equal(s.category, 'general');
  assert.equal(s.pace, 'classic');
  assert.equal(s.sound, true);
  assert.equal(s.scoring, false);
  assert.deepEqual(s.teamNames, ['Team 1', 'x'.repeat(20)]);
  assert.deepEqual(normalizeScores([NaN, -9]), [0, 0]);
  assert.deepEqual(normalizeScores([3, 8]), [3, 8]);
  assert.deepEqual(normalizeScores([1000, 999]), [999, 999]);
  assert.deepEqual(normalizeScores([true, '8']), [0, 0]);
});

test('malformed stored pace objects cannot crash settings recovery', () => {
  for (const pace of [{ toString: null }, { toString: {} }, [], 7, null]) {
    assert.equal(normalizeSettings({ pace }).pace, 'classic');
  }
});

test('word cleaning deduplicates case and spacing and rejects bad records', () => {
  assert.deepEqual(cleanWords(['Apple', ' apple ', '', 3, 'Ice   Cream', 'ice cream', 'x'.repeat(100)]), ['Apple', 'Ice Cream']);
});

test('General keeps the base mix in catalog order; extra decks require selection', () => {
  const bank = { categories: [
    { id: 'food', words: ['Apple', 'Cake'] },
    { id: 'everyday', words: ['Clock', 'Cake'] },
  ] };
  const bag = new WordBag(wordsFor(bank));
  bag.next();
  bank.categories.unshift({ id: 'extra', words: ['Comet'] });
  for (const id of ['general', 'unknown', undefined]) {
    assert.deepEqual(wordsFor(bank, id), ['Apple', 'Cake', 'Clock']);
  }
  assert.deepEqual(wordsFor(bank, 'extra'), ['Comet']);
  assert.deepEqual(new WordBag(wordsFor(bank), Math.random, bag.snapshot()).snapshot(), bag.snapshot());
  assert.deepEqual(wordsFor({ categories: [bank.categories[0]] }), []);
});

test('shuffle bag emits every word once before repeating', () => {
  const words = Array.from({ length: 100 }, (_, i) => `Word ${i}`);
  const bag = new WordBag(words);
  const first = Array.from({ length: 100 }, () => bag.next());
  assert.equal(new Set(first).size, 100);
  assert.deepEqual([...first].sort(), [...words].sort());
  assert.notEqual(bag.next(), first.at(-1));
});

test('bag survives a round/reload through a validated snapshot', () => {
  const bag = new WordBag(['A', 'B', 'C', 'D'], () => 0.4);
  const first = bag.next();
  const next = new WordBag(['A', 'B', 'C', 'D'], () => 0.4, bag.snapshot());
  assert.equal(new Set([first, next.next(), next.next(), next.next()]).size, 4);
});

test('a malformed save cannot repeat the last card or introduce unknown words', () => {
  const source = ['A', 'B'];
  for (const saved of [
    { source, remaining: ['Unknown'], last: 'A' },
    { source, remaining: ['A', 'A'], last: 'B' },
    { source, remaining: ['B', 'A'], last: 'A' },
    { source, remaining: ['B'], last: 'Unknown' },
    { source: ['B', 'A'], remaining: ['A'], last: 'B' },
  ]) {
    const bag = new WordBag(source, Math.random, saved);
    assert.deepEqual(bag.remaining, []);
  }
  assert.deepEqual(normalizeSettings({ teamNames: 'Cats' }).teamNames, ['Team 1', 'Team 2']);
});

test('zero and single word edge cases terminate', () => {
  assert.throws(() => new WordBag([]), /words/i);
  const bag = new WordBag(['A']);
  assert.equal(bag.next(), 'A');
  assert.equal(bag.next(), 'A');
});

test('every timer preset samples its complete inclusive interval', () => {
  for (const name of Object.keys(PRESETS)) {
    assert.equal(durationFor(name, () => 0), PRESETS[name].min * 1000);
    assert.equal(durationFor(name, () => 0.999999), PRESETS[name].max * 1000);
  }
});

test('deadline rather than callback counts determines expiry', () => {
  let now = 1000;
  const clock = new RoundClock(() => now);
  clock.start(60000);
  now += 59000;
  assert.equal(clock.remaining(), 1000);
  assert.equal(clock.tick(), 'running');
  now += 8000;
  assert.equal(clock.tick(), 'ended');
  assert.equal(clock.remaining(), 0);
  assert.equal(clock.tick(), 'ended');
});

test('pause freezes time; resume preserves the remaining deadline', () => {
  let now = 0;
  const clock = new RoundClock(() => now);
  clock.start(10000);
  now = 4000;
  clock.pause();
  now = 90000;
  assert.equal(clock.remaining(), 6000);
  assert.equal(clock.tick(), 'paused');
  clock.resume();
  now += 5999;
  assert.equal(clock.tick(), 'running');
  now += 1;
  assert.equal(clock.tick(), 'ended');
});

test('pause or tap at the deadline cannot rescue an expired round', () => {
  let now = 0;
  const clock = new RoundClock(() => now);
  clock.start(1000);
  now = 1001;
  clock.pause();
  assert.equal(clock.state, 'ended');
  clock.resume();
  assert.equal(clock.state, 'ended');
});

test('abort returns to idle and a new round starts cleanly', () => {
  const clock = new RoundClock(() => 0);
  clock.start(1000);
  clock.stop();
  assert.equal(clock.state, 'idle');
  assert.equal(clock.remaining(), 0);
  clock.start(5000);
  assert.equal(clock.state, 'running');
  assert.equal(clock.remaining(), 5000);
});
test('pause takes one time sample, never freezing zero between reads', () => {
  let now = 0;
  const clock = new RoundClock(() => now++);
  clock.start(2);
  clock.pause();
  assert.equal(clock.state, 'paused');
  assert.equal(clock.remaining(), 1);
});

test('avoiding the last word from another mix swaps rather than burns a prompt', () => {
  const source = ['Apple', 'Banana', 'Carrot'];
  const bag = new WordBag(source, Math.random, { source, remaining: ['Apple', 'Banana'], last: 'Carrot' });
  assert.equal(bag.next('Banana'), 'Apple');
  assert.equal(bag.next(), 'Banana');
});
