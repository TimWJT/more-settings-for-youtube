'use strict';

// Every setting, grouped into tabs and cards.
// switches: [key, label, hint, needsReload]  ·  checks: [key, label]
const TABS = [
  {
    id: 'transcript', label: 'Transcript',
    cards: [
      { wide: true, title: 'Copy this video', copy: true },
      {
        wide: true,
        switches: [['transcriptButton', 'Show Transcript button', 'Next to Subscribe. Alt+Shift+T works either way']],
        checks: [['includeTimestamps', 'Include timestamps'], ['includeHeader', 'Add title, channel and link']],
      },
    ],
  },
  {
    id: 'playback', label: 'Playback',
    cards: [
      {
        speed: true,
        checks: [
          ['doublePressPast2', 'Double-press Shift+. past 2×'],
          ['speedOverlay', 'Show speed and volume on video'],
          ['rememberSpeed', 'Remember my speed'],
        ],
      },
      {
        title: 'Keys',
        switches: [
          ['quietKeys', 'Quiet C and volume', 'C, ↑ ↓ and M don\'t pop up the progress bar'],
          ['wasdKeys', 'WASD like arrows', 'W S change volume, A D skip 5 seconds'],
          ['blockNumberSeek', 'Block 0–9', 'Number keys don\'t jump through the video'],
          ['blockVKey', 'Block V', 'V doesn\'t open the suggested videos grid'],
          ['fixShortcutDialog', 'Toggle shortcut list', 'Press Shift+/ again to close it'],
          ['edgeHideControls', 'Hide controls at the edge', 'Mouse at the far right: only small labels show. Hold Alt to see the bar'],
          ['edgePauseIcon', 'Show pause badge', 'Small ❚❚ in the corner, paused at the edge'],
        ],
      },
    ],
  },
  {
    id: 'player', label: 'Player',
    cards: [
      {
        title: 'Video',
        switches: [
          ['bigTheater', 'Enlarge theater', 'Video fills the window, nothing cut off'],
          ['resetTheater', 'Reset each video', 'New videos start in normal view'],
          ['hideWatermark', 'Hide channel logo', 'The Subscribe logo in the video\'s corner'],
          ['hideInfoCards', 'Hide info button', 'The (i) at the top right: "More from..."'],
          ['hideAutoplay', 'Hide autoplay switch', 'The on/off switch next to the CC button'],
          ['hideEndVideos', 'Hide videos at the end', 'The suggestions when a video finishes'],
        ],
      },
      {
        title: 'Fullscreen',
        switches: [
          ['hideFullscreenActions', 'Hide side buttons', 'Like, dislike, comment, share, more'],
          ['fsNoScroll', 'Block scrolling', 'No scrollbar, and the page below stays put'],
          ['fsHideMoreVideos', 'Hide more videos', 'Removes the video grid you get by scrolling down'],
        ],
      },
    ],
  },
  {
    id: 'cleanup', label: 'Clean up',
    cards: [
      { title: 'Video grid', perRow: true },
      {
        title: 'Top bar',
        switches: [
          ['hideCreate', 'Hide Create', ''],
          ['hideNotifications', 'Hide bell', 'Notifications'],
          ['hideVoiceSearch', 'Hide voice search', 'Removes the mic'],
        ],
      },
      {
        title: 'Shorts',
        switches: [
          ['hideShortsFeed', 'Hide in feeds', 'Home, subscriptions, channels, up next'],
          ['hideShortsSearch', 'Hide in search', 'Search results'],
        ],
      },
      {
        title: 'Sidebar',
        switches: [
          ['hideGuideShorts', 'Hide Shorts tab', ''],
          ['hideGuideYourChannel', 'Hide Your channel', ''],
          ['hideGuideYourVideos', 'Hide Your videos', ''],
          ['hideGuideDownloads', 'Hide Downloads', ''],
          ['hideGuideMore', 'Hide More from YouTube', 'The whole section'],
          ['openGuideExplore', 'Keep Explore open', 'All of it shows, no Show more / Show less'],
          ['hideGuidePlayables', 'Hide Playables', 'In Explore'],
          ['hideGuideMemberships', 'Hide Memberships', 'In Explore'],
          ['hideGuideReportHistory', 'Hide Report history', ''],
          ['hideGuideFooter', 'Hide bottom links', 'About, Press, Terms, © Google'],
        ],
      },
    ],
  },
  {
    id: 'performance', label: 'Speed-ups',
    cards: [
      {
        title: 'Lighter drawing',
        switches: [
          ['noBlur', 'Remove blur', 'Solid top bar, menus and player buttons'],
          ['noAnimations', 'Skip animations', 'Theater and page changes are instant'],
        ],
      },
      {
        title: 'Video',
        switches: [
          ['noAmbient', 'Remove ambient glow', 'Also turn Ambient mode off in the video\'s ⚙ menu for the full saving'],
        ],
      },
    ],
  },
];

