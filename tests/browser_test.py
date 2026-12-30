"""Real-browser verification; isolated profile, no production test hooks."""
import argparse
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://127.0.0.1:8765/')
parser.add_argument('--output', default='evidence')
browsers = ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser')
parser.add_argument('--chrome', default=next(filter(None, map(shutil.which, browsers)), None),
                    help='Browser executable (default: Chrome, Chromium, or Playwright’s browser)')
args = parser.parse_args()
if not args.url.endswith('/') or urlparse(args.url).scheme not in ('http', 'https'):
    parser.error('Use the game directory URL, including the trailing slash')
out = Path(args.output).resolve()
if out.is_relative_to(Path(__file__).resolve().parents[1] / 'site'):
    parser.error('Keep test output outside the deployable site directory')
out.mkdir(parents=True, exist_ok=True)
checks = []
errors = []
requests = []

def passed(name, **details):
    checks.append({'check': name, 'passed': True, **details})
    print(f'PASS {name}', flush=True)

def fits(page, name):
    result = page.evaluate('''() => ({ width: innerWidth, height: innerHeight,
      pageWidth: document.documentElement.scrollWidth,
      card: (() => { const e = document.getElementById('word-card'); const r = e.getBoundingClientRect();
        return {visible: !e.closest('[hidden]'), x:r.x, y:r.y, right:r.right, bottom:r.bottom}; })() })''')
    assert result['pageWidth'] <= result['width'], (name, result)
    if result['card']['visible']:
        card = result['card']
        assert card['x'] >= 0 and card['right'] <= result['width'] + 1, (name, result)
        assert card['y'] >= 0 and card['bottom'] <= result['height'] + 1, (name, result)
    return result

# Measure before any tap can auto-scroll a missing action into view.
phone_sizes = [(320, 568), (360, 640), (375, 548), (390, 664), (393, 851),
               (568, 320), (667, 375), (844, 390)]

def check_actions(page, state, *ids):
    failures = []
    for width, height in phone_sizes:
        page.set_viewport_size({'width': width, 'height': height})
        page.evaluate('window.scrollTo(0, 0)')
        fits(page, state)
        if state in ('buzzer', 'awarded', 'no-score'):
            expect(page.locator('#restart-hint')).to_be_in_viewport(ratio=1)
            expect(page.locator('#last-word-text')).to_be_in_viewport(ratio=1)
            expect(page.get_by_text('Same player. New word.', exact=True)).to_be_in_viewport(ratio=1)
        assert page.evaluate('scrollY') == 0
        for name in ids:
            box = page.locator('#' + name).bounding_box()
            if not box or box['height'] < 44 or box['y'] < 0 or box['y'] + box['height'] > height + 1:
                failures.append((width, height, name, box))
        if width in (320, 568):
            page.screenshot(path=str(out / f'{state}-{width}.png'))
    page.set_viewport_size({'width': 393, 'height': 851})
    assert not failures, (state, len(failures), failures[:3])
    passed(f'{state} actions fit eight phone viewports without scrolling')

def check_migration(browser):
    # Start with a same-origin installation of the old game. Reuse an actual deck snapshot.
    legacy = browser.new_context(service_workers='block')
    old_page = legacy.new_page()
    old_page.clock.install()
    old_page.goto(args.url)
    old_page.evaluate("""async () => {
      const bank = await (await fetch('./words.json')).json();
      const words = bank.categories.find(c => c.id === 'food').words;
      const deck = {source: words, remaining: ['Waffle', 'Almond'], last: null};
      localStorage.setItem('pass-it.v1.settings', JSON.stringify({category:'food',sound:false}));
      localStorage.setItem('pass-it.v1.scores', '[2,3]');
      localStorage.setItem('pass-it.v1.deck.food', JSON.stringify(deck));
    }""")
    old_page.reload()
    expect(old_page.locator('#deck-name')).to_have_text('Food & Drink')
    expect(old_page.locator('[data-score="0"]')).to_have_text('2')
    old_page.once('dialog', lambda dialog: dialog.accept())
    old_page.locator('#reset-scores').click()
    assert old_page.evaluate("localStorage.getItem('guessperation.v1.scores')") == '[0,0]'
    old_page.locator('#undo-home').click()
    old_page.get_by_role('button', name=re.compile('Team 1.*Add one')).click()
    old_page.reload()
    expect(old_page.locator('[data-score="0"]')).to_have_text('3')
    old_page.locator('#start-round').click()
    expect(old_page.locator('#word-text')).to_have_text('Almond')
    assert old_page.evaluate("localStorage.getItem('pass-it.v1.scores')") == '[2,3]'
    assert old_page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.scores'))") == [3,3]
    assert old_page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.deck.food')).remaining") == ['Waffle']
    old_page.keyboard.press('Escape')
    old_page.locator('#end-round').click()
    old_page.once('dialog', lambda dialog: dialog.accept())
    old_page.locator('#reset-scores').click()
    old_page.reload()
    expect(old_page.locator('#home-scores [data-score]')).to_have_text(['0', '0'])
    assert old_page.evaluate("localStorage.getItem('pass-it.v1.scores')") == '[2,3]'
    assert old_page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.deck.food')).remaining") == ['Waffle']
    old_page.evaluate("localStorage.setItem('guessperation.v1.scores', '[999,0]')")
    old_page.reload()
    expect(old_page.get_by_role('button', name=re.compile('Team 1.*Add one'))).to_be_disabled()
    old_page.locator('#start-round').click()
    old_page.clock.fast_forward(125000)
    expect(old_page.locator('#end-screen')).to_be_visible()
    expect(old_page.locator('#award-one')).to_be_disabled()
    expect(old_page.locator('#award-two')).to_be_enabled()
    passed('A full score cannot consume a point or show a false award')
    legacy.close()
    passed('Settings, scores and remaining words carry forward without mutating old data')


