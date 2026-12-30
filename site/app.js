import {
  PRESETS,
  MAX_SCORE,
  WordBag,
  RoundClock,
  normalizeSettings,
  normalizeScores,
  durationFor,
  wordsFor,
  cleanWords,
} from './core.js';
import { Sounds } from './sound.js';
import { hasUnsaved, readStored, saveStored, storedChanged } from './storage.js';

const $ = (id) => document.getElementById(id);
function save(key, value) {
  saveStored(key, value);
  showSaveStatus();
}

function showSaveStatus() {
  $('save-warning').hidden = $('save-status').hidden = !hasUnsaved();
}

let settings = normalizeSettings(readStored('settings'));
let scores = normalizeScores(readStored('scores'));
let bank = null;
let bag = null;
let roundNumber = 0;
let currentWord = '';
let awardTeam = null;
let scoreUndo = null;
let screen = 'home';
let loop = null;
let lastTap = -Infinity;
let ignoreEndTapsUntil = 0;
let nextTickAt = 0;
let wakeLock = null;
let wakeRequest = false;
const clock = new RoundClock();
const sounds = new Sounds(() => settings.sound);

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

// The totals belong to the browser, not to a particular open tab. Never undo
// a change on top of a newer score or rely on a sleeping tab receiving events.
function refreshScores() {
  if (!storedChanged('scores')) return false;
  scores = normalizeScores(readStored('scores'));
  scoreUndo = null;
  renderScores();
  return true;
}

function renderScores() {
  const [first, second] = settings.teamNames;
  const sameName = first.toLowerCase() === second.toLowerCase();
  const names = sameName
    ? [`Team 1: ${first}`, `Team 2: ${second}`]
    : settings.teamNames;
  document.querySelectorAll('[data-team-name]').forEach((el) => {
    el.textContent = names[Number(el.dataset.teamName)];
  });
  document.querySelectorAll('[data-score]').forEach((el) => {
    el.textContent = scores[Number(el.dataset.score)];
  });
  document.querySelectorAll('.score-row').forEach((row, team) => {
    const unit = scores[team] === 1 ? 'point' : 'points';
    const total = `${names[team]}, ${scores[team]} ${unit}`;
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
    el.setAttribute('aria-label', `Give one point to ${names[team]}`);
  });
  const shortNames = sameName ? ['Team 1', 'Team 2'] : names;
  $('end-scores').textContent =
    `${shortNames[0]}: ${scores[0]} · ${shortNames[1]}: ${scores[1]}`;
  $('award-prompt').textContent =
    awardTeam === null
      ? 'Give the other team a point (optional)'
      : `A point for ${shortNames[awardTeam]}.`;
  $('undo-award').hidden = awardTeam === null || !scoreUndo;
  $('undo-home').hidden = scoreUndo === null;
  $('home-scores').hidden = !settings.scoring;
  $('award-panel').hidden = !settings.scoring;
  $('back-home').textContent = settings.scoring ? 'Home & scores' : 'Back home';
  $('reset-scores').disabled = scores.every((value) => value === 0);
}

function renderHome() {
  const name = categoryName();
  $('deck-name').textContent = name;
  $('deck-button').setAttribute('aria-label', `Word mix: ${name}. Open settings`);
  $('deck-count').textContent = bag
    ? `${bag.words.length.toLocaleString()} words & phrases`
    : 'Loading words…';
  const preset = PRESETS[settings.pace];
  $('timer-status').classList.toggle('countdown', settings.showCountdown);
  const mode = settings.showCountdown ? 'Countdown' : 'Surprise timer';
  $('pace-summary').textContent = `${mode} · ${preset.min}–${preset.max} seconds`;
  syncSound();
  showSaveStatus();
  renderScores();
}

function deckKey() {
  return `deck.${settings.category}`;
}

function rebuildBag() {
  bag = new WordBag(wordsFor(bank, settings.category), Math.random, readStored(deckKey()));
}