const $ = (id) => document.getElementById(id);
const YT_ORIGINS = { origins: ['https://www.youtube.com/*'] };
let current = { ...YTT_DEFAULTS };
const confirmed = {};
const refresh = {};
const latest = {};
const failed = new Set();
async function save(obj) {
  const [key] = Object.keys(obj);
  latest[key] = obj;
  try {
    await browser.storage.local.set(obj);
    confirmed[key] = obj[key];
    if (latest[key] === obj) failed.delete(key);
  } catch {
    if (latest[key] !== obj) return;
    current[key] = confirmed[key];
    refresh[key]?.();
    if (key === 'includeTimestamps') refresh.timestampLabel?.();
    failed.add(key);
  }
  const error = $('save-error');
  error.textContent = failed.size ? 'A change couldn’t be saved. Please try again.' : '';
  error.hidden = !failed.size;
}

async function hasYouTubeAccess() {
  try {
    return await browser.permissions.contains(YT_ORIGINS);
  } catch {
    return true;
  }
}

function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  n.append(...kids.filter((k) => k != null));
  return n;
}

function bindInput(input, key) {
  refresh[key] = () => { input.checked = !!current[key]; };
  input.checked = !!current[key];
  input.addEventListener('change', () => { current[key] = input.checked; save({ [key]: input.checked }); });
  return input;
}

function switchRow([key, label, hint, reload]) {
  const input = bindInput(h('input', { type: 'checkbox', role: 'switch' }), key);
  return h('label', { class: 'row' },
    h('span', { class: 'switch' }, input, h('span', { 'aria-hidden': 'true' })),
    h('span', { class: 'label' },
      h('span', { class: 'name' }, label, reload ? h('span', { class: 'tag' }, 'reload') : null),
      hint ? h('small', {}, hint) : null));
}

function checkRow([key, label]) {
  const input = bindInput(h('input', { type: 'checkbox' }), key);
  return h('label', { class: 'check' }, input, h('span', { class: 'box', 'aria-hidden': 'true' }), h('span', {}, label));
}

// ---------- speed ----------
function speedBlock() {
  const out = h('output', { 'aria-live': 'polite' });
  const down = h('button', { type: 'button', 'aria-label': 'Lower max speed', onclick: () => bump(-1) }, '−');
  const up = h('button', { type: 'button', 'aria-label': 'Raise max speed', onclick: () => bump(1) }, '+');
  const render = () => {
    out.textContent = `${current.maxSpeed}×`;
    down.disabled = current.maxSpeed <= 1;
    up.disabled = current.maxSpeed >= 16;
  };
  function bump(dir) {
    current.maxSpeed = Math.min(16, Math.max(1, Math.round((current.maxSpeed + dir * 0.25) * 100) / 100));
    render();
    save({ maxSpeed: current.maxSpeed });
  }
  refresh.maxSpeed = render;
  render();

  const step = h('select', { id: 'speed-step' },
    ...[0.05, 0.1, 0.25, 0.5].map((v) => h('option', { value: String(v) }, `${v}×`)));
  step.value = String(current.speedStep);
  refresh.speedStep = () => { step.value = String(current.speedStep); };
  step.addEventListener('change', () => { current.speedStep = Number(step.value); save({ speedStep: current.speedStep }); });

  return h('div', { class: 'speed' },
    h('div', { class: 'speed-top' },
      h('span', { class: 'name' }, 'Max speed'),
      h('div', { class: 'stepper', role: 'group', 'aria-label': 'Max speed' }, down, out, up)),
    h('small', {}, 'Shift+. faster · Shift+, slower'),
    h('label', { class: 'step-field', for: 'speed-step' }, 'Step per press', step));
}

