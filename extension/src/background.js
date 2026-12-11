// ScraperMining background service worker (Manifest V3).
// Phase 1: no server calls yet — all detection/extraction runs locally via content scripts.

chrome.runtime.onInstalled.addListener(() => {
  console.log("ScraperMining installed.");
});
