// Dismisses a cookie-consent banner/modal if one is present. Single
// responsibility: this one small task only. Several sites (Jumia included)
// show this on first visit to a fresh browser profile/session, and during a
// multi-page "Scrape Full Section" crawl it can reappear per-navigation.
// The DOM/text underneath an overlay like this is still extractable even
// while it's showing, but dismissing it keeps the crawl's behavior closer to
// a normal user's session and avoids any site-specific JS that only runs
// after the banner is dismissed (e.g. some sites defer lazy-loading images
// until an overlay closes).

window.ScraperMining = window.ScraperMining || {};

const ACCEPT_TEXT_PATTERN = /^(accept all( cookies)?|accept cookies|accept|i agree|agree|allow all|got it|ok)$/i;

window.ScraperMining.dismissCookieBanner = function dismissCookieBanner() {
  const candidates = Array.from(document.querySelectorAll("button, a[role='button']"));
  const match = candidates.find((el) => ACCEPT_TEXT_PATTERN.test((el.textContent || "").trim()));
  if (match) {
    match.click();
    return true;
  }
  return false;
};