// ---------- videos per row ----------
// 0 = Default (YouTube decides), else 2-8.
function perRowBlock() {
  const out = h('output', { 'aria-live': 'polite' });
  const down = h('button', { type: 'button', 'aria-label': 'Fewer videos per row', onclick: () => bump(-1) }, '−');
  const up = h('button', { type: 'button', 'aria-label': 'More videos per row', onclick: () => bump(1) }, '+');
  const render = () => {
    out.textContent = current.videosPerRow ? String(current.videosPerRow) : 'Default';
    out.classList.toggle('word', !current.videosPerRow);
    down.disabled = !current.videosPerRow;
    up.disabled = current.videosPerRow >= 8;
  };
  function bump(dir) {
    const n = current.videosPerRow || 0;
    // Default → 4 on the first +, since YouTube usually shows 3; − from 2 goes back to Default.
    current.videosPerRow = dir > 0 ? (n ? Math.min(8, n + 1) : 4) : (n <= 2 ? 0 : n - 1);
    render();
    save({ videosPerRow: current.videosPerRow });
  }
  refresh.videosPerRow = render;
  render();
  return h('div', { class: 'speed' },
    h('div', { class: 'speed-top' },
      h('span', { class: 'name' }, 'Videos per row'),
      h('div', { class: 'stepper compact', role: 'group', 'aria-label': 'Videos per row' }, down, out, up)),
    h('small', {}, 'Home, Subscriptions and channels. Videos shrink to fit'));
}

// ---------- text size (under the videos in that grid) ----------
// Percent, 100 = Default (YouTube's size), 70-160 in steps of 10.
function textSizeBlock() {
  const out = h('output', { 'aria-live': 'polite' });
  const down = h('button', { type: 'button', 'aria-label': 'Smaller video text', onclick: () => bump(-1) }, '−');
  const up = h('button', { type: 'button', 'aria-label': 'Bigger video text', onclick: () => bump(1) }, '+');
  const render = () => {
    const p = current.videoTextSize;
    out.textContent = p === 100 ? 'Default' : `${p}%`;
    out.classList.toggle('word', p === 100);
    out.classList.toggle('pct', p !== 100);
    down.disabled = p <= 70;
    up.disabled = p >= 160;
  };
  function bump(dir) {
    current.videoTextSize = Math.min(160, Math.max(70, (current.videoTextSize || 100) + dir * 10));
    render();
    save({ videoTextSize: current.videoTextSize });
  }
  refresh.videoTextSize = render;
  render();
  return h('div', { class: 'speed' },
    h('div', { class: 'speed-top' },
      h('span', { class: 'name' }, 'Text size'),
      h('div', { class: 'stepper compact', role: 'group', 'aria-label': 'Video text size' }, down, out, up)),
    h('small', {}, 'Titles, channels and views under the videos'));
}

// ---------- copy ----------
function requestTranscript(tabId, timestamps) {
  return new Promise((resolve, reject) => {
    const port = browser.tabs.connect(tabId, { name: 'ytt-transcript' });
    const timer = setTimeout(() => {
      reject(new Error('Transcript took too long. Try again.'));
      port.disconnect();
    }, 31000);
    port.onDisconnect.addListener(() => {
      clearTimeout(timer);
      void browser.runtime.lastError;
      reject(new Error('Reload the YouTube tab once, then try again.'));
    });
    port.onMessage.addListener((res) => {
      clearTimeout(timer);
      resolve(res);
      port.disconnect();
    });
    port.postMessage({ timestamps });
  });
}