function applySettings(next) {
  if (!bank.categories.some((item) => item.id === next.category)) next.category = 'general';
  const changed = !bag || next.category !== settings.category;
  settings = next;
  if (changed) rebuildBag();
  if (!settings.sound) sounds.stop();
  renderHome();
}

function refreshStored() {
  refreshScores();
  if (bank && screen === 'home' && !$('settings-dialog').open && storedChanged('settings')) {
    applySettings(normalizeSettings(readStored('settings')));
  }
}

function drawWord() {
  if (storedChanged(deckKey())) rebuildBag();
  currentWord = bag.next(currentWord);
  $('word-text').textContent = currentWord;
  $('word-text').classList.toggle('long', currentWord.length > 18);
  $('word-card').setAttribute('aria-label', `${currentWord}. Guessed it? Tap, then pass.`);
  $('word-card').classList.remove('bump');
  void $('word-card').offsetWidth;
  $('word-card').classList.add('bump');
  save(deckKey(), bag.snapshot());
}

// Share a single tempo between the pulsing dot and audible tick.
function tickInterval(remaining) {
  return remaining <= 10000 ? 300 : remaining <= 25000 ? 500 : 900;
}

function renderTimer() {
  const remaining = clock.remaining();
  const beat = tickInterval(remaining);
  const text = settings.showCountdown
    ? `${Math.ceil(remaining / 1000)} sec left`
    : beat === 300 && !settings.sound ? 'Hurry!' : 'Clock’s ticking';
  if ($('timer-text').textContent !== text) $('timer-text').textContent = text;
  const pill = $('timer-status');
  if (pill.style.getPropertyValue('--beat') !== `${beat}ms`) {
    pill.style.setProperty('--beat', `${beat}ms`);
    pill.classList.toggle('urgent', beat === 300);
  }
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
    const beat = tickInterval(remaining);
    if (!document.hidden) sounds.tick(beat === 300);
    nextTickAt = now + beat;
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
  scoreUndo = null;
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
  refreshScores();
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
  awardTeam = null;
  showScreen('home', 'start-round');
  refreshStored();
  renderHome();
}

