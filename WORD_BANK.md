# Guessperation word bank

General contains **1,732 prompts** from the ten original categories. It is computed, not a second copy of the list. [The catalog](site/words.json) is shipped locally and works offline.

## Adding words

1. Pick the single best category for a familiar English target. Favor things a family can describe quickly. Skip trivia, specialist jargon, inappropriate material, invented variants and cut-off idioms.
2. Use Title Case (including small words and hyphenated parts), one to four words, single spaces and 2–32 characters. Keep conventional spelling. The current acronym exception is `USB Drive`.
3. Keep each list alphabetical. Check related words across the whole bank. Watch for plurals, spelling variants and synonyms that play the same way. Keep genuinely distinct concepts.
4. Run `npm test` from the project root. It checks schema, names, normalized duplicates, formatting, order, deck membership, full cycles and cache freshness. Update the counts below and the worker ID as directed. Automation cannot judge familiarity or meaning.

## Adding a deck

Keep version 1: `categories` is an array of objects with exactly `id`, `name` and `words`. Use unique stable IDs (lowercase letters and hyphens, starting with a letter, at most 39 characters). Reserve `general` and the name General. Give each deck a unique label and at least 30 prompts.

New categories are **opt-in**. Add a category to the catalog without changing the approved IDs in [core.js](site/core.js). Select it by name in Settings. Verify that Cancel keeps the old choice, Save selects only the new words, and General still has the same ordered source after a reload.

Changing a deck’s words or order starts a new shuffle for that deck. Editing an original category also changes General. An extra category must not reset General or appear through a missing or unknown selection. Keep at least 1,200 prompts in General; aim for 1,500 or more.

## Current inventory

| ID | Category | Prompts |
| --- | --- | ---: |
| `everyday` | Everyday Objects | 228 |
| `food` | Food & Drink | 242 |
| `nature` | Animals & Nature | 263 |
| `places` | Places & Travel | 195 |
| `people` | Jobs & People | 135 |
| `sports` | Sports & Play | 151 |
| `actions` | Things You Do | 141 |
| `entertainment` | Arts & Entertainment | 153 |
| `expressions` | Everyday Expressions | 117 |
| `personal` | Clothing & Personal Care | 107 |
| **Total / General** | **Original categories** | **1,732** |

## Where the words came from

The selection was AI-assisted and edited for this game using familiar English words and expressions, not copied from another game’s deck. The vocabulary leans toward US English. The words have not been formally playtested or age-rated. Try borderline cards aloud with real players before keeping them.