def check_retry(browser):
    # A clean context isolates failure tests from the successful offline cache.
    recovery = browser.new_context(service_workers='block')
    rpage = recovery.new_page()
    rpage.add_init_script("localStorage.setItem('guessperation.v1.settings', JSON.stringify({category:'food'}))")
    rpage.route('**/words.json', lambda route: route.abort())
    rpage.goto(args.url)
    expect(rpage.locator('#load-error')).to_be_visible()
    expect(rpage.locator('#start-round')).to_be_disabled()
    expect(rpage.locator('#retry-load')).to_have_text('Try again')
    passed('A failed word request offers a clear retry')
    assert rpage.locator('#open-settings').is_disabled()
    assert rpage.locator('#deck-button').is_disabled()
    rpage.unroute('**/words.json')
    rpage.locator('#retry-load').click()
    expect(rpage.locator('#start-round')).to_be_enabled()
    rpage.locator('#open-settings').click()
    expect(rpage.locator('#category-select')).to_have_value('food')
    rpage.locator('#setting-countdown').check()
    rpage.get_by_role('button', name='Save settings').click()
    expect(rpage.locator('#deck-name')).to_have_text('Food & Drink')
    passed('Retry after a failed load preserves the saved category')
    recovery.close()


def check_blocked_storage(browser):
    no_storage = browser.new_context(service_workers='block')
    no_storage.add_init_script('''Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError')}});''')
    npage = no_storage.new_page()
    npage.clock.install()
    npage.goto(args.url)
    expect(npage.locator('#start-round')).to_be_enabled()
    npage.locator('#start-round').click()
    expect(npage.locator('#play-screen')).to_be_visible()
    expect(npage.locator('#save-status')).to_be_visible()
    npage.clock.fast_forward(450)
    word = npage.locator('#word-text').inner_text()
    npage.locator('#skip-word').click(timeout=1000)
    assert npage.locator('#word-text').inner_text() != word
    npage.locator('#sound-toggle').press('Enter')
    npage.clock.fast_forward(1000)
    for _ in range(19):
        if npage.locator('#timer-text').inner_text() == 'Hurry!':
            break
        npage.clock.fast_forward(5000)
    expect(npage.locator('#timer-text')).to_have_text('Hurry!')
    passed('Muted play signals urgency without revealing the countdown')
    passed('Blocked storage does not hide or block Skip')
    no_storage.close()


def check_invalid_settings(browser):
    corrupted = browser.new_context(service_workers='block')
    corrupted.add_init_script('''localStorage.setItem('guessperation.v1.settings', JSON.stringify({pace:{toString:null},category:'missing',teamNames:[{},false]}));''')
    cpage = corrupted.new_page()
    cerrors = []
    cpage.on('pageerror', lambda error: cerrors.append(str(error)))
    cpage.goto(args.url)
    expect(cpage.locator('#start-round')).to_be_enabled()
    expect(cpage.locator('#deck-name')).to_have_text('General')
    expect(cpage.locator('#pace-summary')).to_have_text('Surprise timer · 45–90 seconds')
    cpage.locator('#start-round').click()
    expect(cpage.locator('#play-screen')).to_be_visible()
    assert not cerrors, cerrors
    passed('Malformed saved setting objects recover safely to playable defaults')
    corrupted.close()


def check_shared_browser(browser):
    context = browser.new_context(service_workers='block')
    a, b = context.new_page(), context.new_page()
    for tab in (a, b):
        tab.clock.install()
        tab.goto(args.url)
        expect(tab.locator('#start-round')).to_be_enabled()
    a.locator('.team-one [data-step="1"]').click()
    b.locator('.team-two [data-step="1"]').click()
    expect(a.locator('[data-score]')).to_have_text(['1', '1'])
    expect(a.locator('#undo-home')).to_be_hidden()
    a.locator('#start-round').press('Enter')
    b.locator('#start-round').press('Enter')
    assert a.locator('#word-text').inner_text() != b.locator('#word-text').inner_text()
    before = a.locator('#word-text').inner_text()
    b.clock.fast_forward(500)
    b.locator('#skip-word').press('Enter')
    expect(a.locator('#word-text')).to_have_text(before)
    context.close()
    passed('Sequential tabs keep both points, invalidate stale Undo and leave live cards alone')


