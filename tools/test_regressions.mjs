// Offline, deterministic tests of the production helpers. Run with node tools/test_regressions.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

const source = name => readFileSync(new URL('../' + name + '.js', import.meta.url), 'utf8');
const page = source('page');
function section(start, end, code = page) {
  const i = code.indexOf(start), j = code.indexOf(end, i + 1);
  assert.ok(i >= 0 && j > i, start);
  return code.slice(i, j);
}

{
  // The current setting wins if storage changes while the initial read is pending.
  let change, resolve, connected, last, cancelled;
  const document = new EventTarget();
  document.addEventListener('ytt:settings', e => { last = JSON.parse(e.detail); });
  document.addEventListener('ytt:cancel-transcript', e => { cancelled = JSON.parse(e.detail); });
  const browser = {
    storage: { local: { get: () => new Promise(r => { resolve = r; }) }, onChanged: { addListener: f => { change = f; } } },
    runtime: { onMessage: { addListener() {} }, onConnect: { addListener: f => { connected = f; } } },
  };
  vm.runInNewContext(source('content'), {
    browser, document, window: new EventTarget(), crypto: { randomUUID }, CustomEvent, setTimeout, clearTimeout,
    YTT_DEFAULTS: { enabled: true, speedStep: 0.25 },
  });
  change({ enabled: { newValue: false }, speedStep: { newValue: 0.5 } }, 'local');
  resolve({ enabled: true, speedStep: 0.25 });
  await new Promise(setImmediate);
  assert.deepEqual(last, { enabled: false, speedStep: 0.5 });
  change({ enabled: { newValue: true } }, 'local');
  let message, disconnect;
  connected({ name: 'ytt-transcript', onMessage: { addListener: f => { message = f; } },
    onDisconnect: { addListener: f => { disconnect = f; } } });
  message({ timestamps: true });
  disconnect();
  assert.ok(cancelled.id);
  console.log('PASS early preference changes and popup disconnect');
}

{
  const error = {};
  let rendered;
  const context = { YTT_DEFAULTS: { enabled: true }, $: () => error,
    browser: { storage: { local: { set: async () => { throw Error('quota'); } } } } };
  vm.runInNewContext(section('let current =', 'async function hasYouTubeAccess', source('popup')) +
    'Object.assign(confirmed, current); refresh.enabled = () => record(current.enabled); current.enabled = false;',
    Object.assign(context, { record: v => { rendered = v; } }));
  await context.save({enabled:false});
  assert.equal(rendered, true);
  assert.equal(error.hidden, false);
  context.browser.storage.local.set = async () => {};
  await context.save({enabled:false});
  assert.equal(error.hidden, true);
  console.log('PASS failed power write restores state and successful retry clears alert');
}

{
  let reads = 0, invalidate, rerender, stops = 0;
  const makeTile = () => {
    let order = '';
    return { localName:'ytd-rich-item-renderer', checkVisibility: () => true,
      style:{ get order(){ reads++; return order; }, set order(v){ order = v; } } };
  };
  const children = Array.from({length:1000}, makeTile);
  const box = { isConnected:true, children, checkVisibility: () => true };
  const context = {
    document:{ getElementsByTagName: () => [{querySelector: () => box}] },
    S:{hideShortsFeed:false}, perRowN:4, requestAnimationFrame:f => { rerender = f; return 1; },
    MutationObserver:class { constructor(f) { invalidate = f; } observe() {} disconnect() { stops++; } },
    ResizeObserver:class { observe() {} disconnect() { stops++; } },
  };
  vm.runInNewContext(section('const orderedGrids', '// Ambient mode:'), context);
  context.orderGrid();
  assert.equal(reads, 1000);
  reads = 0;
  for (let i=0; i<600; ++i) context.orderGrid();
  assert.equal(reads, 0);
  children[3] = makeTile();
  invalidate(); rerender();
  assert.equal(children[3].style.order, '6');
  context.perRowN = 0;
  context.orderGrid();
  assert.equal(stops, 2);
  assert.equal(children[3].style.order, '');
  console.log('PASS 0 idle order reads across 600 unchanged grid checks, replacement and cleanup');
}

