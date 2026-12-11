// Tier 1 anti-bot handling: passive Cloudflare-style interstitial detection + wait.
// Runs before detection modules in the same executeScript call. No clicking/interaction —
// just polls the page for known interstitial markers and waits for it to clear.
//
// False-positive guard: a real page can legitimately mention "cloudflare" in its
// own content, so detection leans on structural signals (near-empty body + title
// marker) rather than a bare substring match on the whole page text.

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.waitOutInterstitial = async function waitOutInterstitial() {
  const INTERSTITIAL_TITLE_MARKERS = [
    "just a moment",
    "checking your browser",
    "attention required",
  ];
  const MAX_WAIT_MS = 15000;
  const POLL_INTERVAL_MS = 1000;
  const MAX_BODY_CHARS_FOR_INTERSTITIAL = 2000; // real pages are rarely this short

  function looksLikeInterstitial() {
    const title = (document.title || "").toLowerCase();
    const bodyLen = document.body ? document.body.innerText.trim().length : 0;
    const titleHit = INTERSTITIAL_TITLE_MARKERS.some((m) => title.includes(m));
    return titleHit && bodyLen < MAX_BODY_CHARS_FOR_INTERSTITIAL;
  }

  const start = Date.now();
  while (looksLikeInterstitial() && Date.now() - start < MAX_WAIT_MS) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  // If it never clears, detection just runs against whatever page is left —
  // Phase 1 does not attempt Tier 2 (interactive) solving.
};

// Self-invoke immediately on injection (matches prior tier1_wait.js behaviour);
// detect.js is injected in the same executeScript call right after this file,
// so this must resolve before that file's top-level code runs.
window.ScraperMining.waitOutInterstitial();
