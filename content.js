// More Settings for YouTube - isolated content script. Owns storage and the clipboard permission,
// and relays between the popup and page.js (which runs in YouTube's page world).
(() => {
  'use strict';
  let settings = { ...YTT_DEFAULTS };

  const emit = (name, detail) =>
    document.dispatchEvent(new CustomEvent('ytt:' + name, { detail: JSON.stringify(detail ?? null) }));
  const parse = (e) => { try { return JSON.parse(e.detail); } catch { return null; } };
  // Power button off: page.js gets every switch turned off (the saved choices stay untouched).
  const allOff = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'boolean' ? false : v]));
  const push = () => emit('settings', settings.enabled === false ? allOff(settings) : settings);

  // Only send settings once the stored ones are loaded, so page.js never gets plain defaults.
  let loaded = false;
  const early = {};
  browser.storage.local.get(YTT_DEFAULTS).catch(() => ({ enabled: false })).then((s) => {
    settings = { ...settings, ...s, ...early };
    loaded = true;
    push();
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const k in changes) (loaded ? settings : early)[k] = changes[k].newValue ?? YTT_DEFAULTS[k];
    if (loaded) push();
  });

  // Any script on youtube.com can fire the ytt: events below, and a script-made event looks the same
  // whether page.js or someone else sent it. So the clipboard and storage are only touched shortly after
  // something this script saw itself: a real click on our Transcript button, the keyboard shortcut or the
  // popup asking, or (for the remembered speed) a real key, click or wheel turn.
  let copyAllowedUntil = 0;
  let userActedAt = 0;
  const allowCopy = () => { copyAllowedUntil = Date.now() + 30000; };
  document.addEventListener('click', (e) => {
    if (settings.enabled !== false && e.isTrusted && e.target instanceof Element && e.target.closest('#ytt-bar .ytt-btn')) allowCopy();
  }, true);
  for (const type of ['keydown', 'click', 'wheel', 'pointerup']) {
    window.addEventListener(type, (e) => { if (e.isTrusted) userActedAt = Date.now(); }, { capture: true, passive: true });
  }

  // page.js copied the transcript itself (or had nothing to copy): close the fallback window now.
  document.addEventListener('ytt:copy-done', () => { copyAllowedUntil = 0; });

  // page.js loaded after us: send settings again.
  document.addEventListener('ytt:ready', () => { if (loaded) push(); });

  // page.js saves the remembered speed. Only that key is accepted, since any script on the page can fire this.
  document.addEventListener('ytt:save', (e) => {
    const d = parse(e);
    const v = Number(d?.lastSpeed);
    if (settings.enabled === false || !settings.rememberSpeed) return;
    if (Date.now() - userActedAt > 5000) return; // speed only changes after you press a key or click
    // try/catch too: after the add-on is updated, this old copy's storage call throws before it returns a promise.
    if (v >= 0.0625 && v <= 16) try { browser.storage.local.set({ lastSpeed: v }).catch(() => {}); } catch { /* stale copy */ }
  });

  // page.js couldn't write the clipboard itself (user-gesture expired): do it with our permission.
  document.addEventListener('ytt:copy', async (e) => {
    const d = parse(e);
    if (!d || typeof d.text !== 'string' || d.text.length > 5_000_000) {
      if (d?.id && copyAllowedUntil >= Date.now()) {
        copyAllowedUntil = 0;
        emit('copy-result', { id: d.id, ok: false });
      }
      return;
    }
    if (settings.enabled === false || Date.now() > copyAllowedUntil) { emit('copy-result', { id: d.id, ok: false }); return; }
    copyAllowedUntil = 0; // one copy per click or shortcut
    let ok = false;
    try { await navigator.clipboard.writeText(d.text); ok = true; } catch {
      const prev = document.activeElement;
      const ta = document.createElement('textarea');
      ta.value = d.text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.documentElement.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      prev?.focus?.({ preventScroll: true });
    }
    emit('copy-result', { id: d.id, ok });
  });

  // Popup asks for the transcript of this tab.
  const pending = new Map();
  document.addEventListener('ytt:get-transcript-result', (e) => {
    const d = parse(e);
    const done = d && pending.get(d.id);
    if (done && (typeof d.text !== 'string' || d.text.length > 5_000_000) && d.ok) return;
    if (done) { pending.delete(d.id); done(d); }
  });
  function requestTranscript(timestamps, reply) {
    if (!loaded || settings.enabled === false) { reply({ ok: false, error: 'settings unavailable or off' }); return; }
    const id = 'c' + crypto.randomUUID();
    const cancel = () => {
      clearTimeout(timer);
      if (pending.delete(id)) emit('cancel-transcript', { id });
    };
    const timer = setTimeout(() => {
      cancel();
      reply({ ok: false, error: 'timed out' });
    }, 30000);
    pending.set(id, (result) => { clearTimeout(timer); reply(result); });
    emit('get-transcript', { id, timestamps: !!timestamps });
    return cancel;
  }
  // A popup port disconnects when the popup closes. Cancel only this caller's share of the work.
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'ytt-transcript') return;
    let cancel;
    port.onDisconnect.addListener(() => cancel?.());
    port.onMessage.addListener((msg) => {
      if (cancel) return;
      cancel = requestTranscript(msg.timestamps, (res) => {
        try { port.postMessage(res); } catch { /* popup closed */ }
      });
    });
  });
  // Replies with sendResponse + `return true` (not a returned Promise): older Chrome ignores a returned Promise.
  browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'ping') { sendResponse(true); return false; }   // the popup checks this tab is connected
    if (msg?.type === 'copyNow') {
      if (settings.enabled !== false) { allowCopy(); emit('copy-now'); }
      return false;
    }
    if (msg?.type !== 'getTranscript') return false;
    requestTranscript(msg.timestamps, sendResponse);
    return true;
  });
})();
