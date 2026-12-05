# Store listing: More Settings for YouTube

Copy these into the fields on addons.mozilla.org when you submit.

## Name
More Settings for YouTube

## Summary (max 250 characters)
One-click transcript copy, speed past 2×, keyboard fixes, a bigger theater mode, less clutter and a lighter YouTube. Turn on only what you want.

## Description
(AMO joins plain lines into one paragraph, so the list uses Markdown "- " bullets with blank lines around it.)

The YouTube settings you wish it had. Turn on only what you want.

- **Copy any transcript** in one click: a Transcript button next to Subscribe, the popup, or Alt+Shift+T
- **Speed past 2×**, beyond YouTube's limit, with Shift+. and Shift+,
- **Keyboard fixes**, like number keys no longer jumping through the video and Shift+/ closing the shortcut list again
- **Bigger theater mode** that fills the window
- **Hide clutter** like Shorts, the Create button, the bell and sidebar links you never use
- **Video grid** controls: choose how many videos sit in a row on Home, Subscriptions and channels, and how big the text under them is
- **Lighter YouTube** with fewer effects to draw
- **Power button** that turns everything off at once

No data collected. Settings stay in your browser. The only requests it makes are to youtube.com, to fetch the transcript of the video you're copying.

Unofficial. Not made by or affiliated with YouTube or Google. YouTube is a trademark of Google LLC.

## Categories
Appearance, Photos, Music & Videos

## Tags
youtube, transcript, playback speed, keyboard shortcuts, theater mode, shorts

## Support
Email or website: add your own if you want people to be able to reach you.

## Privacy
This add-on collects no data. Settings are stored in Firefox on your own computer. The only network requests are to youtube.com, made when you copy a transcript, to fetch that video's transcript.

(In the submission form, answer that it does not collect or transmit personal data. The manifest already declares `data_collection_permissions: none`.)

## Notes for the reviewer
- Version `1.0.21`. No build step and no minified code. The files you upload (`dist/firefox.zip`) are the plain source.
- `page.js` runs in YouTube's page (manifest `world: "MAIN"`) so it can use the player's own controls (speed, captions, volume) and YouTube's transcript API. It builds all its UI with DOM methods, with no innerHTML.
- To fetch a transcript, `page.js` reads YouTube's SAPISID cookie and builds the same SAPISIDHASH header YouTube's own page sends to `/youtubei/v1/`. The cookie and header only go to www.youtube.com, nowhere else.
- `content.js` runs in the isolated world: it owns `storage.local` settings, relays messages between the popup / `background.js` and `page.js`, and provides the `clipboardWrite` fallback (gated to a short window after a trusted Transcript button click or the Alt+Shift+T shortcut) when `page.js` cannot write to the clipboard directly.
- `background.js` only handles the Alt+Shift+T shortcut.
- `popup.js` checks `permissions.contains` for `https://www.youtube.com/*` and offers a "Grant access" button (`permissions.request`) if site access was revoked.
- Permissions: `storage` for settings, `clipboardWrite` to copy transcripts, and access to www.youtube.com only.

## Screenshots (1280×800)
`screenshots/1-transcript.png`, `2-playback.png`, `3-cleanup.png`, `4-speedups.png`:
1. Transcript tab & copy button.
2. Playback tab (speed past 2×, keyboard fixes).
3. Clean up tab (video grid, top bar, Shorts, sidebar).
4. Speed-ups tab (no blur, no animations, no ambient glow).

---

# Chrome Web Store

Paste these into the Chrome Web Store developer dashboard (https://chrome.google.com/webstore/devconsole). Upload `dist/chrome.zip` (build it with `python tools/build.py`).

The Chrome build's copy shortcut is **Alt+Shift+Y**, because Chrome keeps Alt+Shift+T for itself (it jumps to the toolbar) and won't give it to an extension. Firefox keeps Alt+Shift+T. The popup shows whichever key is set.

## Store listing tab

**Description** (plain text, no Markdown; paste as is)

The YouTube settings you wish it had. Turn on only what you want.

• Copy any transcript in one click: a Transcript button next to Subscribe, the popup, or Alt+Shift+Y
• Speed past 2×, beyond YouTube's limit, with Shift+. and Shift+,
• Keyboard fixes, like number keys no longer jumping through the video and Shift+/ closing the shortcut list again
• A bigger theater mode that fills the window
• Hide clutter like Shorts, the Create button, the bell and sidebar links you never use
• Choose how many videos sit in a row on Home, and how big the text under them is
• A lighter YouTube with fewer effects to draw
• A power button that turns everything off at once

No data collected. Settings stay in your browser. The only requests it makes are to youtube.com, to fetch the transcript of the video you're copying.

Unofficial. Not made by or affiliated with YouTube or Google. YouTube is a trademark of Google LLC.

Source code: https://github.com/TimWJT/more-settings-for-youtube

**Category:** Functionality & UI
**Language:** English

**Store icon (128x128):** `icons/icon-128.png`
**Screenshots (1280x800):** `screenshots/chrome/1-transcript.png`, `2-playback.png`, `3-cleanup.png`, `4-speedups.png` (made from the Chrome popup by `tools/store_shots.py`)
**Small promo tile (440x280):** `screenshots/chrome/promo-440x280.png`
**Marquee promo tile:** leave empty

**Official URL:** none
**Homepage URL:** https://github.com/TimWJT/more-settings-for-youtube
**Support URL:** https://github.com/TimWJT/more-settings-for-youtube/issues
**Mature content:** No

## Privacy practices tab

**Single purpose description**

Adds settings YouTube doesn't have: copy a video's transcript, play faster than 2×, fix keyboard shortcuts, a bigger theater mode and hiding parts of the YouTube page.

**Permission justification: storage**

Saves the user's settings (which features are on, max speed, remembered speed) in the browser so they stay the same next time. Nothing is synced or sent anywhere.

**Permission justification: clipboardWrite**

Copies the transcript of the current video to the clipboard when the user clicks the Transcript button, the popup's Copy button or the keyboard shortcut.

**Permission justification: host permission (www.youtube.com)**

The extension's scripts run on YouTube pages to add the Transcript button, the speed and keyboard features and to hide the page parts the user picked. To copy a transcript it asks youtube.com for that video's captions, the same request YouTube's own transcript panel makes. It runs on no other site.

**Are you using remote code?** No, I am not using remote code.

**Data usage:** tick **Authentication information** and **Website content**. Chrome counts data the extension handles even if it never leaves the browser: to copy a transcript it reads YouTube's own login cookie (SAPISID) to sign the same captions request YouTube's page makes, and it reads the video's captions. Neither is stored or sent anywhere but youtube.com.

Tick all three certifications:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** https://github.com/TimWJT/more-settings-for-youtube#privacy (always paste it)

## Distribution tab

**Visibility:** Public
**Distribution:** All regions

## Test instructions tab (optional, for the reviewer)

No login needed. Open any YouTube video with captions, for example https://www.youtube.com/watch?v=iG9CE55wbtY. Click the Transcript button next to Subscribe and paste: the transcript with title, channel and link is on the clipboard. Press Shift+. several times while it plays to go past 2×. No build step: the zip is plain, unminified source.
