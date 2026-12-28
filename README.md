# Pass It

A word-first, pass-the-phone party game. Static HTML, CSS and JavaScript, with no build step, backend, accounts, external fonts, analytics or runtime dependencies.

## Play

1. Open the site and tap **Let’s play**. General is selected by default.
2. Explain the big word. Tap anywhere on the card for another word—whether it was guessed or you simply want to skip. Pass the phone however your group likes.
3. A random timer ends the round. Award a point to either team or just start the next round. The game does not assign sides, enforce clue rules, or impose player counts.

The default timer is a hidden 45–90 seconds, sampled afresh every round. Quick is 30–60 seconds; Relaxed is 75–120. Ticking gets faster near the end. Optional settings include visible countdown, sound, supported-device vibration, supported-browser wake lock, categories, team names and scorekeeping.

The word bag shuffles without repeats until the selected deck is exhausted. Its remaining words, settings and scores are saved locally when the browser allows storage. There is a small accidental-double-tap guard. Pausing hides the word and freezes the timer; ending a paused round abandons it without scoring. Reloading abandons an active round but preserves the deck, settings and scores.

## Run locally

From this directory:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory site
```

Open `http://127.0.0.1:8765/`. Do not open `index.html` as a `file://` URL: the word bank is fetched locally over HTTP.

## Deploy

Upload **the contents of `site/`** to any static HTTPS host, at the root or a subdirectory. All asset URLs, manifest paths, and service-worker scope are relative. The manifest intentionally omits `id`, allowing each installation’s `start_url` to identify it rather than colliding at the host root. Share the canonical directory URL **with its trailing slash**. Some mounted file servers redirect an explicit `index.html` request outside the app, so offline caching uses the directory URL instead. Only `site/` is needed in production. Source tests and evidence are not web assets.

The first successful online load pre-caches the full app and all words. Wait for **Ready for offline play** before going offline. The manifest supplies home-screen name/icons for browsers that support installation. The service worker keeps caches isolated to its path and does not force-reload an active game. **Bump the version in `site/sw.js` whenever deploying changed assets.** An update takes effect after all old app tabs are closed and reopened.

## Mobile behavior and limits

- Keep the page visible and media volume audible. Browsers/phones can suspend sound or execution when backgrounded or locked; a website cannot guarantee a background alarm.
- The timer uses an absolute deadline, not the number of callbacks. On return from a suspended tab, an expired round ends immediately rather than silently granting more time.
- Wake lock, vibration and audio enhancements fail gracefully if unavailable. Use the sound button to mute/unmute; starting/resuming is a user gesture that unlocks browser audio.
- No network requests are needed during play. Scores and deck progress never leave the browser; they are not shared across devices.
- No exact-match word detection, speech recording, team-turn enforcement, automatic score assignment, or player-count setup.

## Extend the word bank

Edit `site/words.json`: each category has a stable `id`, display `name`, and an array of prompts. **General automatically includes all categories**. See `WORD_BANK.md` for editorial scope and verified inventory. Keep prompts familiar, short, distinct and easy to explain. The content tests enforce basic structure, count, duplicate and display-length constraints; familiarity still needs human judgment.

## Tests

Node 20+ is only needed to run the dependency-free logic/content tests:

```sh
npm test
```

The browser integration test uses Python Playwright and installed Chrome. Use a matched Python package/driver pair in an isolated environment (a mismatched system package can fail before a browser launches):

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements-test.txt
.venv/bin/python tests/browser_test.py --url http://127.0.0.1:8765/ --output evidence
```

The test uses Chrome or Chromium on your PATH, or a Playwright-installed Chromium. Pass `--chrome /path/to/browser` to select an executable. It runs in a temporary profile. Keep test output outside `site/`.

Tests cover shuffled decks, storage normalization, deadline/pause behavior, tap-to-skip, timer expiry, manual scoring/undo, settings persistence, category switching, mobile portrait/landscape layouts, error recovery, keyboard input and an offline reload. Browser tests use controlled time in an isolated browser profile, not production-only test hooks. Evidence screenshots and a JSON result are written to the chosen output directory.

## Files

- `site/index.html`, `styles.css`: mobile-first interface and accessible dialogs.
- `site/core.js`: pure shuffle, settings and timer logic.
- `site/app.js`: screen transitions, round controls and optional scoring.
- `site/storage.js`, `site/sound.js`: browser saves and synthesized sound effects.
- `site/words.json`: the complete curated bank, available offline.
- `site/sw.js`, `manifest.webmanifest`, icons: offline cache and home-screen metadata.
- `tests/`: repeatable logic, content and browser verification.

The word list is original curated content, not a copy of any commercial game’s deck. “Pass It” is a working project name; no brand/trademark clearance is claimed.
