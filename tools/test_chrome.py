"""Load dist/chrome in Chrome (throwaway profile) and check the popup and the features on live YouTube.

    python tools/build.py && python tools/test_chrome.py [--headed]

Logged out. Screenshots of the run go to dist/test-*.png.
"""
import pathlib
import sys
import tempfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / 'dist' / 'chrome'
VIDEO = 'https://www.youtube.com/watch?v=iG9CE55wbtY'  # long talk with captions
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
fails = []

# Popup switch -> class page.js puts on <html>.
CLASSES = {
    'bigTheater': 'ytt-big-theater', 'hideFullscreenActions': 'ytt-hide-fs-actions', 'hideWatermark': 'ytt-hide-watermark',
    'hideInfoCards': 'ytt-hide-cards', 'hideAutoplay': 'ytt-hide-autoplay', 'hideCreate': 'ytt-hide-create', 'hideNotifications': 'ytt-hide-notif',
    'hideVoiceSearch': 'ytt-hide-voice', 'hideGuideShorts': 'ytt-g-shorts', 'hideGuideYourChannel': 'ytt-g-channel',
    'hideGuideYourVideos': 'ytt-g-videos', 'hideGuideDownloads': 'ytt-g-downloads', 'hideGuideMore': 'ytt-g-more',
    'hideGuideReportHistory': 'ytt-g-report', 'hideGuidePlayables': 'ytt-g-playables',
    'hideGuideMemberships': 'ytt-g-members', 'hideGuideFooter': 'ytt-g-footer', 'openGuideExplore': 'ytt-g-explore',
    'fsNoScroll': 'ytt-fs-noscroll', 'fsHideMoreVideos': 'ytt-fs-nomore', 'hideEndVideos': 'ytt-end-hide',
}
STYLES = {'hideShortsFeed': 'ytt-shorts-feed', 'hideShortsSearch': 'ytt-shorts-search',
          'noBlur': 'ytt-no-blur', 'noAmbient': 'ytt-no-ambient'}


def check(name, ok, extra=''):
    print(('PASS ' if ok else 'FAIL ') + name + (f'  ({extra})' if extra != '' and not ok else ''))
    if not ok:
        fails.append(name)


def wait_clip(page, timeout=30):
    """Poll the clipboard until it holds a transcript-sized text; returns it ('' on timeout)."""
    for _ in range(timeout * 2):
        t = page.evaluate('navigator.clipboard.readText()')
        if len(t) > 500:
            return t
        page.wait_for_timeout(500)
    return ''