function copyBlock() {
  const main = h('button', { type: 'button', class: 'btn primary', onclick: () => copy(current.includeTimestamps) }, 'Copy transcript');
  const alt = h('button', { type: 'button', class: 'btn secondary', onclick: () => copy(!current.includeTimestamps) });
  const status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' }, 'Copies the video in this tab.');
  const label = () => { alt.textContent = current.includeTimestamps ? 'Without timestamps' : 'With timestamps'; };
  refresh.timestampLabel = label;
  label();
  browser.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch.includeTimestamps) return;
    current.includeTimestamps = ch.includeTimestamps.newValue ?? YTT_DEFAULTS.includeTimestamps;
    label();
  });

  async function copy(timestamps) {
    main.disabled = alt.disabled = true;
    status.classList.remove('error');
    status.textContent = 'Getting transcript…';
    try {
      if (!(await hasYouTubeAccess())) {
        throw new Error('Site access for youtube.com is off. Click "Grant access" above.');
      }
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url || !/^https:\/\/www\.youtube\.com\/(watch|shorts|live)/.test(tab.url)) {
        throw new Error('Open a YouTube video first.');
      }
      const res = await requestTranscript(tab.id, timestamps);
      if (!res?.ok) throw new Error(`Couldn't get the transcript: ${res?.error || 'no reply, try reloading the page'}.`);
      if (!current.enabled) return;
      if (res.partial) {
        status.classList.add('error');
        status.replaceChildren('Transcript may be incomplete. ', h('button', {
          type: 'button', class: 'btn secondary',
          onclick: () => { if (current.enabled) write(res); },
        }, 'Copy partial transcript'));
        return;
      }
      await write(res);
    } catch (err) {
      status.classList.add('error');
      status.textContent = err.message;
    } finally {
      main.disabled = alt.disabled = false;
    }
  }

  async function write(res) {
    try {
      status.textContent = 'Copying…';
      try {
        await navigator.clipboard.writeText(res.text);
      } catch {
        const prev = document.activeElement;
        const ta = document.createElement('textarea');
        ta.value = res.text;
        ta.style.cssText = 'position:fixed;left:-9999px;top:0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        ta.remove();
        prev?.focus?.({ preventScroll: true });
        if (!ok) throw new Error('Clipboard was blocked, try again.');
      }
      status.textContent = `${res.partial ? 'Partial transcript copied' : 'Copied'} · ${res.words.toLocaleString()} words`;
    } catch (err) {
      status.classList.add('error');
      status.textContent = err.message;
    }
  }
  return h('div', {}, h('div', { class: 'buttons' }, main, alt), status);
}

function card(c) {
  return h('section', { class: 'card' + (c.wide ? ' wide' : '') },
    c.title ? h('h2', {}, c.title) : null,
    c.copy ? copyBlock() : null,
    c.speed ? speedBlock() : null,
    c.perRow ? perRowBlock() : null,
    c.perRow ? textSizeBlock() : null,
    ...(c.switches || []).map(switchRow),
    c.checks ? h('div', { class: 'checks' }, ...c.checks.map(checkRow)) : null);
}