def check_optional_deck(browser):
    context = browser.new_context(service_workers='block')
    page = context.new_page()
    page.clock.install()
    catalog = {'version': 1, 'categories': [
        {'id': 'extra', 'name': 'Extra', 'words': ['Special']},
        {'id': 'empty', 'name': 'Empty', 'words': []},
        {'id': 'food', 'name': 'Food', 'words': ['Apple', 'Waffle']},
    ]}
    page.route('**/words.json', lambda route: route.fulfill(json=catalog))
    page.goto(args.url)
    expect(page.locator('#deck-count')).to_have_text('2 words & phrases')
    page.locator('#deck-button').press('Enter')
    expect(page.locator('#category-select option[value=empty]')).to_have_count(0)
    page.locator('#category-select').select_option('extra')
    page.keyboard.press('Escape')
    expect(page.locator('#deck-name')).to_have_text('General')
    page.locator('#open-settings').press('Enter')
    page.locator('#category-select').select_option('extra')
    for field in ('#team-one-name', '#team-two-name'):
        page.locator(field).fill('Otters')
    page.get_by_role('button', name='Save settings').press('Enter')
    page.reload()
    expect(page.locator('#deck-name')).to_have_text('Extra')
    page.locator('#start-round').press('Enter')
    expect(page.locator('#word-text')).to_have_text('Special')
    page.clock.fast_forward(125000)
    expect(page.locator('#award-one')).to_contain_text('Team 1: Otters')
    expect(page.locator('#award-two')).to_contain_text('Team 2: Otters')
    page.locator('#back-home').press('Enter')
    page.locator('#open-settings').press('Enter')
    page.locator('#category-select').select_option('general')
    page.get_by_role('button', name='Save settings').press('Enter')
    page.reload()
    expect(page.locator('#deck-count')).to_have_text('2 words & phrases')
    page.locator('#start-round').press('Enter')
    assert page.locator('#word-text').inner_text() in ('Apple', 'Waffle')
    context.close()
    passed('Extra decks require Save, empty decks stay hidden and equal names remain distinct')


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=args.chrome, headless=True)
    context = browser.new_context(viewport={'width': 393, 'height': 851}, device_scale_factor=1, is_mobile=True, has_touch=True, reduced_motion='reduce')
    context.add_init_script('''(() => {
      window.__audioEvents = [];
      const original = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function(...args) {
        window.__audioEvents.push({type:this.type, frequency:this.frequency.value});
        return original.apply(this,args);
      };
    })()''')
    page = context.new_page()
    page.clock.install()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda request: requests.append(request.url))
    page.set_default_timeout(12000)
    try:
        response = page.goto(args.url)
        assert response.status == 200
        expect(page.locator('#start-round')).to_be_enabled()
        expect(page.locator('#deck-name')).to_have_text('General')
        count = int(re.sub(r'[^0-9]', '', page.locator('#deck-count').inner_text()))
        assert count >= 1200, count
        expect(page.locator('#offline-status')).to_have_text('Ready for offline play')
        page.wait_for_function('navigator.serviceWorker.controller !== null')
        passed('Default General deck and offline precache', words=count)
        manifest = context.new_cdp_session(page).send('Page.getAppManifest')
        assert not manifest['errors'], manifest['errors']
        assert manifest['manifest']['id'] == args.url, manifest['manifest']
        assert manifest['manifest']['scope'] == args.url
        assert manifest['manifest']['startUrl'] == args.url
        passed('Home-screen manifest identity, start URL and scope match this installation')
        expect(page).to_have_title(re.compile(r'^Guessperation\b'))
        assert page.locator('.brand').get_attribute('href') is None, 'Logo must not navigate'
        expect(page.locator('#deck-button')).to_have_accessible_name('Word mix: General. Open settings')
        sound = page.locator('#sound-toggle')
        assert sound.get_attribute('aria-label') == 'Sound', 'Sound control should describe its state'
        expect(sound).to_have_attribute('aria-pressed', 'true')
        expect(page.locator('#home-heading')).to_have_text('The faster it ticks, the worse the clues get.')
        assert manifest['manifest']['name'] == 'Guessperation'
        expect(page.locator('.sample-stage')).to_contain_text('Waffle')
        expect(page.locator('.intro p')).to_contain_text(re.compile(r'guess', re.I))
        passed('Title, wordmark, tagline and install name agree')

        help_button = page.get_by_role('button', name='How to play', exact=True)
        help_dialog = page.get_by_role('dialog', name='How to play')
        circle = help_dialog.get_by_role('img', name=re.compile('clockwise', re.I))
        horseshoe = help_dialog.get_by_role('img', name=re.compile('reverse', re.I))

        # Measure the actual name and CTA, not just a min-width or viewport tag.
        for width, height in [(320,568), (360,640), (393,851), (568,320), (844,390), (1280,800)]:
            page.set_viewport_size({'width':width,'height':height})
            fits(page, f'home {width}x{height}')
            layout = page.evaluate('''() => {
              const box = selector => document.querySelector(selector).getBoundingClientRect();
              const heading = document.querySelector('#home-heading');
              const lh = parseFloat(getComputedStyle(heading).lineHeight);
              return {gap:box('.header-actions').left - box('.brand').right,
                lines:Math.round(heading.offsetHeight / lh), bottom:box('#start-round').bottom};
            }''')
            assert layout['gap'] >= 4, (width,layout)
            assert page.locator('.sample-clue').is_visible(), f'Missing example at {width}×{height}'
            assert layout['lines'] == 2 and layout['bottom'] <= height, (width,layout)
            expect(help_button).to_be_in_viewport(ratio=1, timeout=500)
            if width <= 393:
                expect(page.locator('#reset-scores')).to_be_in_viewport(ratio=1, timeout=500)
            page.screenshot(path=str(out / f'home-{width}x{height}.png'))
        page.set_viewport_size({'width':393,'height':851})
        passed('Headline, controls and Play fit across six home layouts')
        fits(page, 'mobile home')
        page.screenshot(path=str(out / 'mobile-home.png'), full_page=True)

        # The host should be able to show the seating diagrams without scrolling.
        for width, height in [(320, 568), (393, 851), (568, 320)]:
            page.set_viewport_size({'width': width, 'height': height})
            help_button.tap()
            expect(help_dialog).to_be_visible()
            expect(circle).to_be_in_viewport(ratio=1)
            expect(horseshoe).to_be_in_viewport(ratio=1)
            expect(help_dialog.get_by_text('Give clues to your team.', exact=True)).to_be_in_viewport(ratio=1)
            expect(help_dialog.locator('figcaption').last).to_contain_text('gap')
            assert help_dialog.evaluate('e => e.scrollWidth <= e.clientWidth')
            page.screenshot(path=str(out / f'help-{width}.png'))
            help_dialog.get_by_role('button', name='Got it').tap()
            expect(help_dialog).to_be_hidden()
            page.clock.fast_forward(450)
        help_button.press('Enter')
        expect(help_dialog).to_contain_text('Pick a starter.')
        expect(help_dialog).to_contain_text('All your teammates can guess at once.')
        expect(help_dialog).to_contain_text('Opponents stay quiet.')
        expect(help_dialog).to_contain_text('First correct guess?')
        expect(help_dialog).to_contain_text('next opponent, not the guesser')
        passed('Any teammate can solve the word; the next opponent gets the phone')
        # Reopening after a partial scroll can leave the top of the guide cut off.
        help_dialog.evaluate('e => e.scrollTop = 20')
        assert help_dialog.evaluate('e => e.scrollTop') > 0
        page.keyboard.press('Escape')
        help_button.press('Enter')
        expect(help_dialog).to_have_js_property('scrollTop', 0, timeout=500)
        page.keyboard.press('Escape')
        page.set_viewport_size({'width': 393, 'height': 851})
        passed('How to play opens directly to both seating diagrams, even on short screens')

        page.locator('#start-round').tap()
        expect(page.locator('#play-screen')).to_be_visible()
        expect(page.locator('#timer-text')).to_have_text('Clock’s ticking')
        skip = page.get_by_role('button', name='Skip', exact=True)
        expect(skip).to_be_visible()
        expect(page.locator('#word-card')).to_contain_text('Tap, then pass')
        expect(page.locator('#open-settings')).to_be_hidden()
        first = page.locator('#word-text').inner_text()
        seen = {first}
        for action in (skip.tap, lambda: skip.press('Enter')):
            page.clock.fast_forward(250)
            action()
            word = page.locator('#word-text').inner_text()
            assert word not in seen, word
            seen.add(word)
        expect(page.locator('#round-label')).to_have_text('ROUND 1')
        assert page.evaluate("localStorage.getItem('guessperation.v1.scores')") is None
        passed('Visible Skip works by touch and keyboard without awarding points')
        for _ in range(20):
            page.clock.fast_forward(250)
            page.locator('#word-card').tap()
            word = page.locator('#word-text').inner_text()
            assert word not in seen, word
            seen.add(word)
        fits(page, 'mobile gameplay')
        page.screenshot(path=str(out / 'mobile-playing.png'))
        passed('Large touch card skips freely without repeating', unique_words=len(seen))
        assert page.evaluate('window.__audioEvents.length') > 0
        passed('Real Web Audio oscillators start after user interaction')

        # Debounce the card itself and a quick switch from Skip to the card.
        for target in (page.locator('#word-card'), skip):
            page.clock.fast_forward(250)
            before = page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.deck.general')).remaining.length")
            target.evaluate('e => { e.click(); document.getElementById("word-card").click(); }')
            after = page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.deck.general')).remaining.length")
            assert before - after == 1
        passed('Accidental double-tap advances only once')

        paused_word = page.locator('#word-text').inner_text()
        page.set_viewport_size({'width': 568, 'height': 320})
        pause = page.locator('#pause-round').bounding_box()
        x, y = pause['x'] + pause['width'] / 2, pause['y'] + pause['height'] / 2
        page.touchscreen.tap(x, y)
        page.clock.fast_forward(200)
        page.touchscreen.tap(x - 30, y)  # Allow some thumb drift.
        assert page.locator('#pause-screen').is_visible(), 'Second tap ended the paused round'
        passed('A repeat tap on Pause cannot abandon the round')
        expect(page.locator('#pause-screen')).to_be_visible()
        expect(page.locator('#word-card')).to_be_hidden()
        check_actions(page, 'paused', 'resume-round', 'end-round')
        page.clock.fast_forward(180000)
        expect(page.locator('#pause-screen')).to_be_visible()
        # The second tap on Keep going lands on the newly visible word card.
        resume = page.locator('#resume-round').bounding_box()
        x = resume['x'] + resume['width'] / 2
        y = resume['y'] + resume['height'] / 2
        page.touchscreen.tap(x, y)
        assert page.evaluate('([x,y]) => !!document.elementFromPoint(x,y).closest("#word-card")', [x,y])
        page.touchscreen.tap(x, y)
        assert page.locator('#word-text').inner_text() == paused_word, 'Resume skipped a word'
        passed('A second tap at the resume button location does not skip a word')
        page.clock.fast_forward(500)
        expect(page.locator('#play-screen')).to_be_visible()
        passed('Pause freezes deadline and hides but preserves prompt')

        check_actions(page, 'playing', 'skip-word', 'pause-round')
        viewport_results = []
        for width, height in [(320,568),(360,640),(393,851),(844,390),(1280,800)]:
            page.set_viewport_size({'width':width,'height':height})
            viewport_results.append(fits(page, f'{width}x{height}'))
            if width in [320,844]:
                page.screenshot(path=str(out / f'playing-{width}x{height}.png'))
        passed('Gameplay fits five portrait/landscape/desktop viewports', layouts=viewport_results)
        # Exercise a short landscape layout before returning to narrow portrait.
        page.set_viewport_size({'width': 512, 'height': 300})
        assert page.evaluate('''() => {
          const t = document.getElementById('word-text');
          const old = t.textContent;
          const long = t.classList.contains('long');
          t.textContent = 'Ice Cream Sandwich';
          t.classList.remove('long');
          const inside = document.querySelector('.word-tap-hint').getBoundingClientRect().bottom
            <= document.getElementById('word-card').getBoundingClientRect().bottom;
          t.textContent = old;
          t.classList.toggle('long', long);
          return inside;
        }''')
        passed('The handoff hint fits a short landscape card')
        # Exercise the longest *real* bank prompts at the narrowest viewport.
        page.set_viewport_size({'width':320,'height':568})
        overflow = page.evaluate('''async () => {
          const bank = await (await fetch('./words.json')).json();
          const words = bank.categories.flatMap(c=>c.words).sort((a,b)=>b.length-a.length).slice(0,100);
          const text = document.getElementById('word-text'); const original = text.textContent;
          const originalLong = text.classList.contains('long'); const card = document.getElementById('word-card');
          const issues=[];
          for(const word of words){text.textContent=word;text.classList.toggle('long',word.length>18);
            const r=text.getBoundingClientRect(), c=card.getBoundingClientRect();
            const hint=card.querySelector('.word-tap-hint').getBoundingClientRect();
            const label=card.querySelector('.tiny-label').getBoundingClientRect();
            if(r.right>c.right-10 || r.left<c.left+10 || r.bottom>hint.top || r.top<label.bottom) issues.push(word);
          }
          text.textContent=original;text.classList.toggle('long',originalLong);return issues;
        }''')
        assert not overflow, overflow
        passed('Longest 100 real prompts fit without colliding at 320px')
        page.set_viewport_size({'width':393,'height':851})

        last = page.locator('#word-text').inner_text()
        page.clock.fast_forward(125000)
        expect(page.locator('#end-screen')).to_be_visible()
        expect(page.locator('#last-word-text')).to_have_text(last)
        buzzer_events = page.evaluate("window.__audioEvents.filter(e=>e.type==='sawtooth').length")
        assert buzzer_events == 3, buzzer_events
        passed('A jump past the deadline generates one three-pulse buzzer')
        assert page.locator('#end-heading').evaluate('e => e === document.activeElement')
        # A second tap on the old card can land on the newly visible controls.
        page.locator('#award-one').tap()
        page.locator('#next-round').tap()
        page.locator('#back-home').tap()
        assert page.locator('#end-screen').is_visible(), 'Late tap left the result screen'
        assert page.locator('#award-one').is_enabled(), 'Late tap awarded a point'
        expect(page.locator('#end-heading')).to_be_focused()
        page.locator('.brand').tap()
        expect(page.locator('#end-screen')).to_be_visible()
        page.clock.fast_forward(900)
        page.evaluate("window.dispatchEvent(new Event('pageshow'))")
        page.locator('#award-one').tap()
        expect(page.locator('#award-one')).to_be_enabled()
        page.clock.fast_forward(900)
        passed('Buzzer blocks stray taps on expiry and return before scoring')
        # Include a real long phrase, regardless of which word the shuffle picked.
        last_word = page.locator('#last-word-text')
        last_word.evaluate("el => el.textContent = 'Butterflies In Your Stomach'")
        check_actions(page, 'buzzer', 'award-one', 'award-two', 'next-round', 'back-home')
        last_word.evaluate('(el, word) => el.textContent = word', last)
        expect(page.locator('#award-prompt')).to_contain_text('optional')
        expect(page.locator('#award-prompt')).to_contain_text('Give the other team a point')
        expect(page.locator('#end-scores')).to_have_text('Team 1: 0 · Team 2: 0')
        expect(page.locator('#end-heading')).to_have_accessible_description('Keep the phone. You give the first clues.')
        start_next = page.get_by_role('button', name='Start next round', exact=True)
        expect(start_next).to_have_accessible_description('Same player. New word.')
        expect(page.locator('.last-word')).to_have_text(f'The word was {last}')
        passed('The expired word is a recap; the next round starts with a new word')
        expect(page.locator('#back-home')).to_contain_text('scores')
        page.screenshot(path=str(out / 'mobile-buzzer.png'), full_page=True)
        page.locator('#award-one').tap()
        expect(page.locator('#award-one')).to_be_disabled()
        expect(page.locator('#award-two')).to_be_disabled()
        expect(page.locator('#undo-award')).to_be_focused()
        assert page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.scores'))") == [1,0]
        page.locator('#award-one').evaluate('(e) => e.click()')
        assert page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.scores'))") == [1,0]
        check_actions(page, 'awarded', 'undo-award', 'next-round', 'back-home')
        page.locator('#undo-award').tap()
        expect(page.locator('#award-one')).to_be_focused()
        page.locator('#award-two').tap()
        assert page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.scores'))") == [0,1]
        passed('Optional point award is single-use and can be undone/reassigned')

        # The scores link must reach the controls, not just the top of a long page.
        page.set_viewport_size({'width': 568, 'height': 320})
        home = page.locator('#back-home').bounding_box()
        x, y = home['x'] + home['width'] / 2, home['y'] + home['height'] / 2
        page.touchscreen.tap(x, y)
        # The second tap can land on a score control after the screen scrolls.
        page.touchscreen.tap(x, y)
        assert page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.scores'))") == [0, 1]
        expect(page.locator('#home-scores')).to_be_focused()
        expect(page.locator('#home-scores')).to_be_in_viewport(ratio=1)
        expect(page.locator('#reset-scores')).to_be_in_viewport(ratio=1)
        expect(page.locator('#home-scores [data-score]')).to_have_text(['0', '1'])
        expect(page.locator('#undo-home')).to_be_visible()
        page.locator('#undo-home').press('Enter')
        expect(page.locator('#home-scores [data-score]')).to_have_text(['0', '0'])
        expect(page.locator('#home-scores')).to_be_focused()
        page.locator('.team-two [data-step="1"]').press('Enter')
        expect(page.locator('#home-scores [data-score]')).to_have_text(['0', '1'])
        passed('Home Undo can reverse a buzzer award')
        page.clock.fast_forward(450)
        page.locator('#home-scores [data-step="1"]').last.tap()
        expect(page.locator('#home-scores [data-score]')).to_have_text(['0', '2'])
        page.locator('#undo-home').tap()
        passed('A second tap on Home & scores cannot change a score; deliberate taps still work')
        page.set_viewport_size({'width': 393, 'height': 851})
        page.locator('#start-round').tap()
        page.clock.fast_forward(125000)
        expect(page.locator('#end-screen')).to_be_visible()
        page.clock.fast_forward(900)
        caught_word = page.locator('#last-word-text').inner_text()

        def remaining_words():
            return page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.deck.general')).remaining.length")

        remaining_at_buzz = remaining_words()
        page.clock.fast_forward(125000)  # Nothing starts or draws while the recap is showing.
        expect(page.locator('#last-word-text')).to_have_text(caught_word)
        assert remaining_words() == remaining_at_buzz
        expect(page.locator('#undo-award')).to_be_hidden()
        start_next.tap()
        expect(page.locator('#round-label')).to_have_text('ROUND 3')
        opening_word = page.locator('#word-text').inner_text()
        assert opening_word != caught_word and opening_word not in seen
        assert remaining_words() == remaining_at_buzz - 1
        page.clock.fast_forward(350)
        skip.tap()
        expect(page.locator('#round-label')).to_have_text('ROUND 3')
        assert page.locator('#word-text').inner_text() not in (caught_word, opening_word)
        assert remaining_words() == remaining_at_buzz - 2
        passed('Restart draws exactly one new word; Skip changes it without ending the turn')
        assert page.locator('#word-text').inner_text() not in seen
        page.keyboard.press('Escape')
        expect(page.locator('#pause-screen')).to_be_visible()
        page.locator('#end-round').tap()
        expect(page.locator('#home-screen')).to_be_visible()
        assert page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.scores'))") == [0,1]
        passed('Next round keeps the deck; keyboard pause and abandonment add no points')

        board = page.locator('#home-scores')
        reset = board.get_by_role('button', name='Reset scores')
        undo = board.get_by_role('button', name='Undo')
        expect(reset).to_be_enabled()
        board.get_by_text('Team 1', exact=True).tap()
        board.locator('[data-score="1"]').tap()
        expect(board.locator('[data-score]')).to_have_text(['0', '1'])
        plus = board.get_by_role('button', name=re.compile('Team 1.*Add one'))
        minus = board.get_by_role('button', name=re.compile('Team 1.*Subtract one'))
        expect(minus).to_be_disabled()
        plus.tap()
        expect(plus).to_have_accessible_name(re.compile(r'Team 1.*1 point'))
        minus.tap()
        expect(board.locator('[data-score]')).to_have_text(['0', '1'])
        expect(minus).to_be_disabled()
        undo.tap()
        expect(board.locator('[data-score]')).to_have_text(['1', '1'])
        passed('Only explicit plus and minus change the score; zero floor and undo work')

        opener = page.locator('#open-settings')
        settings = page.get_by_role('dialog', name='Settings', exact=True)
        save_settings = settings.get_by_role('button', name='Save settings')
        cancel = settings.get_by_role('button', name='Cancel', exact=True)
        opener.tap()
        # Check the initial view before a tap or fill can scroll a hidden button into view.
        expect(save_settings).to_be_in_viewport(ratio=1)
        page.locator('input[name="pace"][value="quick"]').check()
        page.touchscreen.tap(3, 3)  # The backdrop must not throw away a draft.
        expect(settings).to_be_visible()
        expect(page.locator('input[name="pace"][value="quick"]')).to_be_checked()
        cancel.tap()
        expect(opener).to_be_focused()
        expect(page.locator('#pace-summary')).to_contain_text('45–90')
        passed('Outside taps keep the draft; Cancel keeps the previous settings')

        for width, height in phone_sizes:
            page.set_viewport_size({'width': width, 'height': height})
            opener.press('Enter')
            expect(page.locator('#category-select')).to_be_in_viewport(ratio=1)
            for at_bottom in (False, True):
                if at_bottom:
                    page.locator('#team-two-name').scroll_into_view_if_needed()
                    expect(page.locator('#team-two-name')).to_be_in_viewport(ratio=1)
                for action in (save_settings, cancel):
                    expect(action).to_be_in_viewport(ratio=1)
                    assert action.bounding_box()['height'] >= 44, (width, height, action)
            page.locator('#team-two-name').fill('Unfinished')
            page.keyboard.press('Escape')
            expect(settings).to_be_hidden()
        passed('Settings actions stay in view at both ends of the form on eight phone layouts')

        page.set_viewport_size({'width': 393, 'height': 851})
        page.locator('#deck-button').press('Enter')
        expect(page.locator('#category-select')).to_be_focused()
        expect(page.locator('#team-two-name')).to_have_value('Team 2')
        expect(page.locator('input[name="pace"][value="classic"]')).to_be_checked()
        passed('Escape drops unfinished names and reopening restores the saved values')

        page.locator('#team-one-name').fill('The Otters')
        team_name = page.locator('#team-two-name')
        team_name.fill('The Badgers')
        # Simulate losing vertical space while the on-screen keyboard is open.
        page.set_viewport_size({'width': 393, 'height': 440})
        expect(team_name).to_be_focused()
        expect(team_name).to_be_in_viewport(ratio=1)
        expect(save_settings).to_be_in_viewport(ratio=1)
        page.keyboard.press('Tab')
        expect(cancel).to_be_focused()
        page.keyboard.press('Tab')
        expect(save_settings).to_be_focused()
        page.set_viewport_size({'width': 393, 'height': 851})
        passed('The focused team name stays in view on resize and Tab reaches both actions')

        page.locator('input[name="pace"][value="quick"]').check()
        page.locator('#setting-countdown').check()
        page.locator('#setting-sound').uncheck()
        expect(page.locator('label:has(#setting-sound) strong')).to_have_text('Sound')
        page.locator('#setting-scoring').uncheck()
        expect(page.locator('#team-one-name')).to_be_hidden()
        expect(save_settings).to_be_in_viewport(ratio=1)
        settings.screenshot(path=str(out / 'mobile-settings.png'))
        save_settings.tap()
        page.reload()
        expect(page.locator('#start-round')).to_be_enabled()
        expect(page.locator('#home-scores')).to_be_hidden()
        expect(sound).to_have_accessible_name('Sound')
        expect(sound).to_have_attribute('aria-pressed', 'false')
        expect(page.locator('#pace-summary')).to_have_text('Countdown · 30–60 seconds')
        page.locator('#start-round').tap()
        expect(page.locator('#timer-text')).to_have_text(re.compile(r'\d+ sec left'))
        # Skipping late in a round must not buy another 30–60 seconds.
        remaining = int(page.locator('#timer-text').inner_text().split()[0])
        page.clock.fast_forward((remaining - 3) * 1000)
        skip.tap()
        page.clock.fast_forward(3500)
        expect(page.locator('#end-screen')).to_be_visible()
        expect(page.locator('#award-panel')).to_be_hidden()
        page.locator('#next-round').tap()
        assert page.locator('#end-screen').is_visible(), 'Late tap started another round'
        page.clock.fast_forward(900)
        check_actions(page, 'no-score', 'next-round', 'back-home')
        expect(page.locator('#back-home')).to_have_text('Back home')
        assert page.evaluate('window.__audioEvents.length') == 0
        passed('Names/settings persist; countdown and mute work; scores are optional')

        page.locator('#back-home').tap()
        # A double-tap on Save can hit Play on a short screen.
        page.set_viewport_size({'width': 375, 'height': 548})
        page.locator('#deck-button').tap()
        option = page.locator('#category-select option').nth(1).get_attribute('value')
        page.locator('#category-select').select_option(option)
        page.locator('#setting-scoring').check()
        expect(page.locator('#team-one-name')).to_have_value('The Otters')
        expect(save_settings).to_be_in_viewport(ratio=1)
        save_box = save_settings.bounding_box()
        x, y = save_box['x'] + save_box['width'] / 2, save_box['y'] + save_box['height'] / 2
        page.touchscreen.tap(x, y)
        page.touchscreen.tap(x, y)
        expect(page.locator('#settings-dialog')).to_be_hidden()
        expect(page.locator('#home-screen')).to_be_visible()
        page.set_viewport_size({'width': 393, 'height': 851})
        category_words = page.evaluate('''async id => (await (await fetch('./words.json')).json()).categories.find(c=>c.id===id).words''', option)
        page.locator('#start-round').press('Enter')
        expect(page.locator('#play-screen')).to_be_visible()
        passed('Double-tapping Save cannot start a round; keyboard Play still works')
        assert page.locator('#word-text').inner_text() in category_words
        passed('Optional categories restrict the deck without affecting default General')
        page.locator('#pause-round').tap()
        page.locator('#end-round').tap()

        help_button.press('Enter')
        expect(help_dialog).to_be_visible()
        expect(help_dialog).to_contain_text('Tap Skip')
        expect(help_dialog).to_contain_text('the passer is caught')
        expect(help_dialog).to_contain_text('Don’t finish the old word.')
        expect(help_dialog).to_contain_text('Start next round')
        expect(help_dialog).to_contain_text('give the first clues for a new word')
        expect(help_dialog).to_contain_text('Pass only after a teammate gets one right.')
        page.keyboard.press('Escape')
        expect(help_dialog).to_be_hidden()
        expect(help_button).to_be_focused()
        passed('Escape dismisses the help dialog')
        expect(board.locator('[data-score]')).to_have_text(['1', '1'])
        board.get_by_role('button', name=re.compile('Badgers.*Subtract one')).tap()
        expect(board.locator('[data-score]')).to_have_text(['1', '0'])
        board.get_by_role('button', name=re.compile('Badgers.*Add one')).tap()
        page.set_viewport_size({'width':320, 'height':568})
        page.evaluate('window.scrollTo(0, 0)')
        expect(reset).to_be_in_viewport(ratio=1)
        expect(undo).to_be_in_viewport(ratio=1)
        page.screenshot(path=str(out / 'scores-320.png'))
        page.once('dialog', lambda dialog: dialog.dismiss())
        reset.tap()
        expect(board.locator('[data-score]')).to_have_text(['1', '1'])
        undo.tap()
        expect(board.locator('[data-score]')).to_have_text(['1', '0'])
        board.get_by_role('button', name=re.compile('Badgers.*Add one')).tap()
        page.set_viewport_size({'width':393, 'height':851})
        page.once('dialog', lambda dialog: dialog.accept())
        reset.tap()
        expect(reset).to_be_disabled()
        expect(board.locator('[data-score]')).to_have_text(['0', '0'])
        undo.tap()
        expect(board.locator('[data-score]')).to_have_text(['1', '1'])
        page.once('dialog', lambda dialog: dialog.accept())
        reset.tap()
        page.reload()
        expect(page.locator('#start-round')).to_be_enabled()
        expect(board.locator('[data-score]')).to_have_text(['0', '0'])
        expect(board.locator('[data-team-name]')).to_have_text(['The Otters', 'The Badgers'])
        expect(page.locator('#pace-summary')).to_contain_text('30–60 seconds')
        assert page.evaluate("JSON.parse(localStorage.getItem('guessperation.v1.settings')).category") == option
        passed('Home reset can be cancelled or undone and saves only the cleared scores')

        context.set_offline(True)
        assert page.evaluate("fetch('./not-cached-' + Date.now(), {cache:'no-store'}).then(() => false, () => true)"), 'Network still reachable'
        page.reload()
        expect(page.locator('#start-round')).to_be_enabled()
        page.goto(args.url + 'index.html')
        expect(page.locator('#start-round')).to_be_enabled()
        help_button.tap()
        expect(circle).to_be_visible()
        expect(horseshoe).to_be_visible()
        help_dialog.get_by_role('button', name='Close help').tap()
        passed('Seating guide works offline without downloading illustrations')
        page.locator('#start-round').tap()
        first_offline = page.locator('#word-text').inner_text()
        page.clock.fast_forward(250)
        page.locator('#word-card').tap()
        assert page.locator('#word-text').inner_text() != first_offline
        passed('Complete offline reload and gameplay from real service-worker cache')
        context.set_offline(False)
        # Lose one precache entry in this disposable profile only. The worker still exists.
        assert page.evaluate('''async () => {
          const scope = (await navigator.serviceWorker.ready).scope;
          const name = (await caches.keys()).find(k => k.startsWith(`guessperation:${scope}:`));
          return (await caches.open(name)).delete('./words.json');
        }''')
        page.reload()
        expect(page.locator('#start-round')).to_be_enabled()
        expect(page.locator('#offline-status')).to_have_text('Online only')
        passed('An incomplete cache does not promise offline play')
        assert not errors, errors
        foreign = [url for url in requests if urlparse(url).netloc != urlparse(args.url).netloc]
        assert not foreign, foreign
        passed('No uncaught JavaScript errors or third-party requests', request_count=len(requests))
        context.close()

        check_migration(browser)
        check_retry(browser)
        check_blocked_storage(browser)
        check_invalid_settings(browser)
        check_shared_browser(browser)
        check_optional_deck(browser)

        result = {'status':'PASS', 'url':args.url, 'checks':checks, 'errors':errors, 'browser':browser.version}
        (out/'browser-results.json').write_text(json.dumps(result,indent=2)+'\n')
        print(f'PASS {len(checks)} browser checks; Chrome {browser.version}',flush=True)
    except Exception as error:
        (out/'browser-results.json').write_text(json.dumps({'status':'FAIL','url':args.url,'checks':checks,'errors':errors,'failure':str(error)},indent=2)+'\n')
        try: page.screenshot(path=str(out/'failure.png'),full_page=True)
        except Exception: pass
        raise
    finally:
        browser.close()
