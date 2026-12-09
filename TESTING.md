# Firefox test checklist (before AMO submit)

Load: `about:debugging#/runtime/this-firefox` > Load Temporary Add-on > pick `manifest.json`.
Use your normal profile (signed in to YouTube). Keep DevTools console open for errors.

## Popup
- [ ] Opens fast, all 5 tabs switch (click and ←/→ keys), last tab is remembered.
- [ ] Red header wash + green controls look right in light and dark Firefox theme.
- [ ] Every switch saves: flip it, close popup, reopen, still flipped.
- [ ] Max speed −/+ stops at 1× and 16×; step dropdown saves.
- [ ] Copy transcript / Without timestamps from the popup works; on a non-video tab says "Open a YouTube video first."
- [ ] Power button off: everything on YouTube goes back to normal (no Transcript button, keys and speed are YouTube's own), the popup greys out and says "Off. Nothing is changed on YouTube." No Reload button: the mic comes back without one. Power on again: all back.
- [ ] Power off, then Alt+Shift+T on a video: nothing is copied.

## Speed
- [ ] Shift+. past 2× up to max; Shift+, back down; overlay shows.
- [ ] Double-press on: one press above 2× shows "press again", second press within 0.5s goes up.
- [ ] Remember speed: set 2.5×, open another video, it starts at 2.5×. Not applied during ads.
- [ ] Hover a thumbnail on Home, then open a video: saved speed is unchanged (fixed bug).

## Keys (on /watch)
- [ ] C toggles captions with no control bar pop-up; "Captions on/off" shows. Video without captions shows "No captions".
- [ ] M mutes/unmutes quietly. Click the video, then ↑/↓ change volume by 5 quietly; ↑/↓ without video focus still scroll.
- [ ] Mute or change volume with M / ↑ ↓, then open a video in a new tab: it keeps that mute and volume.
- [ ] Typing C/M/digits in search or a comment box types normally.
- [ ] 0–9 (top row and numpad) don't seek. NumLock off: numpad arrows, Home/End etc. don't seek either (blocked on video pages). Shift+/ opens and closes the shortcut list.
- [ ] V does nothing on a video (normal and fullscreen). Block V off: V opens the suggested videos grid again.
- [ ] Mouse at the far right edge (left edge does nothing), in fullscreen and normal view: Space, ←/→, C, M work with no bar, title, middle icon or seek arrows, and captions don't move. Small labels still show for speed, volume and captions. Pausing shows nothing (no title, no icon). Pause badge switch on: small ❚❚ bottom-left while paused, gone when playing. Move the mouse back over the video and the controls come back. Switch off: old behaviour.

## Player
- [ ] Fullscreen: throw the mouse into the very bottom-right corner of the screen: the exit-fullscreen button lights up with its tooltip, and a click leaves fullscreen. Mouse at the right edge higher up still hides the controls.
- [ ] Theater fills the window, no cropping; Reset each video: next video starts normal, no flash.
- [ ] Channel logo (Subscribe watermark) in the video's bottom-right corner is gone; comes back when switched off.
- [ ] The (i) info button at the top right of the video (and its "More from..." pop-out) is gone; comes back when switched off.
- [ ] Fullscreen side buttons hidden.
- [ ] Fullscreen: wheel/touchpad does nothing, no scrollbar, no more-videos grid. ⚙ quality menu still scrolls. Exit fullscreen: page scrolls normally.
- [ ] Let a video finish (autoplay off), in normal view and fullscreen: the suggested videos show. Hide videos at the end on: nothing shows.

## Clean up / Speed-ups
- [ ] Create, bell, mic hidden; sidebar items hidden (full and mini sidebar), including Playables, Memberships, Report history and the About/Terms/© links at the bottom.
- [ ] Videos per row (Clean up tab): − goes down to Default, + up to 8. Home, Subscriptions and a channel's Videos tab show that many per row, titles and avatars shrink along, rows line up. Default or power off: YouTube's own layout again. With a number set, the Shorts shelf (and other full-width sections) stays about where YouTube put it, but only after a full row of videos (no short row above it). Scrolling still loads more, and later shelves also land after full rows. With Hide Shorts on too, rows stay full.
- [ ] Text size (under Videos per row): − down to 70%, + up to 160%, 100% shows "Default". Titles, channel names and views under the grid videos grow/shrink, thumbnails don't. Works with and without a per-row number. Default or power off: YouTube's own size.
- [ ] Promos: YouTube's own banners on Home ("Get Chrome", Premium) never show while the add-on is on, and the rows around where they were are full. Power off: they come back.
- [ ] Shorts hidden in feeds / search only when those switches are on. Other search shelves (e.g. "People also watched") still show.
- [ ] YouTube in another language (avatar menu > Language): Shorts and Downloads still hidden in the full and mini sidebar.
- [ ] No blur: top bar and menus solid, readable in dark mode.
- [ ] No animations (after reload): theater and page changes instant, nothing stuck half-open.
- [ ] No ambient: no glow behind player.
- [ ] Hover previews still play on Home and search.

## Transcript (regression)
- [ ] Button by Subscribe, Alt+Shift+T, Shift-click: all copy; transcript panel never appears.

## Chrome (2026-12-04)
`python tools/build.py && python tools/test_chrome.py`: 64 checks pass in Chrome 158 on live YouTube, logged out
(service worker starts, Transcript button copies with header and timestamps, popup transcript request, Shift+. to 2.5×,
Shift+, back, remembered speed saved, 0-9 blocked, Shift+/ opens and closes, bigger theater, Alt+Shift+Y registered and its
copy message works, all 38 popup switches/checkboxes reach the page, max speed, step, videos per row, text size,
power off/on, other sites untouched, no popup errors).
Not tested in Chrome: signed in, fullscreen features (a script can't enter fullscreen), pressing the real Alt+Shift+Y key
(headless Chrome doesn't fire extension shortcuts; the message it sends was tested), the popup's Copy button on a video tab
(the popup opened as a tab sees itself as the active tab; its request to the page was tested), Shorts pages, edge-of-screen mouse features.
