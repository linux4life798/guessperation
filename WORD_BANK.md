# Guessperation Word Bank

`site/words.json` contains **1,732 distinct display prompts across 10 optional categories**. It is a static, UTF-8 JSON asset with no runtime dependency, API key, tracking, or network-sourced content.

## Integration contract

```json
{"version":1,"categories":[{"id":"everyday","name":"Everyday Objects","words":["Alarm Clock"]}]}
```

The example above illustrates the shape, not the complete bank. The actual file uses exactly these keys. Category IDs are stable lowercase identifiers; category names are presentation labels. Words are alphabetized within each category for maintainability; that order is not a prescribed play order.

**General means the union of every category and is the intended UI default.** There is deliberately no separate `general` category or duplicated General list. New categories must automatically be included when the UI builds its General pool. Optional category choices can narrow the pool. This content file does not implement or enforce gameplay rules, scoring, timers, or skip limits; UI integration remains the application's responsibility.

## Exact counts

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
| **Total / General** | **All categories** | **1,732** |

## Curation

- **Authored for this project:** The selection was composed directly from general English vocabulary and familiar phrases. No commercial game's word list, external corpus, or web source was copied or imported. Ordinary words and existing idioms are not claimed to be newly coined expressions.
- **Method:** Category-constrained volume generation followed by editorial subtraction, drawing on the shape-and-develop stage described by James Webb Young. The method supplied organization, not source prompts.
- **Explainable targets:** Everyday objects, familiar foods and animals, common places and roles, activities, play, entertainment, clothing, and established expressions are favored over specialist jargon or dictionary filler.
- **Family-friendly editorial scope:** Profanity, slurs, sexual or graphic content, and proper-name trivia were excluded. The bank does not require knowing a celebrity, named fictional character, sports roster, or current event. Conventional food or instrument names such as `French Toast` are ordinary vocabulary, not place-name trivia.
- **No mechanical padding:** Prompts were not expanded through arbitrary adjective/noun combinations. Established compounds with distinct everyday meanings remain; the bank is not limited to one member of a broad subject family.
- **Duplicate review:** All categories were checked together after Unicode normalization, case folding, and removal of whitespace and punctuation. Straightforward singular/plural and spelling variants were avoided. A separate editorial pass removed redundant synonyms, weak variants, obscure targets, and artificially shortened expressions. Related but distinct objects, roles, and actions can still appear.
- **Display constraints:** Every prompt has one to four whitespace-separated words and at most 32 characters. Each word starts with a capital, including short function words. Hyphenated parts are capitalized; the conventional `USB` acronym is preserved. The longest current prompt is 27 characters.

## Extending the bank

1. Add a prompt to the single category that best fits it. Keep category IDs stable. A new category, if genuinely useful, needs `id`, `name`, and a nonempty `words` list; retain eight to twelve categories overall.
2. Write a familiar, self-contained target in Title Case. Do not truncate a longer idiom merely to fit the four-word limit. Preserve conventional spelling; use natural plurals only when that is how the object or expression is usually named.
3. Check the candidate against **every** category, not only its destination. Treat punctuation, spacing, and case changes as the same prompt. Also review synonyms, simple plurals, alternate spellings, and near-identical variants that a string comparison cannot reliably identify.
4. Keep the prompt between one and four whitespace-separated words and at most 32 Unicode characters. Avoid obscure names, trivia, inappropriate material, and adjective-based padding. New acronyms require an explicit, justified update to the Title Case validation exception rather than weakening the check globally.
5. Alphabetize the edited category with the case-folded Unicode key used below. Keep the JSON version at `1` for compatible content additions; a structural schema change requires application coordination.
6. Run the validator from the project root, then update this count table and recorded output. It checks both the required 1,200-prompt floor and the preferred 1,500-prompt floor. Review any plural-collision candidate rather than bypassing the assertion automatically.
7. Confirm in the app that the default General selection still combines all categories. This document and content-only validation do not assert that UI behavior has been tested.

## Reproducible validation

Requires Python 3 and only its standard library. Run from the repository root:

