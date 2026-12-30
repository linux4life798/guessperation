# Guessperation

**The faster it ticks, the worse the clues get.**

You see **Waffle**. You say **“A pancake with abs!”** Your friends guess it. You pass the phone before it buzzes.

[**Play Guessperation**](https://guessperation.hesling.com/)

<p align="center">
  <img src="docs/screenshots/home.png" width="32%" alt="Home screen with a Waffle example, the General deck and the Play button">
  <img src="docs/screenshots/gameplay.png" width="32%" alt="Gameplay showing the word Banana with Skip and Pause controls">
  <img src="docs/screenshots/buzzer.png" width="32%" alt="Buzzer screen showing Banana, optional team scoring and Start next round">
</p>

Guessperation is a pass-the-phone party game built with HTML, CSS and JavaScript. No build step, backend, accounts, ads, analytics or runtime dependencies.

## Play

Tap **How to play** for seating diagrams, or **Play** to start with the General deck.

1. Sit within reach and count off 1, 2, 1, 2 to make two teams. **Even group:** sit in a circle and pass clockwise. **Odd group:** form a U, leaving a gap between the two Team 1 players at the ends. Pass along the U and reverse at each end.
2. Give clues without saying the word or using “sounds like” clues. All your teammates can guess at once. Opponents stay quiet.
3. On the first correct guess, tap the card and pass to the next opponent, not the guesser. Stuck? Tap **Skip** and keep the phone. Both actions draw a new word without changing the score or restarting the timer.
4. The buzzer ends the round. Don’t finish the old word. Whoever holds the phone is caught. If both players are holding it, the passer is caught. If keeping score, give the other team one point.
5. **Same player, new word.** The caught player keeps the phone and taps **Start next round** to start a fresh timer and give the first clues for a new word. Pass only after a teammate gets one right. Continue in the same direction, reversing at the ends of the U as usual.

These are suggested rules. The game doesn’t track players or turns, and scoring is optional.

The home scoreboard has **−** and **+** controls and **Reset scores**. Confirm to clear both totals without losing names, settings or words. **Undo** reverses the last change until you start a round or reload. Turning off **Keep score** hides the scoreboard without clearing it.

Tap the sliders or the word mix to open **Settings**. The options scroll, but **Cancel** and **Save settings** stay in view. Save applies your changes. Cancel or Escape discards them. Tapping outside leaves your edits open.

The default timer is a hidden 45–90 seconds, sampled afresh every round. Quick is 30–60 seconds; Relaxed is 75–120. Ticking gets faster near the end. Optional settings include visible countdown, sound, supported-device vibration, supported-browser wake lock, categories, team names and scorekeeping.

The word bag shuffles without repeats until the selected deck is exhausted. Its remaining words, settings and scores are saved locally when the browser allows storage. A quick repeat tap at the same spot won’t activate a new screen’s controls. Pausing hides the word and freezes the timer; ending a paused round abandons it without scoring. Reloading abandons an active round but preserves the deck, settings and scores.

## Run locally

From this directory:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory site
```

Open `http://127.0.0.1:8765/`. Do not open `index.html` as a `file://` URL: the word bank is fetched locally over HTTP.

## Deploy

GitHub Actions runs `npm test` on pushes and pull requests to `main`. Only a passing run on `main` publishes `site/` to GitHub Pages. The workflow also redirects the original `/guessperation/site/` link to the game. To republish, run **Test and publish Guessperation** from the Actions tab on `main`.

Upload **the contents of `site/`** to any static HTTPS host, at the root or a subdirectory. All asset URLs, manifest paths, and service-worker scope are relative. The manifest intentionally omits `id`, allowing each installation’s `start_url` to identify it rather than colliding at the host root. Share the canonical directory URL **with its trailing slash**. Some mounted file servers redirect an explicit `index.html` request outside the app, so offline caching uses the directory URL instead. Only `site/` is needed in production. Source tests and evidence are not web assets.

The first successful online load pre-caches the full app and all words. Wait for **Ready for offline play** before going offline. The manifest supplies home-screen name/icons for browsers that support installation. The service worker keeps caches isolated to its path and does not force-reload an active game. **Bump the version in `site/sw.js` whenever deploying changed assets.** An update takes effect after all old app tabs are closed and reopened.

## Mobile behavior and limits

- Keep the page visible and media volume audible. Browsers/phones can suspend sound or execution when backgrounded or locked; a website cannot guarantee a background alarm.
- The timer uses an absolute deadline, not the number of callbacks. On return from a suspended tab, an expired round ends immediately rather than silently granting more time.
- Wake lock, vibration and audio enhancements fail gracefully if unavailable. Use the sound button to mute/unmute; starting/resuming is a user gesture that unlocks browser audio.
- Scores, settings and the remaining words stay in this browser. When upgrading from the original game on the same origin, Guessperation reads the old saves without deleting them. Installations on the same origin share saves, even at different paths; each path has its own offline cache.
- No exact-match word detection, speech recording, team-turn enforcement, automatic score assignment, or player-count setup.

## Extend the word bank

Edit `site/words.json`: each category has a stable `id`, display `name`, and an array of prompts. **General automatically includes all categories**. See `WORD_BANK.md` for editorial scope and verified inventory. Keep prompts familiar, short, distinct and easy to explain. The content tests enforce basic structure, count, duplicate and display-length constraints; familiarity still needs human judgment.

## Tests

Run the logic, content, branding and offline-cache tests with Node 20+ (no npm install needed):

```sh
npm test
```

The browser integration test uses Python Playwright and installed Chrome. Use a matched Python package/driver pair in an isolated environment (a mismatched system package can fail before a browser launches):

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements-test.txt
.venv/bin/python tests/browser_test.py --url http://127.0.0.1:8765/ --output evidence
```

Keep the local server running while you test. The test uses Chrome or Chromium on your PATH, or a Playwright-installed Chromium. Pass `--chrome /path/to/browser` to select an executable. It runs in a temporary profile. Keep test output outside `site/`.

Tests cover shuffled decks, storage normalization, deadline/pause behavior, card taps and skips, timer expiry, manual scoring/undo, settings persistence, category switching, mobile portrait/landscape layouts, error recovery, keyboard input and an offline reload. Browser tests use controlled time in an isolated browser profile, not production-only test hooks. Evidence screenshots and a JSON result are written to the chosen output directory.

## Files

- `site/index.html`, `styles.css`: mobile-first interface and accessible dialogs.
- `site/core.js`: pure shuffle, settings and timer logic.
- `site/app.js`: screen transitions, round controls and optional scoring.
- `site/storage.js`, `site/sound.js`: browser saves and synthesized sound effects.
- `site/words.json`: the complete curated bank, available offline.
- `site/sw.js`, `manifest.webmanifest`, icons: offline cache and home-screen metadata.
- `tests/`: repeatable logic, content and browser verification.

The word list is original curated content, not a copy of any commercial game’s deck.
