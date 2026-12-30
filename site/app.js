import {
  PRESETS,
  MAX_SCORE,
  WordBag,
  RoundClock,
  normalizeSettings,
  normalizeScores,
  durationFor,
  wordsFor,
} from './core.js';
import { Sounds } from './sound.js';
import { readStored, saveStored } from './storage.js';

const $ = (id) => document.getElementById(id);
let storageWarningShown = false;

function save(key, value) {
  if (!saveStored(key, value) && !storageWarningShown) {
    storageWarningShown = true;
    toast('Playing is fine, but this browser couldn’t save your progress.');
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
const sounds = new Sounds(() => settings.sound);

function toast(message) {
  clearTimeout(toastTimeout);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimeout = setTimeout(() => {
    $('toast').hidden = true;
  }, 3200);
}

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
  document.querySelectorAll('.score-row').forEach((row, team) => {
    const unit = scores[team] === 1 ? 'point' : 'points';
    const total = `${settings.teamNames[team]}, ${scores[team]} ${unit}`;
    row.querySelectorAll('[data-step]').forEach((button) => {
      const add = button.dataset.step === '1';
      button.disabled = add ? scores[team] === MAX_SCORE : scores[team] === 0;
      button.setAttribute('aria-label', `${total}. ${add ? 'Add' : 'Subtract'} one point.`);
    });
  });
  document.querySelectorAll('[data-award]').forEach((el) => {
    const team = Number(el.dataset.award);
    el.disabled = awardTeam !== null || scores[team] === MAX_SCORE;
    el.classList.toggle('awarded', awardTeam === team);
    el.querySelector('strong').textContent = awardTeam === team ? '✓' : '+1';
    el.setAttribute('aria-label', `Give one point to ${settings.teamNames[team]}`);
  });
  $('end-scores').textContent =
    `${settings.teamNames[0]}: ${scores[0]} · ${settings.teamNames[1]}: ${scores[1]}`;
  $('award-prompt').textContent =
    awardTeam === null
      ? 'Give the other team a point (optional)'
      : `A point for ${settings.teamNames[awardTeam]}.`;
  $('undo-award').hidden = awardTeam === null;
  $('undo-home').hidden = homeUndo === null;
  $('home-scores').hidden = !settings.scoring;
  $('award-panel').hidden = !settings.scoring;
  $('back-home').textContent = settings.scoring ? 'Home & scores' : 'Back home';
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
  $('word-card').setAttribute('aria-label', `${currentWord}. Guessed it? Tap, then pass.`);
  $('word-card').classList.remove('bump');
  void $('word-card').offsetWidth;
  $('word-card').classList.add('bump');
  save(`deck.${settings.category}`, bag.snapshot());
}

// Share a single tempo between the pulsing dot and audible tick.
function tickInterval(remaining) {
  return remaining <= 10000 ? 260 : remaining <= 25000 ? 500 : 900;
}

function renderTimer() {
  const remaining = clock.remaining();
  $('timer-text').textContent = settings.showCountdown
    ? `${Math.ceil(remaining / 1000)} sec left`
    : 'Clock’s ticking';
  const beat = tickInterval(remaining);
  $('timer-status').style.setProperty('--beat', `${beat}ms`);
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
    nextTickAt = now + tickInterval(remaining);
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
  lastTap = performance.now();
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
  $('team-fields').hidden = !settings.scoring;
  $('settings-dialog').showModal();
  form.scrollTop = 0;
}

function adjustHomeScore(team, change) {
  if (screen !== 'home' || !settings.scoring) return;
  const next = scores[team] + change;
  if (next < 0 || next > MAX_SCORE) return;
  homeUndo = [...scores];
  scores[team] = next;
  save('scores', scores);
  renderScores();
}

// A double tap can hit a different control when a screen or dialog changes.
// Compare viewport coordinates: returning to the scores can scroll the page.
const REPEAT_PRESS_MS = 350;
const REPEAT_RADIUS_PX = 44; // About one tap target of thumb drift.
let lastPress = null;
function guardRepeatPress(event) {
  if (event.detail === 0) return; // Keyboard or assistive activation.
  const view = event.target.closest('dialog') || screen;
  const now = performance.now();
  const { clientX: x, clientY: y } = event;
  if (
    lastPress &&
    view !== lastPress.view &&
    now - lastPress.time < REPEAT_PRESS_MS &&
    Math.hypot(x - lastPress.x, y - lastPress.y) < REPEAT_RADIUS_PX
  ) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (event.type === 'click') lastPress = { view, x, y, time: now };
}
document.addEventListener('mousedown', guardRepeatPress, true); // Preserve focus, too.
document.addEventListener('click', guardRepeatPress, true);

// The buzzer can change screens without any preceding tap.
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
$('skip-word').addEventListener('click', nextWord);
$('pause-round').addEventListener('click', pauseRound);
$('resume-round').addEventListener('click', resumeRound);
$('end-round').addEventListener('click', goHome);
$('back-home').addEventListener('click', () => {
  goHome();
  if (settings.scoring) {
    $('home-scores').focus({ preventScroll: true });
    $('home-scores').scrollIntoView({ block: 'nearest' });
  }
});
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
  save('settings', settings);
  syncSound();
});
$('open-settings').addEventListener('click', openSettings);
$('deck-button').addEventListener('click', openSettings);
// The on-screen keyboard can shrink the form after the name field gets focus.
window.addEventListener('resize', () => {
  document.querySelector('#team-fields input:focus')?.scrollIntoView({ block: 'nearest' });
});
$('open-help').addEventListener('click', () => {
  const guide = $('help-dialog');
  guide.showModal();
  guide.scrollTop = 0; // Show both seating diagrams again, even after scrolling to the rules.
});
document
  .querySelectorAll('.close-dialog')
  .forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
// Only Help dismisses on an outside tap. Settings may contain unsaved edits.
$('help-dialog').addEventListener('click', (event) => {
  const dialog = event.currentTarget;
  if (event.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (
    event.clientX < r.left ||
    event.clientX > r.right ||
    event.clientY < r.top ||
    event.clientY > r.bottom
  ) {
    dialog.close();
  }
});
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
  save('settings', settings);
  renderHome();
  $('settings-dialog').close();
});
$('setting-scoring').addEventListener('change', (event) => {
  $('team-fields').hidden = !event.target.checked;
});
document.querySelectorAll('.score-row').forEach((row, team) => {
  row.querySelectorAll('[data-step]').forEach((button) => {
    button.addEventListener('click', () => adjustHomeScore(team, Number(button.dataset.step)));
  });
});
$('undo-home').addEventListener('click', () => {
  if (!homeUndo) return;
  scores = homeUndo;
  homeUndo = null;
  save('scores', scores);
  renderScores();
});
$('reset-scores').addEventListener('click', () => {
  if (window.confirm('Reset both scores to zero?')) {
    homeUndo = [...scores];
    scores = [0, 0];
    save('scores', scores);
    renderScores();
    $('undo-home').focus({ preventScroll: true });
  }
});
document.querySelectorAll('[data-award]').forEach((button) =>
  button.addEventListener('click', () => {
    if (screen !== 'end' || awardTeam !== null || !settings.scoring) return;
    const team = Number(button.dataset.award);
    if (scores[team] === MAX_SCORE) return;
    awardTeam = team;
    awardBefore = [...scores];
    scores[team]++;
    save('scores', scores);
    renderScores();
    vibrate(25);
  })
);
$('undo-award').addEventListener('click', () => {
  if (awardTeam === null || !awardBefore) return;
  scores = awardBefore;
  awardTeam = null;
  awardBefore = null;
  save('scores', scores);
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
