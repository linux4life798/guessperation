// Pure game logic. No browser or timing APIs are required to test it.
export const PRESETS = Object.freeze({
  quick: { label: 'Quick', min: 30, max: 60 },
  classic: { label: 'Classic', min: 45, max: 90 },
  relaxed: { label: 'Relaxed', min: 75, max: 120 },
});

export function normalizeSettings(value) {
  const v = value && typeof value === 'object' ? value : {};
  const flag = (key, fallback) => (typeof v[key] === 'boolean' ? v[key] : fallback);
  return {
    category: typeof v.category === 'string' && v.category.length < 40 ? v.category : 'general',
    pace: typeof v.pace === 'string' && Object.hasOwn(PRESETS, v.pace) ? v.pace : 'classic',
    sound: flag('sound', true),
    haptics: flag('haptics', true),
    showCountdown: flag('showCountdown', false),
    keepAwake: flag('keepAwake', true),
    scoring: flag('scoring', true),
    teamNames: [0, 1].map((i) =>
      typeof v.teamNames?.[i] === 'string' && v.teamNames[i].trim()
        ? v.teamNames[i].trim().slice(0, 20)
        : `Team ${i + 1}`
    ),
  };
}

export const MAX_SCORE = 999;

export function normalizeScores(value) {
  return [0, 1].map((i) =>
    Number.isSafeInteger(value?.[i]) ? Math.max(0, Math.min(MAX_SCORE, value[i])) : 0
  );
}

export function cleanWords(input) {
  const seen = new Set();
  return (Array.isArray(input) ? input : []).flatMap((value) => {
    if (typeof value !== 'string') return [];
    const word = value.trim().replace(/\s+/g, ' ');
    const key = word.toLocaleLowerCase('en');
    if (!word || word.length > 64 || seen.has(key)) return [];
    seen.add(key);
    return [word];
  });
}

export function wordsFor(bank, category = 'general') {
  const categories = Array.isArray(bank?.categories) ? bank.categories : [];
  const selected = categories.find((item) => item.id === category);
  return cleanWords(
    category !== 'general' && selected
      ? selected.words
      : categories.flatMap((item) => item.words || [])
  );
}

export function durationFor(pace, random = Math.random) {
  const { min, max } = PRESETS[pace] || PRESETS.classic;
  return (min + Math.floor(random() * (max - min + 1))) * 1000;
}

export class WordBag {
  constructor(words, random = Math.random, saved = null) {
    this.words = cleanWords(words);
    if (!this.words.length) throw new Error('A word bag needs words.');
    this.random = random;
    this.remaining = [];
    this.last = null;
    // Match the exact source list, not merely its length, before restoring.
    if (
      saved &&
      JSON.stringify(saved.source) === JSON.stringify(this.words) &&
      Array.isArray(saved.remaining) &&
      new Set(saved.remaining).size === saved.remaining.length &&
      saved.remaining.every((word) => this.words.includes(word)) &&
      (saved.last === null || this.words.includes(saved.last))
    ) {
      this.remaining = [...saved.remaining];
      this.last = saved.last;
    }
  }
  next() {
    if (!this.remaining.length) {
      this.remaining = [...this.words];
      for (let i = this.remaining.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.remaining[i], this.remaining[j]] = [this.remaining[j], this.remaining[i]];
      }
      const end = this.remaining.length - 1;
      if (end > 0 && this.remaining[end] === this.last) {
        [this.remaining[0], this.remaining[end]] = [this.remaining[end], this.remaining[0]];
      }
    }
    this.last = this.remaining.pop();
    return this.last;
  }
  snapshot() {
    return { source: [...this.words], remaining: [...this.remaining], last: this.last };
  }
}

export class RoundClock {
  constructor(now = Date.now) {
    this.now = now;
    this.stop();
  }
  start(duration) {
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('Invalid round duration');
    this.duration = duration;
    this.deadline = this.now() + duration;
    this.state = 'running';
  }
  remaining() {
    if (this.state === 'paused') return this.savedRemaining;
    return this.state === 'running' ? Math.max(0, this.deadline - this.now()) : 0;
  }
  tick() {
    if (this.state === 'running' && this.remaining() === 0) this.state = 'ended';
    return this.state;
  }
  pause() {
    if (this.tick() !== 'running') return;
    this.savedRemaining = this.remaining();
    this.state = 'paused';
  }
  resume() {
    if (this.state !== 'paused') return;
    this.deadline = this.now() + this.savedRemaining;
    this.state = 'running';
  }
  stop() {
    this.state = 'idle';
    this.deadline = 0;
    this.duration = 0;
    this.savedRemaining = 0;
  }
}
