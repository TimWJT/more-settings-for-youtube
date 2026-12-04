"""Chrome Web Store screenshots (1280x800) in the style of the Firefox ones, taken from the real Chrome popup.

    python tools/build.py && python tools/store_shots.py

Writes screenshots/chrome/1-transcript.png ... and promo-440x280.png.
"""
import base64
import pathlib
import tempfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / 'dist' / 'chrome'
OUT = ROOT / 'screenshots' / 'chrome'
SHOTS = [  # file, popup tab, headline (same as the Firefox screenshots)
    ('1-transcript', 'transcript', 'Copy any transcript<br>in one click'),
    ('2-playback', 'playback', 'Go past 2×<br>and keep the<br>keys quiet'),
    ('3-cleanup', 'cleanup', 'Hide the parts<br>you don’t use'),
    ('4-speedups', 'performance', 'Make YouTube<br>lighter to run'),
]
BG = 'radial-gradient(ellipse at 25% 30%, #3a1520 0%, #1c1215 55%, #121212 100%)'
MAX_H = 700


def page(headline, img, w, h):
    return f'''<html><body style="margin:0;width:1280px;height:800px;background:{BG};font-family:'Segoe UI',sans-serif;
      display:flex;align-items:center;overflow:hidden">
      <div style="flex:0 0 560px;padding-left:134px;box-sizing:border-box;color:#f4f4f4;font-size:38px;font-weight:700;line-height:1.22">{headline}</div>
      <div style="margin-left:auto;margin-right:{max(60, (660 - w) // 2)}px;width:{w}px;height:{h}px;border-radius:16px;overflow:hidden;
        box-shadow:0 20px 60px rgba(0,0,0,.55);position:relative">
        <img src="data:image/png;base64,{img}" style="display:block;width:{w}px">
        <div style="position:absolute;left:0;right:0;bottom:0;height:60px;background:linear-gradient(transparent,#141414)"></div>
      </div></body></html>'''


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as prof, sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            prof, channel='chrome', headless=True, device_scale_factor=1,
            ignore_default_args=['--disable-extensions'], args=['--enable-unsafe-extension-debugging'])
        eid = ctx.browser.new_browser_cdp_session().send('Extensions.loadUnpacked', {'path': str(EXT)})['id']
        pop = ctx.new_page()
        pop.set_viewport_size({'width': 800, 'height': 1400})
        pop.goto(f'chrome-extension://{eid}/popup.html')
        pop.wait_for_selector('.tab')
        pop.wait_for_timeout(500)
        comp = ctx.new_page()
        comp.set_viewport_size({'width': 1280, 'height': 800})
        for name, tab, headline in SHOTS:
            pop.click('#tab-' + tab)
            pop.mouse.move(0, 0)
            pop.wait_for_timeout(300)
            box = pop.locator('.main').bounding_box()
            h = min(MAX_H, int(box['height']))
            png = pop.screenshot(clip={'x': box['x'], 'y': box['y'], 'width': box['width'], 'height': h})
            comp.set_content(page(headline, base64.b64encode(png).decode(), int(box['width']), h))
            comp.screenshot(path=str(OUT / f'{name}.png'))
            print(name, int(box['width']), 'x', h)
        icon = base64.b64encode((ROOT / 'icons' / 'icon-128.png').read_bytes()).decode()
        comp.set_viewport_size({'width': 440, 'height': 280})
        comp.set_content(f'''<html><body style="margin:0;width:440px;height:280px;background:{BG};display:flex;align-items:center;
          gap:18px;padding:0 30px;box-sizing:border-box;font-family:'Segoe UI',sans-serif;color:#fff">
          <img src="data:image/png;base64,{icon}" style="width:84px;height:84px">
          <div><div style="font-size:30px;font-weight:700;line-height:1.1">More Settings for YouTube</div>
          <div style="font-size:16px;opacity:.8;margin-top:8px;line-height:1.3">Copy transcripts, speed past 2×, hide clutter</div></div>
          </body></html>''')
        comp.screenshot(path=str(OUT / 'promo-440x280.png'))
        ctx.close()


if __name__ == '__main__':
    main()