```bash
python3 - <<'PY'
from pathlib import Path
from collections import Counter
import json, re, unicodedata

path = Path("site/words.json")
bank = json.loads(path.read_text(encoding="utf-8"))
assert set(bank) == {"version", "categories"}
assert type(bank["version"]) is int and bank["version"] == 1
categories = bank["categories"]
assert isinstance(categories, list) and 8 <= len(categories) <= 12
assert len({c["id"] for c in categories}) == len(categories)
assert len({c["name"] for c in categories}) == len(categories)

def normalize(text):
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold()
                   if c.isalnum())

seen, prompts = {}, []
for category in categories:
    assert set(category) == {"id", "name", "words"}
    assert re.fullmatch(r"[a-z][a-z0-9-]*", category["id"])
    assert isinstance(category["name"], str) and category["name"].strip() == category["name"] and category["name"]
    words = category["words"]
    assert isinstance(words, list) and words
    assert words == sorted(words, key=lambda w: unicodedata.normalize("NFKC", w).casefold())
    for word in words:
        assert isinstance(word, str) and word and word == " ".join(word.split()), repr(word)
        assert 1 <= len(word.split()) <= 4, word
        assert len(word) <= 32, word
        assert word == word.title() or word == "USB Drive", ("Title Case", word)
        assert all(unicodedata.category(ch)[0] != "C" for ch in word), repr(word)
        key = normalize(word)
        assert key and key not in seen, ("Duplicate", word, seen.get(key))
        seen[key] = word
        prompts.append(word)

assert len(prompts) >= 1200, len(prompts)
assert len(prompts) >= 1500, "Preferred minimum would no longer be met"
plural_candidates = set()
for key, word in seen.items():
    variants = {key + "s", key + "es"}
    if key.endswith("y") and len(key) > 1 and key[-2] not in "aeiou":
        variants.add(key[:-1] + "ies")
    if key.endswith("f"):
        variants.add(key[:-1] + "ves")
    if key.endswith("fe"):
        variants.add(key[:-2] + "ves")
    for variant in variants:
        if variant in seen:
            plural_candidates.add((word, seen[variant]))
assert not plural_candidates, sorted(plural_candidates)

print(f"PASS: {len(prompts):,} prompts in {len(categories)} categories")
print("PASS: exact version-1 schema; unique category IDs and names")
print("PASS: 1-4 words, <=32 characters, Title Case, clean spacing")
print("PASS: 0 global case/spacing/punctuation-normalized duplicates")
print("PASS: 0 simple singular/plural collision candidates")
print("PASS: alphabetized category contents; both minimums met")
for category in categories:
    print(f"{category['id']}: {len(category['words'])}")
print("Word-count distribution:", dict(sorted(Counter(len(w.split()) for w in prompts).items())))
print("Maximum prompt length:", max(map(len, prompts)))
PY
```

### Recorded output

The embedded command was executed successfully against the delivered JSON:

```text
PASS: 1,732 prompts in 10 categories
PASS: exact version-1 schema; unique category IDs and names
PASS: 1-4 words, <=32 characters, Title Case, clean spacing
PASS: 0 global case/spacing/punctuation-normalized duplicates
PASS: 0 simple singular/plural collision candidates
PASS: alphabetized category contents; both minimums met
everyday: 228
food: 242
nature: 263
places: 195
people: 135
sports: 151
actions: 141
entertainment: 153
expressions: 117
personal: 107
Word-count distribution: {1: 1095, 2: 479, 3: 110, 4: 48}
Maximum prompt length: 27
```

## Caveats

- **Familiarity is a subjective editorial judgment.** Vocabulary is broadly family-oriented and leans toward US English; regional and generational familiarity will differ, especially for idioms, occupations, instruments, and some foods or animals.
- These prompts have not undergone human playtesting, reading-level certification, or an age-rating review. Some entries will be easier than others; the file makes no difficulty or universal-familiarity guarantee.
- Automated checks verify structure, formatting, counts, normalized uniqueness, and a limited plural heuristic. They cannot prove semantic distinctness, familiarity, or appropriateness. Those qualities require editorial review and, ideally, feedback from actual players. The plural check is not a full English morphological analyzer.
- Category boundaries are organizational, not rigid classifications. Category sizes differ. This file does not impose a sampling strategy or gameplay rules.
