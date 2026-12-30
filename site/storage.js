const PREFIX = 'guessperation.v1.';
// Old installs on the same origin may still have scores, settings and per-deck bags.
// Migrate on first read. Never delete the old data or overwrite a newer save.
const LEGACY_PREFIX = 'pass-it.v1.';

// Stay playable on a full or blocked store, even after switching decks.
const unsaved = new Map();
const observed = new Map();

export function hasUnsaved() {
  return unsaved.size > 0;
}

// Compare strings, not parsed bags, when another tab could have advanced a deck.
export function storedChanged(key) {
  if (unsaved.has(key)) return false;
  try {
    return localStorage.getItem(PREFIX + key) !== observed.get(key);
  } catch {
    return false;
  }
}

export function readStored(key) {
  if (unsaved.has(key)) return unsaved.get(key);
  try {
    const saved = localStorage.getItem(PREFIX + key);
    observed.set(key, saved);
    if (saved !== null) return JSON.parse(saved);
    const previous = localStorage.getItem(LEGACY_PREFIX + key);
    if (previous === null) return null;
    const value = JSON.parse(previous);
    saveStored(key, value);
    return value;
  } catch {
    return null;
  }
}

export function saveStored(key, value) {
  try {
    const serialized = JSON.stringify(value);
    localStorage.setItem(PREFIX + key, serialized);
    observed.set(key, serialized);
    unsaved.delete(key);
    return true;
  } catch {
    unsaved.set(key, value);
    return false;
  }
}
