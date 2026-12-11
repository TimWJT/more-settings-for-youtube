// More Settings for YouTube - keyboard shortcut (default Alt+Shift+T in Firefox, Alt+Shift+Y in Chrome; change it in Firefox at about:addons > gear > Manage Extension Shortcuts, in Chrome at chrome://extensions/shortcuts).
// Chrome runs this as a service worker and names the API `chrome`.
globalThis.browser ??= chrome;
// Firefox for Android has no commands API (and no shortcuts), so skip it there instead of throwing.
browser.commands?.onCommand.addListener(async (command) => {
  if (command !== 'copy-transcript') return;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  try {
    await browser.tabs.sendMessage(tab.id, { type: 'copyNow' });
  } catch {
    // Not a YouTube tab.
  }
});