function openSettings() {
  if (screen !== 'home') return;
  refreshStored();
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
  refreshScores();
  const next = scores[team] + change;
  if (next < 0 || next > MAX_SCORE) return;
  scoreUndo = [...scores];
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
function guardBuzzer(event) {
  if (event.detail > 0 && performance.now() < ignoreEndTapsUntil) {
    event.preventDefault();
    event.stopPropagation();
  }
}
$('end-screen').addEventListener('mousedown', guardBuzzer, true);
$('end-screen').addEventListener('click', guardBuzzer, true);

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
$('sound-toggle').addEventListener('click', () => {
  refreshStored();
  settings.sound = !settings.sound;
  if (settings.sound) {
    sounds.unlock();
    sounds.tone(650, 0.08);
  } else sounds.stop();
  save('settings', settings);
  syncSound();
});
$('open-settings').addEventListener('click', openSettings);
$('deck-button').addEventListener('click', () => {
  openSettings();
  $('category-select').focus({ preventScroll: true });
});
$('settings-dialog').addEventListener('close', refreshStored);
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
  const next = normalizeSettings({
    category: form.elements.category.value,
    pace: form.elements.pace.value,
    sound: form.elements.sound.checked,
    haptics: form.elements.haptics.checked,
    showCountdown: form.elements.showCountdown.checked,
    keepAwake: form.elements.keepAwake.checked,
    scoring: form.elements.scoring.checked,
    teamNames: [form.elements.teamOne.value, form.elements.teamTwo.value],
  });
  applySettings(next);
  sounds.unlock();
  save('settings', settings);
  $('settings-dialog').close();
});
$('setting-scoring').addEventListener('change', (event) => {
  $('team-fields').hidden = !event.target.checked;
});
document.querySelectorAll('.score-row').forEach((row, team) => {
  row.querySelectorAll('[data-step]').forEach((button) => {
    button.addEventListener('click', () => {
      adjustHomeScore(team, Number(button.dataset.step));
      if (button.disabled) $('home-scores').focus({ preventScroll: true });
    });
  });
});
function undoScore() {
  if (refreshScores() || !scoreUndo) return;
  const team = awardTeam;
  scores = scoreUndo;
  scoreUndo = null;
  awardTeam = null;
  save('scores', scores);
  renderScores();
  if (team === null) $('home-scores').focus();
  else document.querySelector(`[data-award="${team}"]`).focus();
}
$('undo-home').addEventListener('click', undoScore);
$('undo-award').addEventListener('click', undoScore);
$('reset-scores').addEventListener('click', () => {
  if (refreshScores() || !window.confirm('Reset both scores to zero?')) return;
  if (refreshScores()) return; // The score may have changed during confirmation.
  scoreUndo = scores;
  scores = [0, 0];
  save('scores', scores);
  renderScores();
  $('undo-home').focus({ preventScroll: true });
});
document.querySelectorAll('[data-award]').forEach((button) =>
  button.addEventListener('click', () => {
    if (screen !== 'end' || awardTeam !== null || !settings.scoring) return;
    refreshScores();
    const team = Number(button.dataset.award);
    if (scores[team] === MAX_SCORE) return;
    awardTeam = team;
    scoreUndo = [...scores];
    scores[team]++;
    save('scores', scores);
    renderScores();
    $('undo-award').focus({ preventScroll: true });
    vibrate(25);
  })
);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && clock.state === 'running') {
    event.preventDefault();
    pauseRound();
  }
});
function onReturn() {
  if (document.hidden) return;
  refreshStored();
  if (screen === 'end') ignoreEndTapsUntil = performance.now() + 800;
  if (clock.state === 'running') {
    sounds.unlock();
    update();
    acquireWakeLock();
  }
}
window.addEventListener('storage', refreshStored);
window.addEventListener('pageshow', onReturn);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    sounds.stop();
    releaseWakeLock();
  } else onReturn();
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
    if (ready.scope !== registration.scope || !ready.active) return;
    const channel = new MessageChannel();
    // An older worker may not understand this check yet.
    const complete = await new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(false), 4000);
      channel.port1.onmessage = ({ data }) => {
        clearTimeout(timeout);
        resolve(data === true);
      };
      ready.active.postMessage('check-offline', [channel.port2]);
    });
    channel.port1.close();
    $('offline-status').textContent = complete ? 'Ready for offline play' : 'Online only';
  } catch {
    /* Normal online play remains available if caching is blocked. */
  }
}

async function loadBank() {
  $('load-error').hidden = true;
  $('deck-count').textContent = 'Loading words…';
  $('start-round').disabled = true;
  try {
    const response = await fetch('./words.json');
    if (!response.ok) throw new Error('Word bank unavailable');
    const loaded = await response.json();
    const categories = [];
    for (const item of loaded.categories) {
      if (typeof item?.id !== 'string' || !/^[a-z][a-z-]{0,38}$/.test(item.id) ||
          item.id === 'general' || typeof item.name !== 'string' || !item.name.trim()) continue;
      const words = cleanWords(item.words);
      if (words.length) categories.push({ id: item.id, name: item.name, words });
    }
    if (!wordsFor({ categories }).length) throw new Error('General needs words');
    bank = { categories };
    $('category-select').replaceChildren(
      new Option('General — a bit of everything', 'general'),
      ...categories.map((item) => new Option(`${item.name} · ${item.words.length}`, item.id))
    );
    applySettings(normalizeSettings(readStored('settings')));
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
// The three presets are fixed game data, not saved user input.
for (const [id, preset] of Object.entries(PRESETS)) {
  const label = document.createElement('label');
  label.innerHTML = `<input type="radio" name="pace" value="${id}">
    <span><strong>${preset.label}</strong><small>${preset.min}–${preset.max} sec</small></span>`;
  document.querySelector('.pace-options').append(label);
}
showScreen('home');
renderHome();
loadBank();
