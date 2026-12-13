# More Settings for YouTube

A Firefox and Chrome extension that adds the settings YouTube doesn't give you: one-click transcript copy, speeds past 2×, keyboard fixes, a bigger theater mode and less clutter.

**[Install from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/more-settings-for-youtube/)** (Firefox 140 or later) · **[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/chjdhoomifdfeolfajonpjgdcklnnnde)**

![Transcript button next to Subscribe](screenshots/1-transcript.png)

![Playback settings in the popup](screenshots/2-playback.png)

![Clean-up settings in the popup](screenshots/3-cleanup.png)

## Features

Every feature is a switch in the toolbar popup (titled "YouTube Settings"). Turn on only what you want.

- **Copy any transcript**: a Transcript button next to Subscribe copies it with timestamps. Shift-click copies it without. You can also copy from the popup or with Alt+Shift+T. If the transcript panel stops loading before the add-on can confirm the end, choose **Copy partial transcript** to keep the available rows or try again.
- **Speed past 2×**, up to your own maximum (default 2.5×, up to 16×), with an on-screen speed label. Speed is remembered between videos.
- **Keyboard fixes**: number keys no longer jump through the video, V no longer opens the suggested videos grid, and C, arrow keys and M no longer pop up the progress bar.
- **Bigger theater mode** that fills the browser window under YouTube's header. With "Reset each video" on, each new video starts in normal view: the add-on sets YouTube's own `wide` cookie (which remembers theater mode) back to 0.
- **Videos per row** (2 to 8) on Home, Subscriptions and channel pages, and **Text size** for the titles, channels and views under those videos.
- **Hide clutter**: Shorts, end-of-video suggestions, the channel logo on the video, the Create button, the notifications bell, voice search and sidebar items (each its own switch). While the add-on is on, YouTube's own promo banners in the feed ("Get YouTube Premium" and similar) are always hidden.
- **Lighter YouTube**: no see-through blur, no animations and no ambient glow behind the video.
- **Calm fullscreen**: no scrolling, no "more videos" grid and no like/share buttons.

## Keyboard shortcuts

| Keys | What it does |
|---|---|
| Alt+Shift+T (Firefox), Alt+Shift+Y (Chrome) | Copy the transcript (change it in about:addons > gear menu > Manage Extension Shortcuts, or chrome://extensions/shortcuts) |
| Shift+. / Shift+, | Speed up / slow down, past 2× |
| Shift+/ | Opens YouTube's shortcut list, and now also closes it |

## Privacy

- Nothing leaves your browser except requests to youtube.com. Settings are stored in your browser on your own computer.
- A copy of your switch settings is also kept in youtube.com's site storage, so they apply before the page draws.
  It saves the player volume the same way YouTube does.
- Only runs on www.youtube.com.
- The only cookie it writes is YouTube's own `wide` cookie (theater mode on or off), and only when "Reset each video" is on.
- The only network requests go to youtube.com, when you copy a transcript, to fetch that video's transcript. To sign
  that request the same way YouTube's own page does, it reads YouTube's login cookie (SAPISID or `__Secure-3PAPISID`, whichever it finds first) on youtube.com. The
  cookie and the transcript are never stored or sent anywhere else.

## Report a problem

Open an issue on the [Issues page](https://github.com/TimWJT/more-settings-for-youtube/issues). Say what you expected, what happened, and your browser and its version.

## For developers

- Run from source: open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `manifest.json`. Reload any open YouTube tabs.
- Build both packages: `python tools/build.py` writes `releases/firefox/<version>.zip` and `releases/chrome/<version>.zip` (plus `dist/chrome/` for Chrome's **Load unpacked**). Same code; only Chrome's `manifest.json` differs (no Firefox-only keys, PNG icons from `icons/`, background as a service worker, a shorter description, copy key Alt+Shift+Y). `settings.js` and `background.js` map `browser` to `chrome`. The files left out are listed in `web-ext-config.mjs`.
- Test the Chrome build: `python tools/test_chrome.py` loads `dist/chrome` into Chrome with a throwaway profile and checks the transcript copy, speed keys, 0-9 block, Shift+/, theater, every popup switch and the power button on live YouTube (logged out). `python tools/store_shots.py` makes the Chrome Web Store screenshots.
- Files: `page.js` runs in YouTube's page (keys, speed, theater, transcript, button). `background.js` handles Alt+Shift+T. `content.js` bridges settings storage, clipboard and the popup. `settings.js` holds the defaults (`page.js` has its own copy; keep them in sync).
- The transcript is fetched four ways, falling back in order: YouTube's transcript API, the caption file the player already downloaded, the player's caption track, then YouTube's own transcript panel opened off-screen. The browser console (F12) logs which one worked.
- Design notes are in [docs/NOTES.md](docs/NOTES.md) and test steps in [docs/TESTING.md](docs/TESTING.md).

## Licence

All Rights Reserved. The source is public so it can be read and reviewed. See [LICENSE](LICENSE).

Not affiliated with YouTube or Google.
