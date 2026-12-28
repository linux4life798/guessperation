const PREFIX = 'guessperation.v1.';
// Old installs on the same origin may still have scores, settings and per-deck bags.
// Migrate on first read. Never delete the old data or overwrite a newer save.
const LEGACY_PREFIX = 'pass-it.v1.';

export function readStored(key) {
  try {
    const saved = localStorage.getItem(PREFIX + key);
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
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    // A blocked or full store shouldn't stop a round.
    return false;
  }
}