// ---------- tabs ----------
function selectTab(id, focus = false) {
  for (const t of document.querySelectorAll('.tab')) {
    const on = t.dataset.id === id;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.dataset.id !== id;
  try { localStorage.setItem('yp-tab', id); } catch { /* ignore */ }
}

function render() {
  const tabs = $('tabs');
  const panels = $('panels');
  for (const tab of TABS) {
    tabs.append(h('button', {
      type: 'button', class: 'tab', role: 'tab', id: 'tab-' + tab.id, 'data-id': tab.id,
      'aria-controls': 'panel-' + tab.id, onclick: () => selectTab(tab.id),
    }, tab.label));
    panels.append(h('div', {
      class: 'panel', role: 'tabpanel', id: 'panel-' + tab.id, 'data-id': tab.id, 'aria-labelledby': 'tab-' + tab.id,
    }, ...tab.cards.map(card)));
  }
  tabs.addEventListener('keydown', (e) => {
    const ids = TABS.map((t) => t.id);
    const i = ids.indexOf(document.activeElement?.dataset?.id);
    if (i < 0) return;
    if (e.key === 'ArrowRight') selectTab(ids[(i + 1) % ids.length], true);
    else if (e.key === 'ArrowLeft') selectTab(ids[(i - 1 + ids.length) % ids.length], true);
    else if (e.key === 'Home') selectTab(ids[0], true);
    else if (e.key === 'End') selectTab(ids[ids.length - 1], true);
    else return;
    e.preventDefault();
  });
  let start = null;
  try { start = localStorage.getItem('yp-tab'); } catch { /* ignore */ }
  selectTab(TABS.some((t) => t.id === start) ? start : TABS[0].id);
}

// ---------- power button (whole add-on on/off) ----------
// Every feature, voice search included (page.js puts the speech APIs back and drops the hide rule),
// switches on and off on open pages straight away, so there's never a reload to ask for.
function setupPower() {
  const show = (on) => {
    $('power').setAttribute('aria-checked', String(on));
    $('power').title = on ? 'Turn everything off' : 'Turn everything on';
    document.body.classList.toggle('off', !on);
    $('rest').inert = !on;
    $('off-msg').textContent = on ? '' : 'Off. Nothing is changed on YouTube.';
    $('off-bar').hidden = on;
  };
  show(current.enabled !== false);
  refresh.enabled = () => show(current.enabled !== false);
  $('power').addEventListener('click', () => {
    current.enabled = current.enabled === false;
    show(current.enabled);
    save({ enabled: current.enabled });
  });
}

// ---------- host permission check (Firefox MV3 lets users revoke site access) ----------
let permBar = null;
async function setupPermissions() {
  if (await hasYouTubeAccess()) return;
  const btn = h('button', {
    type: 'button', class: 'btn primary',
    onclick: () => {
      // Call permissions.request directly inside the click handler (Firefox user-gesture rule).
      Promise.resolve(browser.permissions.request(YT_ORIGINS)).then((granted) => {
        if (granted) { permBar?.remove(); permBar = null; }
      }).catch(() => {});
    },
  }, 'Grant access');
  permBar = h('div', { class: 'perm-bar', role: 'alert' },
    h('span', {}, 'Site access for youtube.com is off. Grant access so settings and transcript copy work.'),
    btn);
  $('off-bar').before(permBar);
}

// A YouTube tab that was open before the add-on was installed or updated has no working copy of it in Chrome (Chrome
// doesn't add scripts to open tabs), so switches and the copy key do nothing there until it's reloaded. Say so.
async function checkTabConnected() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  if (!tab?.id || !/^https:\/\/www\.youtube\.com\//.test(tab.url || '') || tab.status !== 'complete') return;
  const ok = await browser.tabs.sendMessage(tab.id, { type: 'ping' }).then((r) => r === true, () => false);
  if (ok || permBar) return;
  const bar = h('div', { class: 'perm-bar', role: 'alert' },
    h('span', {}, 'This YouTube tab was open before the add-on loaded. Reload it to use the add-on here.'),
    h('button', { type: 'button', class: 'btn primary', onclick: () => { browser.tabs.reload(tab.id); window.close(); } },
      'Reload tab'));
  $('off-bar').before(bar);
}

// The copy shortcut differs per browser (Chrome can't use Alt+Shift+T) and can be changed, so show the real one.
async function showShortcut() {
  const hint = [...document.querySelectorAll('small')].find((el) => el.textContent.includes('Alt+Shift+T'));
  if (!hint) return;
  try {
    const cmd = (await browser.commands.getAll()).find((c) => c.name === 'copy-transcript');
    if (!cmd) return;
    hint.textContent = cmd.shortcut
      ? `Next to Subscribe. ${cmd.shortcut} works either way`
      : "Next to Subscribe. Pick a copy key in the browser's shortcut settings";
  } catch { /* keep the default text */ }
}

browser.storage.local.get(YTT_DEFAULTS).catch(() => ({ ...YTT_DEFAULTS })).then((s) => {
  current = s;
  Object.assign(confirmed, s);
  render();
  setupPermissions().then(checkTabConnected);
  setupPower();
  showShortcut();
});