def main():
    headed = '--headed' in sys.argv
    with tempfile.TemporaryDirectory() as prof, sync_playwright() as p:
        # Chrome no longer takes --load-extension, so the build is loaded over the DevTools protocol.
        ctx = p.chromium.launch_persistent_context(
            prof, channel='chrome', headless=not headed, viewport={'width': 1280, 'height': 800}, user_agent=UA,
            locale='en-US', ignore_default_args=['--disable-extensions'], args=['--enable-unsafe-extension-debugging'])
        first = ctx.pages[0] if ctx.pages else ctx.new_page()
        eid = ctx.browser.new_browser_cdp_session().send('Extensions.loadUnpacked', {'path': str(EXT)})['id']
        print('extension id', eid)
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin='https://www.youtube.com')
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=10000)
        check('Background service worker runs', 'background.js' in sw.url, sw.url)

        errors = []
        yt = first
        yt.on('pageerror', lambda e: errors.append('yt: ' + str(e)))
        yt.goto(VIDEO, wait_until='domcontentloaded')
        yt.wait_for_selector('#ytt-bar .ytt-btn', timeout=30000)
        check('Transcript button next to Subscribe', yt.locator('#ytt-bar .ytt-btn').is_visible())
        yt.wait_for_function('document.querySelector("video") && document.querySelector("video").duration > 60', timeout=30000)
        yt.evaluate("document.querySelector('video').muted = true")
        cls = lambda: yt.evaluate('[...document.documentElement.classList]')
        styles = lambda: yt.evaluate("[...document.querySelectorAll('style[id^=ytt]')].map(s => s.id)")
        page_s = lambda: yt.evaluate("JSON.parse(localStorage.getItem('ytp-settings') || '{}')")
        c = cls()
        check('Default classes on <html>', all(CLASSES[k] in c for k in CLASSES if k not in ('hideEndVideos',)), c)

        # ---- Transcript button copies ----
        yt.evaluate("navigator.clipboard.writeText('')")
        yt.locator('#ytt-bar .ytt-btn').click()
        clip = wait_clip(yt)
        check('Transcript button copies with title + timestamps',
              clip.startswith('Title: ') and 'URL: https://www.youtube.com/watch?v=iG9CE55wbtY' in clip and '\n[0:' in clip, clip[:160] or 'empty')

        # ---- Keys ----
        player = yt.locator('#movie_player')
        player.click(position={'x': 300, 'y': 200})  # focus the player (pauses or plays)
        yt.evaluate("const v = document.querySelector('video'); v.playbackRate = 1; v.play()")
        for _ in range(8):
            yt.keyboard.press('Shift+Period')
            yt.wait_for_timeout(120)
        rate = yt.evaluate("document.querySelector('video').playbackRate")
        check('Shift+. goes past 2x up to max 2.5x', rate == 2.5, rate)
        yt.keyboard.press('Shift+Comma'); yt.wait_for_timeout(200)
        rate = yt.evaluate("document.querySelector('video').playbackRate")
        check('Shift+, steps down 0.25', rate == 2.25, rate)
        yt.wait_for_timeout(1500)
        check('Remember my speed saves to storage', sw.evaluate('chrome.storage.local.get("lastSpeed")')['lastSpeed'] == 2.25)
        yt.evaluate("document.querySelector('video').currentTime = 30")
        yt.wait_for_timeout(300)
        yt.keyboard.press('5'); yt.wait_for_timeout(400)
        t = yt.evaluate("document.querySelector('video').currentTime")
        check('Block 0-9: pressing 5 does not jump', 29 < t < 40, t)
        yt.keyboard.press('Shift+Slash'); yt.wait_for_timeout(700)
        vis = "(() => { const d = document.querySelector('ytd-hotkey-dialog-renderer'); return !!d && d.offsetParent !== null && getComputedStyle(d).display !== 'none'; })()"
        opened = yt.evaluate(vis)
        yt.keyboard.press('Shift+Slash'); yt.wait_for_timeout(700)
        check('Shift+/ opens then closes the shortcut list', opened and not yt.evaluate(vis), opened)
        yt.keyboard.press('t'); yt.wait_for_timeout(1200)
        theater = yt.evaluate("!!document.querySelector('ytd-watch-flexy[theater], ytd-watch-flexy[full-bleed-player]')")
        ph = yt.evaluate("document.querySelector('#movie_player').getBoundingClientRect().height")
        check('Bigger theater: player fills the window height', theater and ph > 600, (theater, ph))
        yt.screenshot(path=str(ROOT / 'dist' / 'test-theater.png'))
        yt.keyboard.press('t'); yt.wait_for_timeout(600)

        # ---- Keyboard shortcut path (Alt+Shift+T): same message the command sends ----
        yt.evaluate("navigator.clipboard.writeText('')")
        sw.evaluate("""async () => { const [t] = await chrome.tabs.query({url: 'https://www.youtube.com/watch*'});
                       await chrome.tabs.sendMessage(t.id, {type: 'copyNow'}); }""")
        check('Shortcut message (copyNow) copies the transcript', len(wait_clip(yt, 20)) > 500)
        cmds = sw.evaluate('chrome.commands.getAll()')
        check('Alt+Shift+Y is registered in Chrome', any(c_['name'] == 'copy-transcript' and c_['shortcut'] == 'Alt+Shift+Y' for c_ in cmds), cmds)

        # ---- Popup ----
        pop = ctx.new_page()
        pop.on('pageerror', lambda e: errors.append('popup: ' + str(e)))
        pop.on('console', lambda m: m.type == 'error' and errors.append('popup: ' + m.text))
        pop.set_viewport_size({'width': 800, 'height': 600})
        pop.goto(f'chrome-extension://{eid}/popup.html')
        pop.wait_for_selector('.tab')
        store = lambda: pop.evaluate('chrome.storage.local.get(null)')
        # Popup's Copy asks the tab for the transcript like this:
        res = pop.evaluate("""async () => { const [t] = await chrome.tabs.query({url: 'https://www.youtube.com/watch*'});
                              return chrome.tabs.sendMessage(t.id, {type: 'getTranscript', timestamps: false}); }""")
        check('Popup transcript request gets the text', res and res.get('ok') and res.get('words', 0) > 500, str(res)[:100])
        pop.click('#panel-transcript .btn.primary')  # in a tab, the active tab is the popup itself: it must say so
        pop.wait_for_timeout(500)
        check('Popup Copy on a non-video tab explains', 'Open a YouTube video first' in pop.locator('.status').inner_text())

        tabs = pop.evaluate("[...document.querySelectorAll('.tab')].map(t => t.id)")
        check('Popup shows the Chrome shortcut', 'Alt+Shift+Y works either way' in pop.locator('#panel-transcript').inner_text())
        check('5 tabs', len(tabs) == 5, tabs)
        n_inputs = 0
        for tab in tabs:
            pop.click('#' + tab)
            panel = pop.locator('.panel:not([hidden])')
            inputs = panel.locator('input[type=checkbox]')
            for i in range(inputs.count()):
                box = inputs.nth(i)
                before = store()
                box.click(force=True)
                pop.wait_for_timeout(250)
                after = store()
                changed = [k for k in after if after.get(k) != before.get(k) and k != 'lastSpeed']
                key = changed[0] if len(changed) == 1 else None
                ok = key is not None and page_s().get(key) == after[key]
                if key in CLASSES:
                    ok = ok and ((CLASSES[key] in cls()) == bool(after[key]))
                if key in STYLES:
                    ok = ok and ((STYLES[key] in styles()) == bool(after[key]))
                check(f'{tab}: {key or changed} switches and reaches the page', ok, (changed, after.get(key) if key else None))
                box.click(force=True)
                pop.wait_for_timeout(250)
                n_inputs += 1
        print('inputs clicked:', n_inputs)

        # Steppers and selects
        pop.click('#tab-playback')
        pop.click('[aria-label="Raise max speed"]'); pop.wait_for_timeout(200)
        check('Max speed + saves 2.75', store()['maxSpeed'] == 2.75 and page_s().get('maxSpeed') == 2.75)
        pop.click('[aria-label="Lower max speed"]')
        pop.select_option('#speed-step', '0.5'); pop.wait_for_timeout(200)
        check('Step per press saves', store()['speedStep'] == 0.5)
        pop.select_option('#speed-step', '0.25')

        # Home grid: videos per row and text size
        home = ctx.new_page()
        home.set_viewport_size({'width': 1280, 'height': 800})
        home.goto('https://www.youtube.com/', wait_until='domcontentloaded')
        home.wait_for_timeout(5000)
        pop.bring_to_front()
        pop.click('#tab-cleanup')
        pop.click('[aria-label="More videos per row"]'); pop.click('[aria-label="More videos per row"]')
        pop.wait_for_timeout(500)
        per = home.evaluate("JSON.parse(localStorage.getItem('ytp-settings')).videosPerRow")
        check('Videos per row = 5 reaches the page', store()['videosPerRow'] == 5 and per == 5, per)
        pop.click('[aria-label="Bigger video text"]'); pop.wait_for_timeout(400)
        check('Text size 110% reaches the page', home.evaluate("JSON.parse(localStorage.getItem('ytp-settings')).videoTextSize") == 110)
        home.screenshot(path=str(ROOT / 'dist' / 'test-home.png'))
        pop.click('[aria-label="Smaller video text"]')
        for _ in range(4):
            pop.click('[aria-label="Fewer videos per row"]')
        pop.wait_for_timeout(300)
        check('Videos per row back to Default', store()['videosPerRow'] == 0)

        # Power button
        pop.click('#power'); pop.wait_for_timeout(500)
        c = cls()
        check('Power off: no ytt classes left, button gone', not [x for x in c if x.startswith('ytt-')]
              and (yt.locator('#ytt-bar').count() == 0 or not yt.locator('#ytt-bar').is_visible()), c)
        check('Power off card shows', pop.locator('#off-bar').is_visible())
        pop.screenshot(path=str(ROOT / 'dist' / 'test-popup-off.png'))
        pop.click('#power'); pop.wait_for_timeout(500)
        check('Power on: classes back', 'ytt-big-theater' in cls())

        other = ctx.new_page(); other.goto('https://example.com')
        check('example.com untouched', other.evaluate("!document.querySelector('[id^=ytt]') && !document.documentElement.className"))

        pop.click('#tab-transcript')
        pop.screenshot(path=str(ROOT / 'dist' / 'test-popup.png'), full_page=True)
        ext_errors = [e for e in errors if e.startswith('popup')]
        check('No popup errors', not ext_errors, ext_errors)
        print('YouTube page errors (may be YouTube\'s own):', [e for e in errors if e.startswith('yt')][:5])
        ctx.close()
    print(f'\n{len(fails)} failed: {fails}' if fails else '\nall passed')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
