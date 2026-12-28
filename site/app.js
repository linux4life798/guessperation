import {
  PRESETS,
  WordBag,
  RoundClock,
  normalizeSettings,
  normalizeScores,
  durationFor,
  wordsFor,
} from './core.js';

const $ = (id) => document.getElementById(id);
const STORAGE = 'pass-it.v1';
let storageWarningShown = false;
function readStored(key, fallback = null) {
  try {
    return JSON.parse(localStorage.getItem(`${STORAGE}.${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
}

function saveStored(key, value) {
  try {
    localStorage.setItem(`${STORAGE}.${key}`, JSON.stringify(value));
  } catch {
    if (!storageWarningShown) {
      storageWarningShown = true;
      toast('Playing is fine, but this browser couldn’t save your progress.');
    }
  }
}

let settings = normalizeSettings(readStored('settings'));
let scores = normalizeScores(readStored('scores'));
let bank = null;
let bag = null;
let roundNumber = 0;
let currentWord = '';
let awardTeam = null;
let awardBefore = null;
let homeUndo = null;
let screen = 'home';
let loop = null;
let lastTap = -Infinity;
let ignoreEndTapsUntil = 0;
let nextTickAt = 0;
let wakeLock = null;
let wakeRequest = false;
let toastTimeout;
const clock = new RoundClock();

function toast(message) {
  clearTimeout(toastTimeout);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => {
    $('toast').hidden = true;
  }, 3200);
}

class Sounds {
  constructor() {
    this.context = null;
    this.nodes = new Set();
  }
  unlock() {
    if (!settings.sound) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      this.context ||= new Audio();
      if (this.context.state !== 'running') this.context.resume().catch(() => {});
    } catch {
      /* Audio is an enhancement, never a requirement to play. */
    }
  }
  tone(frequency, duration, volume = 0.06, delay = 0, type = 'sine') {
    if (!settings.sound || !this.context || this.context.state !== 'running') return;
    try {
      const context = this.context;
      const start = context.currentTime + delay;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      oscillator.connect(gain).connect(context.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
        this.nodes.delete(oscillator);
      };
      this.nodes.add(oscillator);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    } catch {
      /* Browsers may interrupt an audio context on backgrounding. */
    }
  }
  tick(urgent) {
    this.tone(urgent ? 1040 : 820, 0.045, urgent ? 0.085 : 0.055);
  }
  next() {
    this.tone(640, 0.05, 0.045);
  }
  buzzer() {
    this.stop();
    for (let i = 0; i < 3; i++) {
      this.tone(150, 0.25, 0.16, i * 0.32, 'sawtooth');
      this.tone(210, 0.25, 0.08, i * 0.32, 'triangle');
    }
  }
  stop() {
    for (const node of this.nodes) {
      try {
        node.stop();
      } catch {}
    }
    this.nodes.clear();
  }
}

const sounds = new Sounds();
function vibrate(pattern) {
  if (settings.haptics && navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch {}
  }
}

async function acquireWakeLock() {
  if (
    !settings.keepAwake ||
    !navigator.wakeLock ||
    clock.state !== 'running' ||
    document.hidden ||
    wakeLock ||
    wakeRequest
  )
    return;
  wakeRequest = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (clock.state !== 'running' || document.hidden || !settings.keepAwake) {
      await lock.release();
      return;
    }
    wakeLock = lock;
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = null;
    });
  } catch {
    /* Battery settings and browser support can prevent wake locks. */
  } finally {
    wakeRequest = false;
  }
}

function releaseWakeLock() {
  const previous = wakeLock;
  wakeLock = null;
  if (previous) previous.release().catch(() => {});
}

function showScreen(next, focusTarget = null) {
  screen = next;
  for (const name of ['home', 'play', 'pause', 'end']) $(`${name}-screen`).hidden = name !== next;
  document.body.dataset.state = { home: 'idle', play: 'running', pause: 'paused', end: 'ended' }[
    next
  ];
  $('open-settings').hidden = next !== 'home';
  window.scrollTo(0, 0);
  if (focusTarget) $(focusTarget).focus({ preventScroll: true });
}

function syncSound() {
  const button = $('sound-toggle');
  button.classList.toggle('is-muted', !settings.sound);
  button.setAttribute('aria-pressed', String(settings.sound));
  button.setAttribute('aria-label', settings.sound ? 'Mute sound' : 'Turn sound on');
  button.title = settings.sound ? 'Sound on' : 'Sound off';
}

function categoryName() {
  return bank?.categories.find((item) => item.id === settings.category)?.name || 'General';
}

function renderScores() {
  document.querySelectorAll('[data-team-name]').forEach((el) => {
    el.textContent = settings.teamNames[Number(el.dataset.teamName)];
  });
  document.querySelectorAll('[data-score]').forEach((el) => {
    el.textContent = scores[Number(el.dataset.score)];
  });
  document.querySelectorAll('[data-home-score]').forEach((el) => {
    const team = Number(el.dataset.homeScore);
    const unit = scores[team] === 1 ? 'point' : 'points';
    el.setAttribute('aria-label', `${settings.teamNames[team]}, ${scores[team]} ${unit}. Add one point.`);
  });
  document.querySelectorAll('[data-award]').forEach((el) => {
    const team = Number(el.dataset.award);
    el.disabled = awardTeam !== null;
    el.classList.toggle('awarded', awardTeam === team);
    el.querySelector('strong').textContent = awardTeam === team ? '✓' : '+1';
    el.setAttribute('aria-label', `Give one point to ${settings.teamNames[team]}`);
  });
  $('end-scores').textContent =
    `${settings.teamNames[0]} ${scores[0]} · ${settings.teamNames[1]} ${scores[1]}`;
  $('award-prompt').textContent =
    awardTeam === null
      ? 'Give a point to either team. Your call.'
      : `A point for ${settings.teamNames[awardTeam]}.`;
  $('undo-award').hidden = awardTeam === null;
  $('undo-home').hidden = homeUndo === null;
  $('home-scores').hidden = !settings.scoring;
  $('award-panel').hidden = !settings.scoring;
  [0, 1].forEach((i) => {
    const b = $(i === 0 ? 'subtract-one' : 'subtract-two');
    b.textContent = `${settings.teamNames[i]} −1`;
    b.disabled = scores[i] === 0;
  });
  $('reset-scores').disabled = scores.every((value) => value === 0);
}

function renderHome() {
  $('deck-name').textContent = categoryName();
  $('deck-count').textContent = bank
    ? `${wordsFor(bank, settings.category).length.toLocaleString()} words & phrases`
    : 'Loading words…';
  const preset = PRESETS[settings.pace];
  $('pace-summary').textContent = `Surprise timer · ${preset.min}–${preset.max} seconds`;
  syncSound();
  renderScores();
}

function rebuildBag() {
  bag = new WordBag(
    wordsFor(bank, settings.category),
    Math.random,
    readStored(`deck.${settings.category}`)
  );
}

function drawWord() {
  currentWord = bag.next();
  $('word-text').textContent = currentWord;
  $('word-text').classList.toggle('long', currentWord.length > 18);
  $('word-card').setAttribute('aria-label', `${currentWord}. Tap for the next word.`);
  $('word-card').classList.remove('bump');
  void $('word-card').offsetWidth;
  $('word-card').classList.add('bump');
  saveStored(`deck.${settings.category}`, bag.snapshot());
}

function renderTimer() {
  const remaining = clock.remaining();
  $('timer-text').textContent = settings.showCountdown
    ? `${Math.ceil(remaining / 1000)} sec left`
    : 'Clock’s ticking';
  const beat = remaining <= 10000 ? 0.26 : remaining <= 25000 ? 0.5 : 0.9;
  $('timer-status').style.setProperty('--beat', `${beat}s`);
}

function stopLoop() {
  clearInterval(loop);
  loop = null;
}

function update() {
  if (clock.state !== 'running') return;
  if (clock.tick() === 'ended') {
    finishRound();
    return;
  }
  renderTimer();
  const now = Date.now();
  if (now >= nextTickAt) {
    const remaining = clock.remaining();
    if (!document.hidden) sounds.tick(remaining <= 10000);
    nextTickAt = now + (remaining <= 10000 ? 260 : remaining <= 25000 ? 500 : 900);
  }
}

function startLoop() {
  stopLoop();
  loop = setInterval(update, 60);
}

function startRound() {
  if (!bag || clock.state === 'running' || clock.state === 'paused') return;
  sounds.unlock();
  sounds.stop();
  vibrate(0);
  awardTeam = null;
  awardBefore = null;
  homeUndo = null;
  roundNumber++;
  clock.start(durationFor(settings.pace));
  nextTickAt = Date.now() + 700;
  lastTap = performance.now();
  $('round-label').textContent = `ROUND ${roundNumber}`;
  $('play-category').textContent = categoryName().toLocaleUpperCase('en');
  drawWord();
  renderTimer();
  showScreen('play', 'word-card');
  acquireWakeLock();
  startLoop();
}

function nextWord() {
  update(); // A tap at the buzzer cannot advance the word or extend the round.
  if (clock.state !== 'running') return;
  const now = performance.now();
  if (now - lastTap < 180) return; // Ignore accidental double-taps during handoff.
  lastTap = now;
  sounds.unlock();
  drawWord();
  sounds.next();
  vibrate(12);
}

function finishRound() {
  stopLoop();
  releaseWakeLock();
  $('last-word-text').textContent = currentWord;
  renderScores();
  ignoreEndTapsUntil = performance.now() + 800;
  showScreen('end', 'end-heading');
  sounds.buzzer();
  vibrate([200, 90, 200, 90, 450]);
}

function pauseRound() {
  update();
  if (clock.state !== 'running') return;
  clock.pause();
  if (clock.state === 'ended') {
    finishRound();
    return;
  }
  stopLoop();
  sounds.stop();
  releaseWakeLock();
  showScreen('pause', 'resume-round');
}

function resumeRound() {
  if (clock.state !== 'paused') return;
  sounds.unlock();
  clock.resume();
  nextTickAt = Date.now() + 400;
  showScreen('play', 'word-card');
  acquireWakeLock();
  startLoop();
  update();
}

function goHome() {
  clock.stop();
  stopLoop();
  sounds.stop();
  vibrate(0);
  releaseWakeLock();
  renderHome();
  showScreen('home', 'start-round');
}

function openSettings() {
  if (screen !== 'home') return;
  const form = $('settings-form');
  form.elements.category.value = settings.category;
  form.elements.pace.value = settings.pace;
  for (const key of ['sound', 'haptics', 'showCountdown', 'keepAwake', 'scoring'])
    form.elements[key].checked = settings[key];
  form.elements.teamOne.value = settings.teamNames[0];
  form.elements.teamTwo.value = settings.teamNames[1];
  renderScores();
  $('settings-dialog').showModal();
}

function adjustHomeScore(team, change) {
  if (screen !== 'home') return;
  homeUndo = [...scores];
  scores[team] = Math.max(0, Math.min(999, scores[team] + change));
  saveStored('scores', scores);
  renderScores();
}

// A late tap on the old card can hit a new button at the same coordinates.
// Leave keyboard and assistive activations (detail === 0) available immediately.
$('end-screen').addEventListener(
  'click',
  (event) => {
    if (event.detail > 0 && performance.now() < ignoreEndTapsUntil) event.stopPropagation();
  },
  { capture: true }
);

$('start-round').addEventListener('click', startRound);
$('next-round').addEventListener('click', startRound);
$('word-card').addEventListener('click', nextWord);
$('pause-round').addEventListener('click', pauseRound);
$('resume-round').addEventListener('click', resumeRound);
$('end-round').addEventListener('click', goHome);
$('back-home').addEventListener('click', goHome);
document.querySelector('.brand').addEventListener('click', (event) => {
  event.preventDefault();
  if (clock.state === 'running') pauseRound();
  else if (screen === 'end') goHome();
});
$('sound-toggle').addEventListener('click', () => {
  settings.sound = !settings.sound;
  if (settings.sound) {
    sounds.unlock();
    sounds.tone(650, 0.08);
  } else sounds.stop();
  saveStored('settings', settings);
  syncSound();
});
$('open-settings').addEventListener('click', openSettings);
$('deck-button').addEventListener('click', openSettings);
$('open-help').addEventListener('click', () => $('help-dialog').showModal());
document
  .querySelectorAll('.close-dialog')
  .forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach((dialog) =>
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      dialog.close();
  })
);
$('settings-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const previousCategory = settings.category;
  settings = normalizeSettings({
    category: form.elements.category.value,
    pace: form.elements.pace.value,
    sound: form.elements.sound.checked,
    haptics: form.elements.haptics.checked,
    showCountdown: form.elements.showCountdown.checked,
    keepAwake: form.elements.keepAwake.checked,
    scoring: form.elements.scoring.checked,
    teamNames: [form.elements.teamOne.value, form.elements.teamTwo.value],
  });
  if (bank && previousCategory !== settings.category) rebuildBag();
  if (!settings.sound) sounds.stop();
  else sounds.unlock();
  saveStored('settings', settings);
  renderHome();
  $('settings-dialog').close();
});
document
  .querySelectorAll('[data-home-score]')
  .forEach((button) =>
    button.addEventListener('click', () => adjustHomeScore(Number(button.dataset.homeScore), 1))
  );
$('subtract-one').addEventListener('click', () => adjustHomeScore(0, -1));
$('subtract-two').addEventListener('click', () => adjustHomeScore(1, -1));
$('undo-home').addEventListener('click', () => {
  if (!homeUndo) return;
  scores = homeUndo;
  homeUndo = null;
  saveStored('scores', scores);
  renderScores();
});
$('reset-scores').addEventListener('click', () => {
  if (window.confirm('Reset both scores to zero?')) {
    homeUndo = [...scores];
    scores = [0, 0];
    saveStored('scores', scores);
    renderScores();
    toast('Fresh scoreboard.');
  }
});
document.querySelectorAll('[data-award]').forEach((button) =>
  button.addEventListener('click', () => {
    if (screen !== 'end' || awardTeam !== null || !settings.scoring) return;
    awardTeam = Number(button.dataset.award);
    awardBefore = [...scores];
    scores[awardTeam] = Math.min(999, scores[awardTeam] + 1);
    saveStored('scores', scores);
    renderScores();
    vibrate(25);
  })
);
$('undo-award').addEventListener('click', () => {
  if (awardTeam === null || !awardBefore) return;
  scores = awardBefore;
  awardTeam = null;
  awardBefore = null;
  saveStored('scores', scores);
  renderScores();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && clock.state === 'running') {
    event.preventDefault();
    pauseRound();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    sounds.stop();
    releaseWakeLock();
  } else if (clock.state === 'running') {
    sounds.unlock();
    update();
    acquireWakeLock();
  }
});
window.addEventListener('pageshow', () => {
  if (clock.state === 'running') {
    update();
    acquireWakeLock();
  }
});
window.addEventListener('pagehide', () => {
  sounds.stop();
  releaseWakeLock();
});

async function prepareOffline() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    const ready = await navigator.serviceWorker.ready;
    if (ready.scope === registration.scope)
      $('offline-status').textContent = 'Ready for offline play';
  } catch {
    /* Normal online play remains available if caching is blocked. */
  }
}

async function loadBank() {
  $('load-error').hidden = true;
  $('start-round').disabled = true;
  try {
    const response = await fetch('./words.json');
    if (!response.ok) throw new Error('Word bank unavailable');
    const loaded = await response.json();
    if (!Array.isArray(loaded.categories) || !wordsFor(loaded).length)
      throw new Error('Invalid word bank');
    bank = loaded;
    if (
      settings.category !== 'general' &&
      !bank.categories.some((item) => item.id === settings.category)
    )
      settings.category = 'general';
    const options = bank.categories.map(
      (item) => new Option(`${item.name} · ${wordsFor(bank, item.id).length}`, item.id)
    );
    $('category-select').replaceChildren(
      new Option('General — a bit of everything', 'general'),
      ...options
    );
    rebuildBag();
    renderHome();
    $('start-round').disabled = false;
    $('open-settings').disabled = false;
    $('deck-button').disabled = false;
    prepareOffline();
  } catch {
    $('load-error').hidden = false;
    $('deck-count').textContent = 'Words not loaded';
  }
}
$('retry-load').addEventListener('click', loadBank);
showScreen('home');
renderHome();
loadBank();