{
  let step = 0, id = 'fixture', panelHeight = 1e6;
  const scroller = { scrollTop: 42, clientHeight: 100, isConnected: true, get scrollHeight(){ return panelHeight; } };
  const panel = {
    querySelector: s => s.includes('aria-busy') ? null : {parentElement:scroller},
    isConnected: true,
    querySelectorAll: () => [step, step+1].map(i => ({
      querySelector: sel => ({textContent:sel.includes('timestamp') ? String(i) : 'line '+i}),
    })),
  };
  const context = { getComputedStyle:()=>({overflowY:'auto'}), performance:{now:()=>step*120},
    sleep:async()=>{ step++; }, videoId:()=>id, S:{enabled:true} };
  vm.runInNewContext(section('function parseTs', 'const PANEL ='), context);
  const scrape = () => context.scrapePanel(panel, 'fixture', new AbortController().signal, 28000);
  assert.equal((await scrape()).partial, true);
  assert.equal(scroller.scrollTop,42);
  panelHeight = 100;
  step = 0;
  context.sleep = async()=>{ step = Math.min(5, step+1); };
  assert.equal((await scrape()).partial, false);
  context.sleep = async()=>{ id = 'changed'; };
  await assert.rejects(scrape(), /video changed/);
  assert.equal(scroller.scrollTop,42);
  console.log('PASS partial at scroll cap, completed list, navigation and scroll restoration');
}

{
  const document = new EventTarget();
  const cache = new Map();
  let attempt = 0, cancelled = 0;
  const context = { AbortController, performance, document, window:new EventTarget(), cache, setTimeout, clearTimeout,
    checkRequest: (_, signal) => signal.throwIfAborted(), viaPlayerCaptionRequest:async()=>{throw Error();},
    viaCaptions:async()=>{throw Error();}, viaPanel:async()=>({partial:true, segs:[]}),
    viaInnertube:(_, signal) => {
      if (++attempt === 1) return new Promise((_, reject) => signal.addEventListener('abort', () => {
        cancelled++; reject(signal.reason);
      }));
      if (attempt === 2) throw Error();
      return [{text:'ready'}];
    } };
  vm.runInNewContext(section('const inflight =', '// ---------- transcript: formatting'),context);
  const get = name => context.getSegments('fixture',name);
  const cancel = id => document.dispatchEvent(new CustomEvent('ytt:cancel-transcript',{detail:JSON.stringify({id})}));
  const first = get('a');
  assert.equal(first, get('b'));
  cancel('a');
  assert.equal(cancelled,0);
  cancel('b');
  assert.equal(cancelled,1);
  const retry = get('c');
  await assert.rejects(first,/popup closed/);
  assert.equal((await retry).partial,true);
  assert.equal(cache.size,0);
  assert.equal((await get('d')).partial,false);
  assert.equal(cache.size,1);
  console.log('PASS shared stalled request aborts only on last disconnect, fresh retry, complete-only cache');
}

{
  // Fast-forward the real per-method and overall timeout callbacks instead of sleeping for 28s.
  const timers = new Map();
  let aborted = 0;
  const stalled = (_, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => {
    aborted++; reject(signal.reason);
  }));
  const context = { AbortController, performance, document:new EventTarget(), window:new EventTarget(),
    cache:new Map(), setTimeout(fn, ms) { timers.set(ms,fn); return ms; }, clearTimeout: id => timers.delete(id),
    checkRequest: (_, signal) => signal.throwIfAborted(), viaInnertube:stalled, viaPlayerCaptionRequest:stalled,
    viaCaptions:stalled, viaPanel:stalled };
  vm.runInNewContext(section('const inflight =', '// ---------- transcript: formatting'), context);
  const pending = context.getSegments('fixture', 'popup');
  timers.get(7000)();
  await new Promise(setImmediate);
  assert.equal(aborted,1);
  timers.get(28000)();
  await assert.rejects(pending,/timed out/);
  assert.equal(aborted,2);
  assert.equal(timers.size,0);
  console.log('PASS bounded fetch fallback and overall deadline');
}
