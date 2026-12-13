"""Offline Firefox regression tests. Temporary add-on matches only a disposable localhost fixture."""
import json
import pathlib
import tempfile
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

ROOT = pathlib.Path(__file__).resolve().parent.parent
UUID = 'b3357bab-72da-4431-9715-045ba535a6f5'
PAGE = b"""<!doctype html><title>Fixture</title>
<ytd-watch-metadata><div id="owner"><div id="subscribe-button"></div></div></ytd-watch-metadata>
<ytd-rich-grid-renderer><div id="contents" style="display:flex">
<ytd-rich-item-renderer>A</ytd-rich-item-renderer><ytd-rich-section-renderer>B</ytd-rich-section-renderer>
</div></ytd-rich-grid-renderer>
<ytd-engagement-panel-section-list-renderer target-id="engagement-panel-transcript"
 visibility="ENGAGEMENT_PANEL_VISIBILITY_HIDDEN"></ytd-engagement-panel-section-list-renderer>
<ytd-engagement-panel-section-list-renderer visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED">
<button aria-label="Close" onclick="this.dataset.closed='yes'"></button>
</ytd-engagement-panel-section-list-renderer>
<ytd-engagement-panel-section-list-renderer
 visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED" style="display:block">
<div id="rows" style="height:100px; overflow-y:auto">
<ytd-transcript-segment-renderer style="display:block;height:200px"><span class="segment-timestamp">0:01</span>
<span class="segment-text">First row</span></ytd-transcript-segment-renderer>
</div></ytd-engagement-panel-section-list-renderer>
<script>
rows.scrollTop = 50;
let copies = 0;
document.addEventListener('ytt:get-transcript', () => {
  if (++copies !== 1) return;
  setTimeout(() => {
    const last = rows.firstElementChild.cloneNode(true);
    last.querySelector('.segment-timestamp').textContent = '1:23';
    last.querySelector('.segment-text').textContent = 'Delayed last row';
    rows.append(last);
  }, 850);
});
</script>"""


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(PAGE)


def run(browser, url):
    browser.get(url)
    js = browser.execute_script
    wait = WebDriverWait(browser, 10)
    wait.until(lambda _: js('return !!document.querySelector("#ytt-bar")'))
    watch = browser.current_window_handle
    with browser.context(browser.CONTEXT_CHROME):
        js('gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})',
           f'moz-extension://{UUID}/popup.html')
    wait.until(lambda _: len(browser.window_handles) == 2)
    popup = next(h for h in browser.window_handles if h != watch)
    browser.switch_to.window(popup)
    wait.until(lambda _: js('return !!document.querySelector("#tab-transcript")'))
    js('document.querySelector(\'[aria-label="More videos per row"]\').click()')
    browser.switch_to.window(watch)
    wait.until(lambda _: js('return document.querySelector("#contents").lastElementChild.style.order === "7"'))
    js('const x = document.querySelector("#contents").lastElementChild; x.replaceWith(document.createElement(x.localName))')
    wait.until(lambda _: js('return document.querySelector("#contents").lastElementChild.style.order === "7"'))
    print('PASS live grid with a same-count replacement')
    browser.switch_to.window(popup)
    # Use the popup's actual port, without reading or changing the system clipboard.
    js("""
      browser.tabs.query({url:'http://127.0.0.1/*'}).then(([t]) => requestTranscript(t.id, true))
        .then(r => document.body.dataset.result = JSON.stringify(r),
              e => document.body.dataset.result = JSON.stringify({error:String(e)}));
    """)
    browser.switch_to.window(watch)
    wait.until(lambda _: js("return rows.children.length === 2 && rows.scrollTop === 50"))
    browser.switch_to.window(popup)
    result = json.loads(wait.until(lambda _: js("return document.body.dataset.result")))
    assert result.get('ok') and not result['partial'] and '[1:23] Delayed last row' in result['text'], result
    browser.switch_to.window(watch)
    assert js("""return rows.scrollTop === 50 && rows.parentElement.matches('[visibility*=EXPANDED]')
                 && !document.querySelector('button[data-closed]')""")
    print('PASS popup port, delayed last segment, panel visibility and scroll restoration')
    browser.switch_to.window(popup)
    js('document.querySelector("#power").click()')
    browser.switch_to.window(watch)
    wait.until(lambda _: js('return !document.querySelector("#ytt-bar") && !document.querySelector("#contents").lastElementChild.style.order'))
    print('PASS power-off clears custom orders and copy bar')


if __name__ == '__main__':
    manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
    manifest['host_permissions'] = ['http://127.0.0.1/*']
    for entry in manifest['content_scripts']:
        entry['matches'] = manifest['host_permissions']
    opts = Options()
    opts.add_argument('-headless')
    opts.set_preference('extensions.webextensions.uuids', json.dumps({manifest['browser_specific_settings']['gecko']['id']: UUID}))
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server:
        archive = pathlib.Path(tmp) / 'test.zip'
        with zipfile.ZipFile(archive, 'w') as z:
            z.writestr('manifest.json', json.dumps(manifest))
            for path in ROOT.iterdir():
                if path.suffix in {'.js', '.html', '.css', '.svg'}:
                    z.write(path, path.name)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with webdriver.Firefox(options=opts, service=Service(service_args=['--allow-system-access'])) as browser:
                print('Firefox', browser.capabilities['browserVersion'])
                browser.install_addon(str(archive), temporary=True)
                run(browser, f'http://127.0.0.1:{server.server_port}/watch?v=fakevideo01')
        finally:
            server.shutdown()
