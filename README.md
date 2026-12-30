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

**4+ players, at least two per team.** Pick a starter. Only the clue giver looks at the screen. Tap **How to play** for seating diagrams, or **Play** to begin. General is the default.

1. Sit within reach and count off 1, 2, 1, 2 to make two teams. **Even group:** sit in a circle and pass clockwise. **Odd group:** form a U, leaving a gap between the two Team 1 players at the ends. Pass along the U and reverse at each end.
2. Give clues without saying the word or using “sounds like” clues. All your teammates can guess at once. Opponents stay quiet.
3. On the first correct guess, tap the card and pass to the next opponent, not the guesser. Stuck? Tap **Skip** and keep the phone. Both actions draw a new word without changing the score or restarting the timer.
4. The buzzer ends the round. Don’t finish the old word. Whoever holds the phone is caught. If both players are holding it, the passer is caught. If keeping score, give the other team one point.
5. **Same player, new word.** The caught player keeps the phone and taps **Start next round** to start a fresh timer and give the first clues for a new word. Pass only after a teammate gets one right. Continue in the same direction, reversing at the ends of the U as usual.

These are suggested rules. The game doesn’t track players or turns, and scoring is optional.

- **Scores:** Use **−** and **+** at home. **Reset scores** asks first and only clears totals. Undo the latest edit, reset or award (even after going home) until another score change, a new round or reload. Turning scoring off hides names and totals without clearing them.
- **Settings:** Tap the sliders or the word mix. **Save settings** applies edits. **Cancel** or Escape discards them. Tapping outside keeps the draft open. The speaker button changes sound immediately.
- **Timer:** Quick lasts 30–60 seconds, Classic 45–90 (default), Relaxed 75–120. Each round gets a fresh random duration. The clock speeds up its ticking near the end. Showing the countdown is optional.
- **Pause** hides the word and freezes the clock. **End without scoring** returns home. Reloading abandons the round. The round number counts starts in this tab since loading; it is not a match score.
- **Saves:** Each deck shuffles without replacement. Scores, settings and deck progress stay in this browser when storage works. A save warning means you may lose changes on reload. Use one tab to play: the game checks for newer saves but simultaneous play isn’t synchronized. The last settings save wins.

## Run locally

Run `npm run serve` (requires Python 3), then open `http://127.0.0.1:8765/`.
Or run `python3 -m http.server 8765 --bind 127.0.0.1 --directory site` directly.
Use HTTP rather than opening the HTML file: the browser fetches the word bank locally.

## Contribute

- Edit [the word bank](site/words.json) using the [editorial guide](WORD_BANK.md). General combines the ten original categories. Extra decks are opt-in: select a named deck in Settings and save.
- **CI:** `npm test` with Node 20+ (no npm install). Checks logic, content, storage, branding and service worker behavior. When cached files change, copy the suggested cache ID from the test failure into `site/sw.js` and rerun. Do not change it for documentation alone.
- **Before release:** run the browser checks below. Keep the local server running in another terminal. These checks are separate from CI.

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements-test.txt
.venv/bin/python tests/browser_test.py --url http://127.0.0.1:8765/ --output evidence
```

Use installed Chrome or Chromium, pass `--chrome /path/to/browser`, or install a local browser with `.venv/bin/playwright install chromium`. The suite uses an isolated profile and a controlled clock to test phone layouts, play, settings, score corrections, recovery and offline reload. Keep evidence outside `site/`.

<details>
<summary>Mobile and offline behavior</summary>

Keep the game visible and volume up. Sound, vibration and screen wake depend on device support. A hidden or locked phone may miss the buzzer. The absolute deadline still applies on return. Navigation away can lose a round.

Wait for **Ready for offline play** before disconnecting. The active worker checks its cached files. If the cache is incomplete, stay online. To pick up a release, reload online, close all game tabs and installed windows, then reopen. Updates never force-reload a live round.

Each installation path has a separate cache. Paths on the same origin share saves, including compatible saves from the original game. Older saves are read only when newer ones are absent.

</details>

<details>
<summary>Deploy</summary>

GitHub Actions tests pushes and pull requests to `main` with `npm test`. Only passing runs on `main` publish `site/` to Pages, with a redirect from the old `/site/` route. To republish, run **Test and publish Guessperation** on `main`.

On other static HTTPS hosts, upload only the contents of `site/` at the root or a subdirectory. Use the directory URL with its trailing slash. Relative assets, manifest start URL and scope keep subpaths portable. The manifest omits `id` so its start URL identifies the installation.

</details>

## License

[Apache License 2.0](LICENSE)
