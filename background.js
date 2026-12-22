"use strict";

browser.browserAction.onClicked.addListener(async (tab) => {
  try {
    // Both files guard against being injected twice.
    await browser.tabs.executeScript(tab.id, { file: "zip.js" });
    await browser.tabs.executeScript(tab.id, { file: "panel.js" });
  } catch (err) {
    // about: pages, addons.mozilla.org and reader view refuse injection.
    console.warn("Image Downloader cannot run on this page:", err.message);
  }
});

browser.runtime.onMessage.addListener(async (msg, sender) => {
  if (msg.type === "scan") {
    const perFrame = await browser.tabs.executeScript(sender.tab.id, {
      file: "collect.js",
      allFrames: true,
    });
    return perFrame.flat().filter(Boolean);
  }

  // Fallback for images the page itself may not fetch (cross-origin, no CORS).
  if (msg.type === "fetch") {
    const res = await fetch(msg.url, {
      credentials: "include",
      cache: "force-cache",
      referrer: msg.referrer,
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.blob();
  }
});
