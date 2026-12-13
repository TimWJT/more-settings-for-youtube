// More Settings for YouTube - runs in YouTube's own page world so it can use the player API and ytcfg.
// Talks to content.js (which owns storage and the clipboard permission) through DOM events.
(() => {
  'use strict';
  if (window.__yttLoaded) return;
  window.__yttLoaded = true;

  const S = {
    enabled: true,
    maxSpeed: 2.5, speedStep: 0.25, speedOverlay: true, rememberSpeed: true, lastSpeed: 1, doublePressPast2: false, quietKeys: true, wasdKeys: true,
    blockNumberSeek: true, fixShortcutDialog: true, edgeHideControls: true, edgePauseIcon: false, fsNoScroll: true, fsHideMoreVideos: true, hideEndVideos: false, blockVKey: true,
    transcriptButton: true, includeTimestamps: true, includeHeader: true,
    bigTheater: true, resetTheater: true, hideFullscreenActions: true, hideWatermark: true, hideInfoCards: true, hideAutoplay: true, hideShortsFeed: false, hideShortsSearch: false, videosPerRow: 0, videoTextSize: 100,
    hideCreate: true, hideNotifications: true, hideVoiceSearch: true, noBlur: true, noAnimations: true, noAmbient: true,
    hideGuideShorts: true, hideGuideYourChannel: true, hideGuideYourVideos: true, hideGuideDownloads: true, hideGuideMore: true,
    hideGuideReportHistory: true, hideGuidePlayables: true, hideGuideMemberships: true, hideGuideFooter: true, openGuideExplore: true,
  };

  // Last-known settings, saved by this script, so everything applies before YouTube draws.
  // Only known keys of the right type are taken, so this cache is just an early hint (the stored settings follow).
  const knownOnly = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {})
    .filter(([k, v]) => Object.hasOwn(S, k) && typeof v === typeof S[k]));
  try { Object.assign(S, knownOnly(JSON.parse(localStorage.getItem('ytp-settings') || '{}'))); } catch { /* ignore */ }

  // Voice search: remove the browser speech APIs before YouTube's code checks for them.
  // Kept so they can be put back when the setting (or the whole add-on) is turned off.
  const speechApis = ['SpeechRecognition', 'webkitSpeechRecognition']
    .map((k) => [k, Object.getOwnPropertyDescriptor(window, k)])
    .filter(([, d]) => d);
  function setVoiceSearch(off) {
    for (const [k, desc] of speechApis) {
      try {
        if (off) Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true });
        else Object.defineProperty(window, k, desc);
      } catch { /* ignore */ }
    }
  }
  if (S.enabled !== false && S.hideVoiceSearch) setVoiceSearch(true);

  // No animations: YouTube skips all its page/theater view transitions when the browser
  // doesn't offer them, so hide the feature before YouTube's code checks.
  // Kept so it can be put back without a reload when the setting (or the whole add-on) is turned off.
  const viewTransition = Object.getOwnPropertyDescriptor(Document.prototype, 'startViewTransition');
  function setAnimations(off) {
    if (!viewTransition) return;
    try {
      if (off) {
        try {
          if (!delete Document.prototype.startViewTransition) {
            Object.defineProperty(Document.prototype, 'startViewTransition', { value: undefined, configurable: true, writable: true });
          }
        } catch {
          Object.defineProperty(Document.prototype, 'startViewTransition', { value: undefined, configurable: true, writable: true });
        }
      } else {
        Object.defineProperty(Document.prototype, 'startViewTransition', viewTransition);
      }
    } catch { /* ignore */ }
  }
  if (S.enabled !== false && S.noAnimations) setAnimations(true);

  // ---------- helpers ----------
  const emit = (name, detail) =>
    document.dispatchEvent(new CustomEvent('ytt:' + name, { detail: JSON.stringify(detail ?? null) }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const round2 = (x) => Math.round(x * 100) / 100;
  const cfg = (k) => window.ytcfg?.get?.(k) ?? window.ytcfg?.data_?.[k];

  // Build DOM without innerHTML (YouTube enforces Trusted Types).
  function el(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    n.append(...kids);
    return n;
  }

  function svgIcon(d) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', '18');
    s.setAttribute('height', '18');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    for (const part of d.split('|')) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', part);
      s.appendChild(p);
    }
    return s;
  }
  const ICON_COPY = 'M8 8h11v13H8z|M16 8V3H5v13h3';

  function isTyping(e) {
    const t = e.composedPath?.()[0] || e.target;
    if (!t || !t.tagName) return false;
    if (t.isContentEditable) return true;
    return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
  }

  function videoId(href = location.href) {
    const u = new URL(href, location.origin);
    if (u.pathname === '/watch') return u.searchParams.get('v');
    const m = u.pathname.match(/^\/(?:shorts|live)\/([\w-]{11})/);
    return m ? m[1] : null;
  }
  // The normal video page: /watch?v=..., or /live/<id> (a live stream's own address, same page layout).
  const isWatchPage = () => location.pathname === '/watch' || /^\/live\/[\w-]{11}/.test(location.pathname);

  function getVideo() {
    if (location.pathname.startsWith('/shorts')) {
      const v = document.querySelector('ytd-reel-video-renderer[is-active] video, #shorts-player video');
      if (v) return v;
      return [...document.querySelectorAll('video')].find((x) => !x.paused) || null;
    }
    return document.querySelector('#movie_player video.html5-main-video') ||
      document.querySelector('video.html5-main-video');
  }

  // Ask content.js to do something and wait for its reply.
  let reqSeq = 0;
  function request(name, payload, timeout = 5000) {
    return new Promise((resolve) => {
      const id = 'p' + ++reqSeq;
      let t;
      const onReply = (e) => {
        let d; try { d = JSON.parse(e.detail); } catch { return; }
        if (d?.id !== id) return;
        clearTimeout(t);
        document.removeEventListener('ytt:' + name + '-result', onReply);
        resolve(d);
      };
      document.addEventListener('ytt:' + name + '-result', onReply);
      emit(name, { ...payload, id });
      t = setTimeout(() => { document.removeEventListener('ytt:' + name + '-result', onReply); resolve({ ok: false }); }, timeout);
    });
  }

  // ---------- styles ----------
  const css = `
.ytt-osd{position:absolute;top:12%;left:50%;transform:translateX(-50%);z-index:70;padding:8px 18px;border-radius:10px;
  background:rgba(0,0,0,.7);color:#fff;font:500 22px/1.2 Roboto,Arial,sans-serif;font-variant-numeric:tabular-nums;
  pointer-events:none;opacity:0;transition:opacity .3s ease-out}
.ytt-osd.show{opacity:1;transition:none}
#ytt-bar{display:flex;flex:0 0 auto;align-items:center;margin-left:8px;white-space:nowrap}
/* Own colours (YouTube's CSS variables aren't reliable). html[dark] is YouTube's dark-theme flag. */
#ytt-bar{--ytt-bg:rgba(0,0,0,.05);--ytt-bg-hover:rgba(0,0,0,.1);--ytt-text:#0f0f0f;}
html[dark] #ytt-bar{--ytt-bg:rgba(255,255,255,.1);--ytt-bg-hover:rgba(255,255,255,.2);--ytt-text:#f1f1f1;}
#ytt-bar .ytt-btn{height:36px;padding:0 16px;margin:0;border:0;border-radius:18px;white-space:nowrap;background:var(--ytt-bg);
  color:var(--ytt-text);font:500 14px Roboto,Arial,sans-serif;cursor:pointer;display:inline-flex;align-items:center;gap:6px;
  visibility:visible;opacity:1}
#ytt-bar .ytt-btn:hover{background:var(--ytt-bg-hover)}
#ytt-bar .ytt-btn:focus-visible{outline:2px solid #3ea6ff;outline-offset:2px}
#ytt-bar .ytt-btn[aria-busy="true"]{opacity:.65;cursor:progress}
.ytt-toast{position:fixed;left:50%;bottom:32px;transform:translate(-50%,8px);z-index:99999;padding:12px 20px;border-radius:8px;
  background:#262626;color:#f1f1f1;font:400 14px Roboto,Arial,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);
  opacity:0;transition:opacity .2s,transform .2s;pointer-events:none;max-width:min(560px,90vw)}
.ytt-toast.show{opacity:1;transform:translate(-50%,0);pointer-events:auto}
.ytt-toast .ytt-btn{font:inherit;border:0;padding:6px 12px;border-radius:16px;background:#8dd28d;color:#161616;cursor:pointer}
@media (prefers-reduced-motion:reduce){.ytt-toast,.ytt-osd{transition:none}}

/* Mouse parked at the far right edge: nothing pops up over the video when you press a key.
   Control bar and title, the play/pause icon in the middle and the seek arrows (YouTube's seek UI forces
   the control bar on). The keys still work. The small labels for speed, volume and captions still show
   (YouTube's volume % and this add-on's label), since those are what you want to see. */
html.ytt-edge .html5-video-player :is(.ytp-chrome-bottom,.ytp-chrome-top,.ytp-gradient-bottom,.ytp-gradient-top,
  .ytp-bezel,.ytp-unified-seek-wrapper,.ytp-doubletap-ui-legacy,.ytp-fullscreen-metadata,.ytp-title-expanded-overlay){
  opacity:0 !important;visibility:hidden !important;transition:none !important;animation:none !important}
.ytt-pause-badge{display:none;position:absolute;left:12px;bottom:12px;z-index:70;padding:4px 7px;border-radius:6px;
  background:rgba(0,0,0,.55);color:#fff;font:700 11px/1 Roboto,Arial,sans-serif;letter-spacing:-1px;pointer-events:none}
html.ytt-edge .ytt-pause-badge.on{display:block}
/* Holding Alt at the edge shows the control bar (and its shadow) until Alt is let go, even if YouTube had hidden it. */
html.ytt-edge.ytt-peek .html5-video-player :is(.ytp-chrome-bottom,.ytp-gradient-bottom){
  opacity:1 !important;visibility:visible !important;display:block !important}
/* ...and captions stay where they sit when the bar is hidden, instead of jumping up for the invisible bar. */
html.ytt-edge .html5-video-player .caption-window.ytp-caption-window-bottom{margin-bottom:0 !important;transition:none !important}
html.ytt-edge .html5-video-player .caption-window.ytp-caption-window-top{margin-top:0 !important;transition:none !important}
/* Fullscreen: the exit-fullscreen button reaches into the bottom-right corner of the screen, so throwing the
   mouse into the corner lands on it (hover, tooltip and click are YouTube's own). The invisible extension only
   goes right and down, where nothing else sits. Its parents mustn't clip it. */
html.ytt-fs .html5-video-player :is(.ytp-chrome-bottom,.ytp-chrome-controls,.ytp-right-controls){overflow:visible !important}
html.ytt-fs .html5-video-player .ytp-fullscreen-button{position:relative}
html.ytt-fs .html5-video-player .ytp-fullscreen-button::after{content:"";position:absolute;left:0;top:0;right:-300px;bottom:-300px}

/* Fullscreen: no page scrolling or scrollbar, and no "more videos" grid. */
html.ytt-fs.ytt-fs-noscroll,html.ytt-fs.ytt-fs-noscroll body,html.ytt-fs.ytt-fs-noscroll ytd-app{
  overflow:hidden !important;scrollbar-width:none !important}
/* The same grid holds the suggestions shown when a video ends (player gets .ended-mode), in any view.
   "No more videos" is a fullscreen setting, so outside fullscreen the grid (e.g. opened with V) is left alone. */
html.ytt-fs.ytt-fs-nomore .html5-video-player:not(.ended-mode) :is(.ytp-fullscreen-grid,.ytp-fullscreen-grid-expand-button,.ytp-fullscreen-grid-hover-overlay),
html.ytt-end-hide .html5-video-player.ended-mode :is(.ytp-fullscreen-grid,.ytp-fullscreen-grid-expand-button,.ytp-fullscreen-grid-hover-overlay){
  display:none !important}

/* Fullscreen: hide the like / dislike / comment / share / more column on the right. */
html.ytt-hide-fs-actions .ytp-fullscreen-quick-actions{display:none !important}

/* Channel watermark: the logo in the video's bottom-right corner that turns into a Subscribe button. */
html.ytt-hide-watermark .html5-video-player .iv-branding{display:none !important}

/* Autoplay: the on/off switch next to the CC button. */
html.ytt-hide-autoplay .html5-video-player :is(.ytp-autonav-toggle,.ytp-autonav-toggle-button-container,[data-tooltip-target-id="ytp-autonav-toggle-button"]){display:none !important}

/* Info cards: the (i) button at the top right of the video and its "More from..." teaser. */
html.ytt-hide-cards .html5-video-player :is(.ytp-cards-button,.ytp-cards-teaser,.ytp-cards-teaser-box){display:none !important}

/* Header buttons */
html.ytt-hide-create ytd-masthead #buttons > :is(ytd-button-renderer,ytd-topbar-menu-button-renderer)[ytt-role="create"],
html.ytt-hide-create ytd-masthead #buttons > ytd-button-renderer:has(button[aria-label="Create" i]),
html.ytt-hide-create ytd-masthead button[aria-label="Create" i]{display:none !important}
html.ytt-hide-notif ytd-masthead ytd-notification-topbar-button-renderer{display:none !important}
html.ytt-hide-voice ytd-masthead #voice-search-button{display:none !important}

/* Sidebar: Shorts tab, Your channel, Your videos, Downloads, and the whole "More from YouTube" section.
   Matches links by address or icon where YouTube has one (works in any language), else by English title. */
html.ytt-g-shorts ytd-guide-entry-renderer:is([ytt-icon^="TAB_SHORTS"],:has(> a#endpoint[title="Shorts"])),
html.ytt-g-shorts ytd-mini-guide-entry-renderer:is([ytt-icon^="TAB_SHORTS"],[aria-label="Shorts"],:has(> a[href="/shorts/"])),
html.ytt-g-channel ytd-guide-entry-renderer:is([ytt-icon="ACCOUNT_BOX"],[ytt-icon="MY_CHANNEL"],:has(> a#endpoint[title="Your channel" i])),
html.ytt-g-videos ytd-guide-entry-renderer:has(> a#endpoint:is([title="Your videos"],[href^="https://studio.youtube.com/channel/"])),
html.ytt-g-downloads ytd-guide-entry-renderer:has(> a#endpoint:is([title="Downloads"],[href="/feed/downloads"])),
html.ytt-g-downloads ytd-mini-guide-entry-renderer:is([aria-label="Downloads"],:has(> a[href="/feed/downloads"])),
html.ytt-g-more #sections > ytd-guide-section-renderer:has(> #items a[href*="music.youtube.com"], > #items a[href*="youtubekids.com"]),
html.ytt-g-report ytd-guide-entry-renderer:has(> a#endpoint:is([title="Report history"],[href^="/reporthistory"])),
html.ytt-g-playables ytd-guide-entry-renderer:has(> a#endpoint:is([title="Playables"],[href^="/playables"])),
html.ytt-g-members ytd-guide-entry-renderer:has(> a#endpoint:is([title="Memberships"],[href^="/paid_memberships"])),
html.ytt-g-footer ytd-guide-renderer #footer{display:none !important}

/* Explore always open: show its hidden items and drop the Show more / Show less rows.
   Only the Explore section (found by its Gaming / Podcasts links), not Subscriptions. */
html.ytt-g-explore ytd-guide-section-renderer:has(a[href="/gaming"], a[href^="/podcasts"]) ytd-guide-collapsible-entry-renderer :is(#expanded, #expandable-items){display:block !important}
html.ytt-g-explore ytd-guide-section-renderer:has(a[href="/gaming"], a[href^="/podcasts"]) ytd-guide-collapsible-entry-renderer :is(#expander-item, #collapser-item){display:none !important}

/* Big theater: player fills the browser window under YouTube's header, video kept whole (letterboxed). */
html.ytt-big-theater ytd-watch-flexy[theater] #full-bleed-container,
html.ytt-big-theater ytd-watch-flexy[full-bleed-player] #full-bleed-container{
  height:calc(100vh - var(--ytd-masthead-height,56px)) !important;
  max-height:none !important;min-height:0 !important}
`;
  // Hide Shorts uses :has(), which costs style work on every page change, so it's only
  // added to the page while the setting is on.
  // Shorts are hidden separately in feeds (home, subscriptions, channels, "up next") and in search.
  // Each list is scoped to its page so the browser only checks those parts.
  const shortsFeedCss = `
ytd-browse :is(ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts]),
ytd-browse ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts], ytm-shorts-lockup-view-model),
ytd-browse grid-shelf-view-model:has(ytm-shorts-lockup-view-model),
ytd-browse :is(ytd-rich-item-renderer,ytd-grid-video-renderer):has(a[href^="/shorts/"]),
ytd-watch-next-secondary-results-renderer ytd-reel-shelf-renderer,
ytd-watch-next-secondary-results-renderer :is(ytd-compact-video-renderer,yt-lockup-view-model):has(a[href^="/shorts/"]){display:none !important}`;
  const shortsSearchCss = `
ytd-search ytd-reel-shelf-renderer,
ytd-search grid-shelf-view-model:has(ytm-shorts-lockup-view-model, a[href^="/shorts/"]),
ytd-search ytd-video-renderer:has(a[href^="/shorts/"]){display:none !important}`;
  // YouTube's own promos in the feed ("Get Chrome", YouTube Premium and similar banners). Always hidden
  // while the add-on is on (Tim's call, 2026-12-03): they're ads, and with "videos per row" set they
  // squash into a narrow column and leave a half-empty row above them. Hiding the whole section lets
  // the videos on both sides join up into full rows. The :has() only checks the few section elements.
  const promoCss = `
ytd-rich-grid-renderer>#contents>ytd-rich-section-renderer:has(:is(ytd-statement-banner-renderer,ytd-banner-promo-renderer,ytd-brand-video-singleton-renderer)),
ytd-statement-banner-renderer,ytd-banner-promo-renderer,ytd-brand-video-singleton-renderer,
.ytp-variable-speed-panel-premium-upsell-icon,.ytp-variable-speed-panel-premium-badge{display:none !important}`;
  // No blur: YouTube's frosted glass re-blurs what's behind it every frame. YouTube has its own
  // switch (--yt-frosted-glass-backdrop-filter-override) for most of it; the rest are listed by name
  // (taken from YouTube's stylesheets). Backgrounds are made solid so text stays readable.
  const BLUR_SELECTORS = `.ytSpecButtonShapeNextOverlay.ytSpecButtonShapeNextTonal.ytSpecButtonShapeNextEnableBackdropFilterExperiment,
.ytSpecButtonShapeNextOverlayDark.ytSpecButtonShapeNextTonal.ytSpecButtonShapeNextEnableBackdropFilterExperiment,
.ytTooltipContainerPlayerTooltipContentBlurred,
.ytBadgeShapeThumbnailBadgeRedesign,
.ytdFeedCustomizationFormViewModelHost:after,
.ytAiSearchInputViewModelScrim,
.ytChannelAttributionViewModelHost,
.ytwGoalProgressBarHost,
.ytwVideoDisplayBillboardLayoutRendererControls .ytSpecButtonShapeNextHost.ytSpecButtonShapeNextOverlay.ytSpecButtonShapeNextTonal,
.ytwVideoDisplayBillboardLayoutRendererMenu,
.ytdReelVideoRendererPipBlurFilter,
.ytSheetViewModelContextual,
.ytInlinePlayerControlsTopRightControlsRedesign .ytInlinePlayerControlsTopRightControlsCircleButton,
ytd-multi-page-menu-renderer,
ytd-menu-popup-renderer,
ytd-reel-video-renderer[is-shorts-pip-active] .pip-blur-filter.ytd-reel-video-renderer,
ytd-engagement-panel-section-list-renderer[dropdown],
ytd-masthead[frosted-glass-mode=without-chipbar] #background.ytd-masthead,
#frosted-glass.with-chipbar.ytd-app,
.ytAvatarSubscribeShapeOverlay.ytAvatarSubscribeShapeTonal.ytAvatarSubscribeShapeEnableBackdropFilter,
.ytAvatarSubscribeShapeOverlayDark.ytAvatarSubscribeShapeTonal.ytAvatarSubscribeShapeEnableBackdropFilter,
.ytPlayerOverlayVideoDetailsRendererFrostedGlass,
.ytp-delhi-modern-with-luminosity.ytp-delhi-modern .ytp-chrome-controls .ytp-next-button:not(.ytp-miniplayer-button-container>*),
.ytp-delhi-modern-with-difference.ytp-delhi-modern .ytp-chrome-controls .ytp-next-button:not(.ytp-miniplayer-button-container>*),
.ytp-delhi-modern-with-exclusion.ytp-delhi-modern .ytp-chrome-controls .ytp-next-button:not(.ytp-miniplayer-button-container>*),
.ytp-delhi-modern-with-luminosity.ytp-delhi-modern .ytp-prev-button:not(.ytp-miniplayer-button-container>*),
.ytp-delhi-modern-with-difference.ytp-delhi-modern .ytp-prev-button:not(.ytp-miniplayer-button-container>*),
.ytp-delhi-modern-with-exclusion.ytp-delhi-modern .ytp-prev-button:not(.ytp-miniplayer-button-container>*),
.ytp-delhi-modern-with-luminosity.ytp-delhi-modern .ytp-chrome-controls .ytp-play-button,
.ytp-delhi-modern-with-difference.ytp-delhi-modern .ytp-chrome-controls .ytp-play-button,
.ytp-delhi-modern-with-exclusion.ytp-delhi-modern .ytp-chrome-controls .ytp-play-button,
.ytp-suggested-action.ytp-suggested-action-badge,
.ytp-featured-product.ytp-suggested-action-badge,
.ytp-delhi-modern-with-luminosity.ytp-delhi-modern .ytp-time-wrapper:not(.ytp-miniplayer-ui *),
.ytp-delhi-modern-with-difference.ytp-delhi-modern .ytp-time-wrapper:not(.ytp-miniplayer-ui *),
.ytp-delhi-modern-with-exclusion.ytp-delhi-modern .ytp-time-wrapper:not(.ytp-miniplayer-ui *),
.ytp-delhi-modern-with-luminosity.ytp-delhi-modern .ytp-clip .ytp-clip-watch-full-video-button,
.ytp-delhi-modern-with-difference.ytp-delhi-modern .ytp-clip .ytp-clip-watch-full-video-button,
.ytp-delhi-modern-with-exclusion.ytp-delhi-modern .ytp-clip .ytp-clip-watch-full-video-button`;
  const noBlurCss = `
html{--yt-frosted-glass-backdrop-filter-override:none !important}
${BLUR_SELECTORS}{backdrop-filter:none !important;-webkit-backdrop-filter:none !important}
ytd-masthead #background,#frosted-glass.ytd-app{background:#fff !important}
html[dark] ytd-masthead #background,html[dark] #frosted-glass.ytd-app{background:#0f0f0f !important}
ytd-menu-popup-renderer,ytd-multi-page-menu-renderer{background:#fff !important}
html[dark] ytd-menu-popup-renderer,html[dark] ytd-multi-page-menu-renderer{background:#282828 !important}`;

  // No animations is handled at startup (view transitions switched off, see top). No page-wide
  // `* { transition-duration }` rule: it turns every style change on every element into a
  // transition, which made style work about 3x slower in testing.

  // Videos per row: YouTube's grid (Home, Subscriptions, channel tabs) sizes its cards from these
  // CSS variables, which its own code sets inline on the grid. !important wins over that. The cards'
  // insides are zoomed out a bit so titles and avatars shrink along with the thumbnails (the thumbnail
  // shrinks by 3/n, the text by its square root so it stays readable). Margins are evened out because
  // YouTube's "first column" flags don't match the forced count. Full-width sections (the Shorts shelf,
  // news, posts) are placed by YouTube for its own count, which cuts a row short; orderGrid() below
  // nudges each one down to the end of the row it was in.
  const perRowCss = (n) => `
ytd-rich-grid-renderer{--ytd-rich-grid-items-per-row:${n} !important;--ytd-rich-grid-item-min-width:0px !important;
  --ytd-rich-grid-item-max-width:none !important;--ytd-rich-grid-content-max-width:none !important}
ytd-rich-grid-renderer>#contents>ytd-rich-item-renderer[rendered-from-rich-grid]{
  margin-left:8px !important;margin-right:8px !important;width:calc(100% / ${n} - 16.01px) !important}
ytd-rich-grid-renderer>#contents>ytd-rich-item-renderer[rendered-from-rich-grid]>#content{zoom:${Math.min(1, Math.sqrt(3 / n)).toFixed(3)}}
ytd-rich-grid-renderer>#contents>*{order:999998}`;
  let perRowStyle = null;
  let perRowN = 0;
  function setPerRow(n) {
    n = S.enabled === false ? 0 : Math.round(Number(n) || 0);
    if (!(n >= 2 && n <= 8)) n = 0;
    if (n === perRowN) return;
    perRowN = n;
    if (!n) { perRowStyle?.remove(); perRowStyle = null; orderGrid(); return; }
    if (!perRowStyle) perRowStyle = addStyle('ytt-per-row', '');
    perRowStyle.textContent = perRowCss(n);
    orderGrid();
  }

  // Text size: zooms the text under each video in the grid (title, channel, views) and leaves the
  // thumbnail alone. Stacks on top of the per-row shrink above, so 120% with 6 per row is 120% of the
  // shrunk size. Old (ytd-rich-grid-media) and new (yt-lockup) card layouts, both class spellings.
  const textSizeCss = (pct) => `
ytd-rich-grid-renderer>#contents>ytd-rich-item-renderer :is(.ytLockupMetadataViewModelTextContainer,
  .yt-lockup-metadata-view-model__text-container,ytd-rich-grid-media #details #meta){zoom:${(pct / 100).toFixed(2)}}`;
  let textSizeStyle = null;
  let textSizePct = 100;
  function setTextSize(pct) {
    pct = S.enabled === false ? 100 : Math.round(Number(pct) || 100);
    if (!(pct >= 50 && pct <= 200)) pct = 100;
    if (pct === textSizePct) return;
    textSizePct = pct;
    if (pct === 100) { textSizeStyle?.remove(); textSizeStyle = null; return; }
    if (!textSizeStyle) textSizeStyle = addStyle('ytt-text-size', '');
    textSizeStyle.textContent = textSizeCss(pct);
  }

  // Keeps full-width sections (Shorts shelf, news, posts) close to where YouTube put them, but at the
  // end of a full row: a section with k visible videos before it moves down past the videos that
  // complete that row. The grid is a flex box, so this is just CSS `order` on its children, worked out
  // again only when the grid's children change. Videos hidden by this add-on (Hide Shorts) don't count.
  // With per-row off, the orders are cleared.
  // The timer only discovers new containers. Observe direct child changes, including same-size swaps.
  // Resize catches returning to a grid YouTube hid while the user was watching a video.
  const orderedGrids = new Map();
  const grids = document.getElementsByTagName('ytd-rich-grid-renderer');  // live list, no page-wide search
  let gridFrame = 0;
  function watchGrid(box) {
    const state = { dirty: true };
    const invalidate = () => {
      state.dirty = true;
      if (!gridFrame && !document.hidden && perRowN) {
        gridFrame = requestAnimationFrame(() => { gridFrame = 0; orderGrid(); });
      }
    };
    state.children = new MutationObserver(invalidate);
    state.children.observe(box, { childList: true });
    state.size = new ResizeObserver(invalidate);
    state.size.observe(box);
    orderedGrids.set(box, state);
  }
  function orderGrid(force = false) {
    const n = perRowN;
    if (n) for (const g of grids) {
      const box = g.querySelector(':scope>#contents');
      if (box && !orderedGrids.has(box)) watchGrid(box);
    }
    for (const [box, state] of orderedGrids) {
      if (!n || !box.isConnected) {
        state.children.disconnect();
        state.size.disconnect();
        if (!n) for (const el of box.children) if (el.style.order) el.style.order = '';
        orderedGrids.delete(box);
        continue;
      }
      if (!force && !state.dirty && state.columns === n && state.hideShorts === S.hideShortsFeed) continue;
      state.dirty = false;
      state.columns = n;
      state.hideShorts = S.hideShortsFeed;
      // A grid on a page you're not on (YouTube keeps Home in the background while you watch) has no
      // layout, so every video would look hidden. It's done when you're back.
      if (!box.checkVisibility()) continue;
      const kids = box.children;
      // All reads first, then all writes: reading after each write makes the browser redo the layout
      // once per video, which stalls on a long feed.
      const shown = Array.from(kids, (el) => el.localName === 'ytd-rich-item-renderer' && el.checkVisibility());
      let i = 0;
      for (let k = 0; k < kids.length; k++) {
        const el = kids[k];
        const tag = el.localName;
        let order = 2 * i;
        if (tag === 'ytd-rich-item-renderer') { if (shown[k]) i++; }
        else if (tag === 'ytd-rich-section-renderer') order = 2 * Math.ceil(i / n) * n - 1;
        else if (tag === 'ytd-continuation-item-renderer') order = 999999;
        order = String(order);
        if (el.style.order !== order) el.style.order = order;
      }
    }
  }

  // Ambient mode: the coloured glow drawn from the video behind the player.
  const noAmbientCss = `#cinematics,#cinematics-full-bleed-container,#cinematic-container{display:none !important}`;

  const addStyle = (id, text) => {
    const s = document.createElement('style');
    s.id = id;
    s.textContent = text;
    (document.head || document.documentElement).appendChild(s);
    return s;
  };
  addStyle('ytt-style', css);
  const optional = {};
  function toggleStyle(id, on, text) {
    if (on && !optional[id]) optional[id] = addStyle(id, text);
    else if (!on && optional[id]) { optional[id].remove(); delete optional[id]; }
  }

  // Explore always open: the CSS shows the hidden rows, but YouTube may only build them once
  // "Show more" is clicked, so click it (hidden) once if they aren't there yet. The sidebar
  // can load late, so try a few times.
  let exploreTimer;
  function openExplore(tries = 5) {
    clearTimeout(exploreTimer);
    if (!S.openGuideExplore) return;
    for (const sec of document.querySelectorAll('ytd-guide-section-renderer')) {
      if (!sec.querySelector('a[href="/gaming"], a[href^="/podcasts"]')) continue;
      const box = sec.querySelector('ytd-guide-collapsible-entry-renderer');
      if (box && !box.hasAttribute('expanded')) box.querySelector('#expander-item #endpoint, #expander-item')?.click();
      return;
    }
    if (tries > 0) exploreTimer = setTimeout(() => openExplore(tries - 1), 1000);
  }

  // ---------- settings ----------
  let lastBigTheater = null;
  // Declared here, before the settings listener, because emit('ready') below can fire it straight away.
  let saveTimer;
  let atEdge = false; // mouse parked at the far right (see "mouse at the edge")
  let wheelBlocked = false; // fullscreen scroll lock is on (see "fullscreen")
  let winWidth = window.innerWidth; // see "mouse at the edge"
  let fsCornerTop = null; // updateFullscreen() resets it
  let applied = false; // applySettings() has run (see the settings listener)
  function applySettings() {
    applied = true;
    const root = document.documentElement;
    toggleStyle('ytt-shorts-feed', S.hideShortsFeed, shortsFeedCss);
    toggleStyle('ytt-shorts-search', S.hideShortsSearch, shortsSearchCss);
    toggleStyle('ytt-no-blur', S.noBlur, noBlurCss);
    toggleStyle('ytt-no-ambient', S.noAmbient, noAmbientCss);
    toggleStyle('ytt-no-promos', S.enabled !== false, promoCss);
    setPerRow(S.videosPerRow);
    setTextSize(S.videoTextSize);
    root.classList.toggle('ytt-big-theater', !!S.bigTheater);
    root.classList.toggle('ytt-hide-fs-actions', !!S.hideFullscreenActions);
    root.classList.toggle('ytt-hide-watermark', !!S.hideWatermark);
    root.classList.toggle('ytt-hide-cards', !!S.hideInfoCards);
    root.classList.toggle('ytt-hide-autoplay', !!S.hideAutoplay);
    root.classList.toggle('ytt-hide-create', !!S.hideCreate);
    root.classList.toggle('ytt-hide-notif', !!S.hideNotifications);
    root.classList.toggle('ytt-hide-voice', !!S.hideVoiceSearch);
    root.classList.toggle('ytt-g-shorts', !!S.hideGuideShorts);
    root.classList.toggle('ytt-g-channel', !!S.hideGuideYourChannel);
    root.classList.toggle('ytt-g-videos', !!S.hideGuideYourVideos);
    root.classList.toggle('ytt-g-downloads', !!S.hideGuideDownloads);
    root.classList.toggle('ytt-g-more', !!S.hideGuideMore);
    root.classList.toggle('ytt-g-report', !!S.hideGuideReportHistory);
    root.classList.toggle('ytt-g-playables', !!S.hideGuidePlayables);
    root.classList.toggle('ytt-g-members', !!S.hideGuideMemberships);
    root.classList.toggle('ytt-g-footer', !!S.hideGuideFooter);
    root.classList.toggle('ytt-g-explore', !!S.openGuideExplore);
    setVoiceSearch(!!S.hideVoiceSearch);
    setAnimations(!!S.noAnimations);
    openExplore();
    tagGuide();
    if (!S.edgeHideControls) setEdge(false);
    if (!S.edgePauseIcon) document.querySelectorAll('.ytt-pause-badge.on').forEach((b) => b.classList.remove('on'));
    root.classList.toggle('ytt-fs-noscroll', !!S.fsNoScroll);
    root.classList.toggle('ytt-fs-nomore', !!S.fsHideMoreVideos);
    root.classList.toggle('ytt-end-hide', !!S.hideEndVideos);
    updateFullscreen();
    if (lastBigTheater !== null && lastBigTheater !== S.bigTheater) nudgePlayerSize();
    lastBigTheater = !!S.bigTheater;
    clearWideCookie();
    ensureBar();
  }
  // content.js sends every setting on every storage change, including each remembered-speed save
  // (every speed key press, in every YouTube tab). Only redo the page when something else changed,
  // and only rewrite the start-up copy when it differs.
  let cachedJson = null;
  document.addEventListener('ytt:settings', (e) => {
    let changed = !applied;
    try {
      const incoming = knownOnly(JSON.parse(e.detail));
      if (saveTimer) delete incoming.lastSpeed; // a newer speed is waiting to be saved
      for (const k in incoming) if (k !== 'lastSpeed' && incoming[k] !== S[k]) changed = true;
      Object.assign(S, incoming);
      const json = JSON.stringify(knownOnly(S));
      if (json !== cachedJson) { localStorage.setItem('ytp-settings', json); cachedJson = json; }
    } catch { changed = true; }
    if (changed) applySettings();
  });
  emit('ready');

  // ---------- on-screen indicator ----------
  let osdTimer;
  function osd(text) {
    if (!S.speedOverlay) return;
    const v = getVideo();
    const host = v?.closest('.html5-video-player') || document.getElementById('movie_player');
    if (!host) return;
    let n = host.querySelector(':scope > .ytt-osd');
    if (!n) { n = el('div', { class: 'ytt-osd', role: 'status' }); host.appendChild(n); }
    n.textContent = text;
    n.classList.add('show');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => n.classList.remove('show'), 800);
  }

  // ---------- speed ----------
  let speedAppliedFor = null;
  let lastAutoApply = 0;

  function saveSpeed(r) {
    S.lastSpeed = r;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; emit('save', { lastSpeed: r }); }, 400);
  }

  function setSpeed(r, show = true, persist = true) {
    const v = getVideo();
    if (!v) return;
    const player = v.closest('.html5-video-player');
    // Keep YouTube's own menu in sync where it can be (its API stops at 2x).
    if (r <= 2 && player?.setPlaybackRate) { try { player.setPlaybackRate(r); } catch { /* ignore */ } }
    v.playbackRate = r;
    if (show) osd(`${r}×`);
    if (persist && S.rememberSpeed) {
      const id = videoId();
      if (id) speedAppliedFor = id;
      saveSpeed(r);
    }
  }

  function changeSpeed(dir) {
    const v = getVideo();
    if (!v) return;
    const step = Number(S.speedStep) || 0.25;
    const max = Math.min(16, Math.max(1, Number(S.maxSpeed) || 2));
    const min = Math.min(0.25, step);
    // Snap to the step grid so 1.1x + 0.25 goes to 1.25, not 1.35.
    const cur = v.playbackRate;
    if ((dir > 0 && cur >= max) || (dir < 0 && cur <= min)) { osd(`${round2(cur)}×`); return; }
    const idx = cur / step;
    const next = dir > 0
      ? (Math.floor(idx + 1e-6) + 1) * step
      : (Math.ceil(idx - 1e-6) - 1) * step;
    const target = round2(Math.min(max, Math.max(min, next)));
    // Past 2x: each step up needs Shift+. twice in quick succession (setting).
    if (dir > 0 && target > 2 && S.doublePressPast2) {
      const now = Date.now();
      if (now - lastUpPress > 500) {
        lastUpPress = now;
        osd(`${round2(cur)}× · press again for ${target}×`);
        return;
      }
      lastUpPress = 0;
    }
    setSpeed(target);
  }
  let lastUpPress = 0;

  // Re-apply remembered speed when a new video starts (not during ads).
  document.addEventListener('playing', (e) => {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement) || !S.rememberSpeed) return;
    if (v !== getVideo()) return; // ignore thumbnail hover previews
    const player = v.closest('.html5-video-player');
    if (player?.classList.contains('ad-showing')) return;
    const id = videoId();
    if (!id || speedAppliedFor === id) return;
    speedAppliedFor = id;
    if (S.lastSpeed && S.lastSpeed !== v.playbackRate) {
      lastAutoApply = Date.now();
      setSpeed(S.lastSpeed, false, false);
    }
  }, true);
  // Also remember speeds picked from YouTube's own menu.
  document.addEventListener('ratechange', (e) => {
    const v = e.target;
    if (!S.rememberSpeed || !(v instanceof HTMLVideoElement) || v !== getVideo()) return;
    if (v.closest('.html5-video-player')?.classList.contains('ad-showing')) return;
    // No video id = home/search page, i.e. a hover preview: don't let it overwrite the saved speed.
    const id = videoId();
    if (!id || Date.now() - lastAutoApply < 1500) return;
    if (speedAppliedFor !== id) {
      // Ignore YouTube's initial 1x rate on load before playing fires; accept an explicit non-1x choice.
      if (v.playbackRate === 1) return;
      speedAppliedFor = id;
    }
    saveSpeed(round2(v.playbackRate));
  }, true);

  // ---------- 3x in YouTube's speed menu ----------
  // The 3.0 chip in Settings > Playback speed is Premium-only (it opens an upsell). Set 3x ourselves instead.
  // Pointer and mouse presses are swallowed too so YouTube never starts its upsell.
  const isLockedChip = (e) => S.enabled !== false && e.target instanceof Element &&
    e.target.closest('.ytp-variable-speed-panel-preset-button')?.querySelector('.ytp-variable-speed-panel-premium-upsell-icon');
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    window.addEventListener(type, (e) => { if (isLockedChip(e)) stop(e); }, true);
  }
  window.addEventListener('click', (e) => {
    const chip = isLockedChip(e);
    if (!chip) return;
    stop(e);
    const r = Number(chip.closest('.ytp-variable-speed-panel-preset-button').textContent) || 3;
    setSpeed(r);
    // YouTube's readout only knows speeds up to 2x, so show the new one ourselves.
    const panel = chip.closest('.ytp-variable-speed-panel-content');
    panel?.querySelectorAll('.ytp-variable-speed-panel-display span, .ytp-speedslider-text')
      .forEach((n) => { n.textContent = `${r.toFixed(2)}x`; });
  }, true);

  // ---------- Shift+/ fix ----------
  // YouTube opens its shortcuts list on Shift+/ but pressing it again does nothing. Make it a toggle.
  function closeHotkeyDialog() {
    const r = document.querySelector('ytd-hotkey-dialog-renderer');
    if (!r) return false;
    const dlg = r.closest('tp-yt-paper-dialog') || r;
    const shown = dlg.opened === true ||
      (getComputedStyle(dlg).display !== 'none' && dlg.getClientRects().length > 0 && r.getClientRects().length > 0);
    if (!shown) return false;
    if (typeof dlg.close === 'function') dlg.close();
    else {
      const btn = r.querySelector('#dismiss-button button, #dismiss-button, button');
      if (btn) btn.click();
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    }
    return true;
  }

  // ---------- keyboard ----------
  function stop(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  // Quiet keys: YouTube shows the whole control bar when you press C or change volume.
  // Do the same thing through the player's own API instead, which doesn't wake the controls.
  function toggleCaptions(player) {
    const btn = player.querySelector('.ytp-subtitles-button');
    if (btn && btn.getAttribute('aria-disabled') === 'true') { osd('No captions'); return; }
    const wasOn = btn ? btn.getAttribute('aria-pressed') === 'true' : null;
    if (typeof player.toggleSubtitles === 'function') player.toggleSubtitles();
    else if (btn) btn.click();
    else return;
    if (wasOn !== null) osd(wasOn ? 'Captions off' : 'Captions on');
  }
  // The player API changes the volume without saving it, so the next video would load with the old
  // setting (e.g. still muted). Save it the way YouTube does (localStorage for new tabs, sessionStorage for this one).
  function saveVolume(volume, muted) {
    try {
      const now = Date.now();
      const data = JSON.stringify({ volume: Math.round(volume), muted: !!muted });
      localStorage.setItem('yt-player-volume', JSON.stringify({ data, expiration: now + 30 * 864e5, creation: now }));
      sessionStorage.setItem('yt-player-volume', JSON.stringify({ data, creation: now }));
    } catch { /* ignore */ }
  }
  function changeVolume(player, delta) {
    if (!player.getVolume) return;
    const vol = Math.max(0, Math.min(100, Math.round(player.getVolume()) + delta));
    player.setVolume(vol);
    let muted = !!player.isMuted?.();
    if (vol > 0 && muted) { player.unMute(); muted = false; }
    saveVolume(vol, muted);
    osd(`Volume ${vol}%`);
  }
  function toggleMute(player) {
    if (!player.isMuted) return;
    const vol = player.getVolume();
    if (player.isMuted()) { player.unMute(); saveVolume(vol, false); osd(`Volume ${Math.round(vol)}%`); }
    else { player.mute(); saveVolume(vol, true); osd('Muted'); }
  }
  function quietKey(e) {
    if (!S.quietKeys || e.shiftKey || !isWatchPage()) return false;
    const player = getVideo()?.closest('.html5-video-player');
    if (!player) return false;
    if (e.code === 'KeyC') { stop(e); toggleCaptions(player); return true; }
    if (e.code === 'KeyM') { stop(e); toggleMute(player); return true; }
    // Arrow keys only change volume when the video has focus (otherwise they scroll the page).
    const targetEl = e.target instanceof Element ? e.target : e.target?.parentElement;
    if ((e.code === 'ArrowUp' || e.code === 'ArrowDown') && player.contains(e.target) &&
        !targetEl?.closest('.ytp-popup, .ytp-settings-menu, .ytp-panel')) {
      stop(e);
      changeVolume(player, e.code === 'ArrowUp' ? 5 : -5);
      return true;
    }
    return false;
  }

  // W A S D -> same as the arrow keys: W/S volume up/down, A/D back/forward 5 seconds.
  // Left alone on 360° videos, where YouTube uses WASD to move the camera.
  function wasdKey(e) {
    if (!S.wasdKeys || e.shiftKey || !isWatchPage()) return false;
    const dir = { KeyW: 'up', KeyS: 'down', KeyA: 'back', KeyD: 'fwd' }[e.code];
    if (!dir) return false;
    const video = getVideo();
    const player = video?.closest('.html5-video-player');
    if (!player || /spherical/.test(player.className) ||
        player.querySelector('.ytp-webgl-spherical-control, .ytp-spherical-control')) return false;
    stop(e);
    if (dir === 'up' || dir === 'down') { changeVolume(player, dir === 'up' ? 5 : -5); return true; }
    if (player.classList.contains('ad-showing')) return true;
    const delta = dir === 'fwd' ? 5 : -5;
    const t = Math.max(0, (player.getCurrentTime ? player.getCurrentTime() : video.currentTime) + delta);
    if (player.seekTo) player.seekTo(t, true);
    else video.currentTime = t;
    osd(delta > 0 ? '+5 s' : '−5 s');
    return true;
  }

  window.addEventListener('keydown', (e) => {
    if (isTyping(e) || e.ctrlKey || e.altKey || e.metaKey) return;
    if (wasdKey(e)) return;

    // Shift+. / Shift+,  -> speed up / down past YouTube's 2x cap. Also > and < wherever the keyboard
    // layout puts them (YouTube's own speed keys; on a German keyboard they're Shift+< and <, not Shift+. / Shift+,).
    const speedDir = e.shiftKey && (e.code === 'Period' || e.key === '>') ? 1
      : e.shiftKey && (e.code === 'Comma' || e.key === '<') ? -1 : 0;
    if (speedDir) {
      if (S.enabled === false || !getVideo()) return;
      stop(e);
      changeSpeed(speedDir);
      return;
    }

    if (quietKey(e)) return;

    // 0-9 -> YouTube jumps to 0%-90% of the video. Block it.
    // Numpad keys are blocked with NumLock on or off (off, they act as arrows/Home/End and seek the video).
    if (S.blockNumberSeek && !e.shiftKey && /^(Digit|Numpad)[0-9]$/.test(e.code) &&
        (isWatchPage() || document.querySelector('ytd-app[miniplayer-is-active]'))) {
      stop(e);
      return;
    }

    // V -> YouTube opens the grid of suggested videos over the player. Block it.
    if (S.blockVKey && !e.shiftKey && e.code === 'KeyV' && isWatchPage()) {
      stop(e);
      return;
    }

    // Shift+/ -> close the shortcuts list if it's already open.
    if (S.fixShortcutDialog && e.shiftKey && (e.code === 'Slash' || e.key === '?')) {
      if (closeHotkeyDialog()) stop(e);
    }
  }, true);

  // ---------- mouse at the edge ----------
  // With the mouse at the far right of the window (or just left the window that way), the control
  // bar stays hidden even when Space, arrows or other keys would show it. Each mouse move is one number
  // comparison, and the page only changes when the mouse crosses the edge.
  // The right side is measured from the window edge with extra room: YouTube's page scrollbar sits there
  // (even in fullscreen), and Firefox stops reporting the mouse once it's over the scrollbar.
  const RIGHT_ROOM = 20;
  const readWidth = () => { winWidth = window.innerWidth; fsCornerTop = null; };
  window.addEventListener('resize', readWidth, { passive: true });
  document.addEventListener('fullscreenchange', () => { readWidth(); updateFullscreen(); });

  // Optional pause badge (setting): YouTube's big pause icon is hidden at the edge, so a small "❚❚" sits in
  // the player's bottom-left corner while paused. CSS only shows it while the mouse is at the edge.
  document.addEventListener('pause', (e) => {
    const v = e.target;
    if (!S.edgePauseIcon || v !== getVideo() || v.ended) return;
    const host = v.closest('.html5-video-player');
    if (!host) return;
    let b = host.querySelector(':scope > .ytt-pause-badge');
    if (!b) { b = el('div', { class: 'ytt-pause-badge', 'aria-hidden': 'true' }, '❚❚'); host.appendChild(b); }
    b.classList.add('on');
  }, true);
  document.addEventListener('play', (e) => {
    e.target?.closest?.('.html5-video-player')?.querySelector(':scope > .ytt-pause-badge.on')?.classList.remove('on');
  }, true);

  // ---------- fullscreen ----------
  // Scrolling in fullscreen pulls up YouTube's "more videos" grid and the page below. While in fullscreen
  // (and only then) the wheel is swallowed, except inside the player's own menus (quality list etc.).
  // The listener is only attached in fullscreen, so normal scrolling never runs any of this code.
  function onFullscreenWheel(e) {
    const el = e.target instanceof Element ? e.target : e.target?.parentElement;
    if (el?.closest('.ytp-popup, .ytp-settings-menu, .ytp-panel')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function updateFullscreen() {
    const fs = !!document.fullscreenElement && S.enabled !== false;
    fsCornerTop = null;
    document.documentElement.classList.toggle('ytt-fs', fs);
    const want = fs && !!(S.fsNoScroll || S.fsHideMoreVideos);
    if (want === wheelBlocked) return;
    wheelBlocked = want;
    if (want) window.addEventListener('wheel', onFullscreenWheel, { capture: true, passive: false });
    else window.removeEventListener('wheel', onFullscreenWheel, { capture: true });
  }
  function setEdge(on) {
    if (on === atEdge) return;
    atEdge = on;
    document.documentElement.classList.toggle('ytt-edge', on);
  }
  // Right side only.
  const nearSide = (x, extra) => x >= winWidth - RIGHT_ROOM - extra;
  // In fullscreen the bottom-right corner is for the exit-fullscreen button (see the CSS above), so the
  // edge doesn't hide the controls there: from the top of that button down. Cached until resize/fullscreenchange.
  function inFsCorner(y) {
    if (!document.fullscreenElement) return false;
    if (fsCornerTop === null) {
      const top = document.querySelector('.html5-video-player .ytp-fullscreen-button')?.getBoundingClientRect().top;
      if (top > 0) fsCornerTop = top - 4;
    }
    return fsCornerTop !== null && y >= fsCornerTop;
  }
  window.addEventListener('mousemove', (e) => {
    if (S.edgeHideControls) setEdge(nearSide(e.clientX, 0) && !inFsCorner(e.clientY));
  }, { capture: true, passive: true });
  // Hold Alt at the edge -> peek at the control bar. Let go -> hidden again.
  // Alt's keyup is cancelled there so Firefox doesn't open its menu bar.
  function setPeek(on) { document.documentElement.classList.toggle('ytt-peek', on); }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt' && atEdge && isWatchPage()) { e.preventDefault(); setPeek(true); }
    else if (e.key !== 'Alt') setPeek(false); // Alt+something is a shortcut, not a peek
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Alt') return;
    if (document.documentElement.classList.contains('ytt-peek')) e.preventDefault();
    setPeek(false);
  }, true);
  window.addEventListener('blur', () => setPeek(false));

  // Mouse left the page (out of the window, or onto the scrollbar) through the right side.
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget && S.edgeHideControls && nearSide(e.clientX, 10) && !inFsCorner(e.clientY)) setEdge(true);
  }, { passive: true });

  // ---------- theater ----------
  let lastTheater = null;
  let theaterDoneFor = null;
  function nudgePlayerSize() {
    // YouTube sizes the <video> from its container on resize; poke it after layout changes.
    setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
    setTimeout(() => window.dispatchEvent(new Event('resize')), 400);
  }
  function theaterTick() {
    if (!isWatchPage()) return;
    const flexy = document.querySelector('ytd-watch-flexy');
    if (!flexy) return;
    const isTheater = flexy.hasAttribute('theater') || flexy.hasAttribute('full-bleed-player');
    if (isTheater !== lastTheater) {
      lastTheater = isTheater;
      if (S.bigTheater) nudgePlayerSize();
    }
    // Each new video starts in normal view (YouTube otherwise keeps theater on).
    if (S.resetTheater) {
      const id = videoId();
      if (id && theaterDoneFor !== id && document.getElementById('movie_player')) {
        theaterDoneFor = id;
        if (isTheater && !document.fullscreenElement) exitTheater();
      }
    }
  }
  function exitTheater() {
    const flexy = document.querySelector('ytd-watch-flexy');
    if (flexy?.hasAttribute('theater') || flexy?.hasAttribute('full-bleed-player')) {
      document.querySelector('#movie_player .ytp-size-button')?.click();
    }
  }
  // YouTube remembers theater in the "wide" cookie; clear it so a fresh page load starts normal.
  function clearWideCookie() {
    if (S.resetTheater && /(?:^|;\s*)wide=1/.test(document.cookie)) {
      document.cookie = 'wide=0; domain=.youtube.com; path=/; max-age=31536000; secure';
    }
  }
  // Leaving a video: switch theater off before the next one loads, so it never flashes.
  document.addEventListener('yt-navigate-start', (e) => {
    if (!S.resetTheater || document.fullscreenElement) return;
    let next = null;
    try { next = e.detail?.url ? videoId(e.detail.url) : null; } catch { /* ignore */ }
    if (!next || next === videoId()) return; // same video (e.g. a timestamp link) or not a video
    clearWideCookie();
    exitTheater();
    theaterDoneFor = null;
  });
  // Revisiting a video should get the remembered speed again.
  document.addEventListener('yt-navigate-start', () => { speedAppliedFor = null; });

  // ---------- transcript: fetching ----------
  const cache = new Map(); // videoId -> complete transcript only

  function findAll(root, key) {
    const out = [];
    const stack = [root];
    while (stack.length) {
      const o = stack.pop();
      if (!o || typeof o !== 'object') continue;
      if (Array.isArray(o)) { for (const x of o) stack.push(x); continue; }
      for (const k in o) {
        if (k === key) out.push(o[k]);
        else if (o[k] && typeof o[k] === 'object') stack.push(o[k]);
      }
    }
    return out;
  }
  const textOf = (t) => (t?.simpleText ?? (t?.runs || []).map((r) => r.text).join('') ?? '').trim();

  async function sapisidHash() {
    const m = document.cookie.match(/(?:^|;\s*)(?:SAPISID|__Secure-3PAPISID)=([^;]+)/);
    if (!m) return null;
    const ts = Math.floor(Date.now() / 1000);
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${m[1]} https://www.youtube.com`));
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `SAPISIDHASH ${ts}_${hex}`;
  }

  async function innertube(endpoint, body, anon, signal) {
    const ctx = cfg('INNERTUBE_CONTEXT');
    if (!ctx) throw new Error('YouTube config not ready');
    const headers = {
      'Content-Type': 'application/json',
      'X-Youtube-Client-Name': String(cfg('INNERTUBE_CONTEXT_CLIENT_NAME') || 1),
      'X-Youtube-Client-Version': String(cfg('INNERTUBE_CLIENT_VERSION') || ctx.client?.clientVersion || ''),
    };
    if (!anon) {
      const auth = await sapisidHash();
      if (auth) { headers.Authorization = auth; headers['X-Goog-AuthUser'] = String(cfg('SESSION_INDEX') ?? 0); headers['X-Origin'] = 'https://www.youtube.com'; }
    }
    const r = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: 'POST', headers, signal, credentials: anon ? 'omit' : 'same-origin', body: JSON.stringify({ context: ctx, ...body }),
    });
    if (!r.ok) throw new Error(`${endpoint} HTTP ${r.status}`);
    return r.json();
  }

  // Method 1: the same API YouTube's "Show transcript" panel uses. Tried signed in, then anonymously.
  // If YouTube says the video has no transcript, stop there (no point trying the panel).
  async function viaInnertube(id, signal) {
    let lastErr;
    let noEndpoint = 0;
    for (const anon of [false, true]) {
      let next;
      signal.throwIfAborted();
      try { next = await innertube('next', { videoId: id }, anon, signal); } catch (err) { lastErr = err; continue; }
      const ep = findAll(next.engagementPanels || [], 'getTranscriptEndpoint')[0] ||
        findAll(next, 'getTranscriptEndpoint')[0];
      if (!ep?.params) {
        noEndpoint++;
        lastErr = new Error('this video has no transcript');
        continue;
      }
      try {
        const data = await innertube('get_transcript', { params: ep.params }, anon, signal);
        const segs = findAll(data, 'transcriptSegmentRenderer')
          .map((s) => ({ ms: Number(s.startMs) || 0, text: textOf(s.snippet) }))
          .filter((s) => s.text);
        if (segs.length) return segs.sort((a, b) => a.ms - b.ms);
        lastErr = new Error('empty transcript');
      } catch (err) { lastErr = err; }
    }
    // Only give up on every other method when both answers had no transcript AND the player lists no captions.
    if (noEndpoint === 2) {
      const pr = (getVideo()?.closest('.html5-video-player') || document.getElementById('movie_player'))?.getPlayerResponse?.();
      const tracks = pr?.videoDetails?.videoId === id ? pr.captions?.playerCaptionsTracklistRenderer?.captionTracks : null;
      if (pr?.videoDetails?.videoId === id && !tracks?.length) lastErr.final = true;
    }
    throw lastErr;
  }

  // Caption files must come from YouTube itself.
  function youtubeUrl(u) {
    const url = new URL(u, location.origin);
    if (url.protocol !== 'https:' || url.hostname !== 'www.youtube.com' || url.pathname !== '/api/timedtext') {
      throw new Error('caption link is not on youtube.com');
    }
    return url;
  }

  // Method 2a: reuse a caption file the player already downloaded for this video (e.g. after CC was on).
  // YouTube now signs these links, so a copy of the player's own link works where a made-up one doesn't.
  async function viaPlayerCaptionRequest(id, signal) {
    const entry = performance.getEntriesByType('resource')
      .map((e) => e.name)
      .filter((u) => u.includes('/api/timedtext') && u.includes(`v=${id}`))
      .pop();
    if (!entry) throw new Error('no caption download yet');
    const url = youtubeUrl(entry);
    url.searchParams.set('fmt', 'json3');
    url.searchParams.delete('tlang');
    const r = await fetch(url, { credentials: 'same-origin', signal });
    if (!r.ok) throw new Error(`caption HTTP ${r.status}`);
    const raw = await r.text();
    if (!raw) throw new Error('caption file empty');
    return parseJson3(raw);
  }
  function parseJson3(raw) {
    const j = JSON.parse(raw);
    const segs = (j.events || [])
      .filter((ev) => ev.segs)
      .map((ev) => ({ ms: ev.tStartMs || 0, text: ev.segs.map((s) => s.utf8).join('').replace(/\s+/g, ' ').trim() }))
      .filter((s) => s.text);
    if (!segs.length) throw new Error('caption file empty');
    return segs;
  }

  // Method 2b: caption track file from the player.
  async function viaCaptions(id, signal) {
    const player = getVideo()?.closest('.html5-video-player') || document.getElementById('movie_player');
    const pr = player?.getPlayerResponse?.();
    if (!pr || pr.videoDetails?.videoId !== id) throw new Error('player not ready');
    const tracks = pr.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (!tracks.length) throw new Error('no captions');
    const lang = (navigator.language || 'en').slice(0, 2);
    const manual = tracks.filter((t) => t.kind !== 'asr');
    const track = manual.find((t) => t.languageCode?.startsWith(lang)) || manual[0] ||
      tracks.find((t) => t.languageCode?.startsWith(lang)) || tracks[0];
    const capUrl = youtubeUrl(track.baseUrl);
    capUrl.searchParams.set('fmt', 'json3');
    const r = await fetch(capUrl, { credentials: 'same-origin', signal });
    if (!r.ok) throw new Error(`caption HTTP ${r.status}`);
    const raw = await r.text();
    if (!raw) throw new Error('caption file empty');
    return parseJson3(raw);
  }

  // Method 3: open YouTube's transcript panel and read it.
  function parseTs(s) {
    const parts = (s || '').trim().split(':').map(Number);
    if (parts.some(isNaN)) return 0;
    return parts.reduce((a, b) => a * 60 + b, 0) * 1000;
  }
  // Handles both the old panel (ytd-transcript-segment-renderer) and the newer one
  // (transcript-segment-view-model), which only renders rows as you scroll.
  const SEG_SEL = 'ytd-transcript-segment-renderer, transcript-segment-view-model';
  function readRows(panel, into) {
    let overlap = !into.size;
    for (const n of panel.querySelectorAll(SEG_SEL)) {
      const ts = (n.querySelector('.segment-timestamp, [class*="Timestamp"]')?.textContent || '').trim();
      let text = n.querySelector('.segment-text, .yt-core-attributed-string, yt-formatted-string')?.textContent;
      if (!text) {
        text = [...n.querySelectorAll('span')]
          .filter((s) => !/Timestamp|A11yLabel/.test(s.className))
          .map((s) => s.textContent).join(' ');
      }
      text = (text || '').replace(/\s+/g, ' ').trim();
      if (text) {
        const key = ts + '|' + text;
        if (into.has(key)) overlap = true;
        into.set(key, { ms: parseTs(ts), text });
      }
    }
    return overlap;
  }
  function checkRequest(id, signal) {
    signal.throwIfAborted();
    if (videoId() !== id) throw new Error('video changed');
    if (S.enabled === false) throw new Error('turned off');
  }

  async function scrapePanel(panel, id, signal, deadline) {
    checkRequest(id, signal);
    const found = new Map();
    const first = panel.querySelector(SEG_SEL);
    // The nearest #contents is sometimes a non-scrolling wrapper. Find the viewport itself.
    let scroller = null;
    for (let node = first?.parentElement; node; node = node.parentElement) {
      if (/^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY) && node.clientHeight) {
        scroller ??= node;
        if (node.scrollHeight > node.clientHeight) { scroller = node; break; }
      }
      if (node === panel) break;
    }
    if (!scroller) {
      // No measurable scroll viewport. We can still offer the rendered rows, without certifying them.
      readRows(panel, found);
      if (!found.size) throw new Error('transcript panel did not load');
      return { segs: [...found.values()].sort((a, b) => a.ms - b.ms), partial: true };
    }
    const start = scroller.scrollTop;
    let complete = false;
    try {
      // An already-open panel may be midway through a virtual list. Return to the start first.
      scroller.scrollTop = 0;
      let stable = 0, lastHeight = 0, gap = false;
      for (let i = 0; i <= 150 && performance.now() < deadline - 500; i++) {
        await sleep(120);
        checkRequest(id, signal);
        if (!panel.isConnected || !scroller.isConnected || !scroller.clientHeight) break;
        const before = found.size;
        const overlap = readRows(panel, found);
        if (!overlap && found.size > before) gap = true;
        const height = scroller.scrollHeight;
        const atEnd = scroller.scrollTop + scroller.clientHeight >= height - 1;
        const loading = panel.querySelector('[aria-busy="true"], tp-yt-paper-spinner[active]');
        stable = atEnd && !loading && found.size === before && height === lastHeight ? stable + 1 : 0;
        if (stable >= 9) { complete = !gap; break; }
        lastHeight = height;
        // Overlap consecutive viewports so virtual rows aren't skipped on short screens.
        if (!atEnd && !loading) scroller.scrollTop += Math.max(1, Math.floor(scroller.clientHeight * 0.8));
      }
    } finally {
      scroller.scrollTop = start;
    }
    if (!found.size) throw new Error('transcript panel did not load');
    return { segs: [...found.values()].sort((a, b) => a.ms - b.ms), partial: !complete };
  }
  // Only hide and close panels opened by us. Keep them in the viewport so YouTube renders rows.
  // The combined Chapters + Transcript panel can have no target-id. Identify it by its
  // rows while still ignoring unrelated expanded panels and hidden transcript templates.
  const PANEL = `ytd-engagement-panel-section-list-renderer:is([target-id*="transcript" i], :has(${SEG_SEL}))`;
  const HIDE_PANEL_CSS = `${PANEL}{position:fixed !important;left:0 !important;top:0 !important;width:400px !important;
    height:800px !important;opacity:0 !important;pointer-events:none !important;z-index:-1 !important}`;
  const openPanel = () => document.querySelector(`${PANEL}[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]`);

  function closePanel(panel) {
    if (!panel) return;
    const close = panel.querySelector('#visibility-button button, button[aria-label*="close" i]');
    if (close) { close.click(); return; }
    // Same message YouTube's own close button sends.
    panel.dispatchEvent(new CustomEvent('yt-action', {
      bubbles: true, composed: true,
      detail: {
        actionName: 'yt-change-engagement-panel-visibility-action',
        args: [{ changeEngagementPanelVisibilityAction: {
          targetId: panel.getAttribute('target-id'), visibility: 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN' } }],
        returnValue: [],
      },
    }));
  }

  let panelQueue = Promise.resolve();
  function viaPanel(id, signal, deadline) {
    const job = panelQueue.then(() => viaPanelInner(id, signal, deadline));
    panelQueue = job.catch(() => {});
    return job;
  }

  async function viaPanelInner(id, signal, deadline) {
    checkRequest(id, signal);
    const existing = openPanel();
    const hide = existing ? null : addStyle('ytt-hide-panel', HIDE_PANEL_CSS);
    let opened = false, expanded = false;
    try {
      if (!existing) {
        const findBtn = () => document.querySelector(
          'ytd-video-description-transcript-section-renderer button, button[aria-label*="show transcript" i]');
        let btn = findBtn();
        if (!btn) {
          const exp = document.querySelector('ytd-watch-metadata #description-inline-expander #expand, ytd-text-inline-expander #expand');
          if (exp && exp.offsetParent !== null) {
            exp.click();
            expanded = true;
            await sleep(300);
            checkRequest(id, signal);
            btn = findBtn();
          }
        }
        if (!btn) throw new Error('this video has no transcript');
        btn.click();
        opened = true;
      }
      for (let i = 0; i < 40; i++) {
        checkRequest(id, signal);
        const panel = openPanel();
        if (panel?.querySelector(SEG_SEL)) return await scrapePanel(panel, id, signal, deadline);
        await sleep(150);
      }
      throw new Error('transcript panel did not load');
    } finally {
      try {
        if (videoId() === id && opened) {
          closePanel(openPanel());
          // Avoid flashing the panel during its closing transition.
          for (let i = 0; i < 4 && openPanel() && !signal.aborted; i++) await sleep(80);
        }
        if (videoId() === id && expanded) {
          document.querySelector('ytd-watch-metadata #description-inline-expander #collapse, ytd-text-inline-expander #collapse')?.click();
        }
      } finally {
        hide?.remove();
      }
    }
  }

  // Bound the whole request, including panel waits. Give each network method a smaller
  // budget so a stalled response body cannot consume the entire fallback window.
  const inflight = new Map();
  async function loadSegments(id, signal, deadline) {
    for (const [method, budget] of [[viaInnertube, 7000], [viaPlayerCaptionRequest, 3000], [viaCaptions, 3000]]) {
      checkRequest(id, signal);
      const step = new AbortController();
      const cancel = () => step.abort(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      const timer = setTimeout(() => step.abort(), budget);
      try {
        const segs = await method(id, step.signal);
        checkRequest(id, signal);
        return { segs, partial: false };
      } catch (err) {
        if (err.final) throw err;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
      }
    }
    return viaPanel(id, signal, deadline);
  }

  // Button, popup and shortcut share one job per video. Only abort after the last caller leaves.
  function getSegments(id, caller) {
    if (!id) return Promise.reject(new Error('open a video first'));
    if (cache.has(id)) return Promise.resolve(cache.get(id));
    let job = inflight.get(id);
    if (!job || job.controller.signal.aborted) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error('transcript timed out')), 28000);
      job = { controller, callers: new Set() };
      job.promise = loadSegments(id, controller.signal, performance.now() + 28000).then((result) => {
        checkRequest(id, controller.signal);
        if (!result.partial) {
          cache.set(id, result);
          if (cache.size > 20) cache.delete(cache.keys().next().value);
        }
        return result;
      }).finally(() => {
        clearTimeout(timer);
        if (inflight.get(id) === job) inflight.delete(id);
      });
      inflight.set(id, job);
    }
    job.callers.add(caller);
    return job.promise;
  }
  document.addEventListener('ytt:cancel-transcript', (e) => {
    let caller;
    try { caller = JSON.parse(e.detail)?.id; } catch { return; }
    if (typeof caller !== 'string') return;
    for (const job of inflight.values()) {
      if (job.callers.delete(caller) && !job.callers.size) job.controller.abort(new Error('popup closed'));
    }
  });
  function cancelTranscripts() {
    for (const job of inflight.values()) job.controller.abort(new Error('transcript cancelled'));
    document.querySelector('#ytt-toast .ytt-btn')?.parentElement.remove();
  }
  window.addEventListener('pagehide', cancelTranscripts);
  document.addEventListener('yt-navigate-start', cancelTranscripts);
  document.addEventListener('ytt:settings', () => { if (S.enabled === false) cancelTranscripts(); });

  // ---------- transcript: formatting ----------
  function fmtTime(ms) {
    const t = Math.floor(ms / 1000);
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const ss = String(s).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }
  function videoTitle() {
    const h1 = isWatchPage() ? document.querySelector('ytd-watch-metadata h1')?.textContent : '';
    return (h1 || document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '')).trim();
  }
  function channelName() {
    if (isWatchPage()) return (document.querySelector('ytd-watch-metadata ytd-channel-name a')?.textContent || '').trim();
    return (document.querySelector('ytd-reel-video-renderer[is-active] ytd-channel-name a, ytd-reel-video-renderer[is-active] [class*="ChannelName"] a')?.textContent || '').trim();
  }

  async function buildText({ timestamps = S.includeTimestamps, caller } = {}) {
    if (S.enabled === false) throw new Error('turned off');
    // Read the video's details before any waiting, so they can't change if you click to another video.
    const id = videoId();
    const title = videoTitle();
    const ch = channelName();
    const { segs, partial } = await getSegments(id, caller);
    if (S.enabled === false || id !== videoId()) throw new Error('video changed or turned off');
    const body = timestamps
      ? segs.map((s) => `[${fmtTime(s.ms)}] ${s.text}`).join('\n')
      : segs.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
    const parts = [];
    if (S.includeHeader) {
      parts.push(`Title: ${title}`);
      if (ch) parts.push(`Channel: ${ch}`);
      parts.push(`URL: https://www.youtube.com/watch?v=${id}`, '', 'Transcript:');
    }
    parts.push(body);
    const words = body.split(/\s+/).filter(Boolean).length - (timestamps ? segs.length : 0);
    return { text: parts.join('\n'), words, partial };
  }

  async function copyText(text) {
    // Copied directly: tell content.js so it stops holding the clipboard open for a fallback copy.
    try { await navigator.clipboard.writeText(text); emit('copy-done'); return; } catch { /* fall back */ }
    const res = await request('copy', { text });
    if (!res.ok) throw new Error('clipboard was blocked, try again');
  }

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, action) {
    const host = document.fullscreenElement || document.body;
    if (!host) return;
    let t = document.getElementById('ytt-toast');
    if (!t) t = el('div', { id: 'ytt-toast', class: 'ytt-toast', role: 'status', 'aria-live': 'polite' });
    if (t.parentNode !== host) host.appendChild(t);
    t.replaceChildren(msg);
    if (action) t.append(' ', action);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.remove('show');
      action?.remove();
    }, action ? 15000 : 2800);
  }

  // ---------- transcript bar under the video ----------
  let busy = false;
  async function run(fn) {
    // No 'copy-done' here: the copy already running may still need content.js's clipboard fallback,
    // and it closes that window itself when it ends (copy-done, or the fallback copy uses it up).
    if (busy) return;
    busy = true;
    const main = document.querySelector('#ytt-bar .ytt-btn');
    main?.setAttribute('aria-busy', 'true');
    try { await fn(); } catch (err) { toast(`Couldn't get the transcript: ${err.message}`); }
    finally { busy = false; main?.removeAttribute('aria-busy'); }
  }

  const copyTranscript = (timestamps = S.includeTimestamps) => run(async () => {
    const id = videoId();
    let text, words, partial;
    try { ({ text, words, partial } = await buildText({ timestamps })); } catch (err) { emit('copy-done'); throw err; }
    if (videoId() !== id) { emit('copy-done'); throw new Error('video changed'); }
    if (partial) {
      emit('copy-done');
      toast('Transcript may be incomplete.', el('button', {
        type: 'button', class: 'ytt-btn',
        onclick: (e) => {
          if (!e.isTrusted || S.enabled === false || videoId() !== id) return;
          run(async () => {
            await copyText(text);
            toast(`Partial transcript copied · ${words.toLocaleString()} words`);
          });
        },
      }, 'Copy partial transcript'));
      return;
    }
    await copyText(text);
    toast(`Transcript copied · ${words.toLocaleString()} words`);
  });

  function buildBar() {
    const btn = el('button', {
      type: 'button', class: 'ytt-btn', title: 'Copy the transcript (Shift-click: the other timestamp setting)',
      'aria-description': 'Copies the transcript. Shift-click uses the other timestamp setting.',
      onclick: (e) => copyTranscript(e.shiftKey ? !S.includeTimestamps : S.includeTimestamps),
    }, svgIcon(ICON_COPY), 'Transcript');
    return el('div', { id: 'ytt-bar' }, btn);
  }

  // Sits right after the Subscribe button, like YouTube Transcript Copier did.
  function ensureBar() {
    const old = document.getElementById('ytt-bar');
    if (!S.transcriptButton || !isWatchPage()) { old?.remove(); return; }
    if (old?.isConnected && old.previousElementSibling?.id === 'subscribe-button') return;
    const anchor = document.querySelector('ytd-watch-metadata #owner #subscribe-button') ||
      document.querySelector('ytd-watch-metadata #owner ytd-subscribe-button-renderer') ||
      document.querySelector('#owner #subscribe-button');
    if (!anchor?.parentNode) return;
    if (old && old.previousElementSibling === anchor) return;
    old?.remove();
    anchor.insertAdjacentElement('afterend', buildBar());
  }

  // ---------- Copy shortcut, Alt+Shift+T / Chrome Alt+Shift+Y (browser command, via background.js and content.js) ----------
  document.addEventListener('ytt:copy-now', () => {
    if (S.enabled !== false && videoId()) copyTranscript(); else emit('copy-done');
  });

  // ---------- requests from the popup (via content.js) ----------
  document.addEventListener('ytt:get-transcript', async (e) => {
    let d; try { d = JSON.parse(e.detail); } catch { return; }
    try {
      const result = await buildText({ timestamps: d.timestamps, caller: d.id });
      emit('get-transcript-result', { id: d.id, ok: true, ...result });
    } catch (err) {
      emit('get-transcript-result', { id: d.id, ok: false, error: err.message });
    }
  });

  // Sidebar rows and the Create button have translated labels, so tag them with YouTube's own
  // language-independent Polymer data (icon name / role) for the hide rules above.
  // Each element remembers which data it was tagged for, so it's only looked at again when YouTube gives it new
  // data (its lists reuse elements, e.g. when the sidebar refreshes): one comparison per row, no layout reads.
  const guideRows = document.getElementsByTagName('ytd-guide-entry-renderer');       // live lists, no page-wide search
  const miniRows = document.getElementsByTagName('ytd-mini-guide-entry-renderer');
  function tagGuide() {
    if (S.hideGuideShorts || S.hideGuideYourChannel) {
      for (const rows of [guideRows, miniRows]) {
        for (const row of rows) {
          const d = row.data;
          if (!d || d === row.yttData) continue;
          row.yttData = d;
          const icon = d.icon?.iconType || '';
          if (row.getAttribute('ytt-icon') !== icon) row.setAttribute('ytt-icon', icon);
        }
      }
    }
    if (S.hideCreate) {
      const buttons = document.querySelector('ytd-masthead #buttons');
      if (buttons) {
        for (const btn of buttons.querySelectorAll(':scope > ytd-button-renderer, :scope > ytd-topbar-menu-button-renderer')) {
          const d = btn.data;
          // Not drawn yet (no inner button or link): judging it now would tag a late Create button as "not Create" for good.
          if (!d || d === btn.yttData || !btn.querySelector('button, a')) continue;
          btn.yttData = d;
          const icon = String(d.icon?.iconType || d.iconName || '').toUpperCase();
          const tid = String(d.targetId || '').toLowerCase();
          const isSignIn = !!(d.navigationEndpoint?.signInEndpoint || d.onTap?.innertubeCommand?.signInEndpoint || btn.querySelector('a[href]'));
          const isCreate = !isSignIn && (
            /^(ADD|VIDEO_CALL|CREATE|UPLOAD)/.test(icon) ||
            tid.includes('create') ||
            (btn.tagName === 'YTD-BUTTON-RENDERER' && !!btn.querySelector('button'))
          );
          const role = isCreate ? 'create' : '';
          if (btn.getAttribute('ytt-role') !== role) btn.setAttribute('ytt-role', role);
        }
      }
    }
  }

  // ---------- page loop ----------
  // A few cheap lookups once a second; nothing runs while the bar is already in place.
  // The timer is stopped while the tab is hidden (a background tab then wakes for nothing), and one
  // check runs as soon as it's shown again.
  function tick() {
    if (document.hidden || S.enabled === false) return;
    if (S.hideGuideShorts || S.hideGuideYourChannel || S.hideCreate) tagGuide();
    ensureBar();
    theaterTick();
    if (perRowN) orderGrid();
  }
  let loop = null;
  function setLoop(e) {
    if (document.hidden) { clearInterval(loop); loop = null; }
    else if (!loop) { loop = setInterval(tick, 1000); if (e) tick(); }
  }
  document.addEventListener('visibilitychange', setLoop);
  setLoop();
  document.addEventListener('yt-navigate-finish', () => {
    if (S.enabled === false) return;
    setTimeout(() => { if (S.enabled === false) return; ensureBar(); theaterTick(); openExplore(); if (perRowN) orderGrid(true); }, 300);
  });

  // Apply cached settings right away; content.js sends the stored ones a moment later.
  applySettings();
})();
