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

// Promo/marketing modals (e.g. Konga's "SHOP & WIN A CAR" popup) are a
// separate, unrelated kind of overlay from a cookie banner, but the fix is
// the same shape: find its close control and click it. Matched narrowly (a
// short, close-looking label or a recognized close attribute) so this never
// accidentally clicks into real page content.
const CLOSE_TEXT_PATTERN = /^[x×]$/i;
const CLOSE_ARIA_LABEL_PATTERN = /^close$/i;

window.ScraperMining.dismissCookieBanner = function dismissCookieBanner() {
  const candidates = Array.from(document.querySelectorAll("button, a[role='button']"));
  const match = candidates.find((el) => ACCEPT_TEXT_PATTERN.test((el.textContent || "").trim()));
  if (match) {
    match.click();
    return true;
  }
  return false;
};

// Many promo modals use an icon-only close control (an SVG "X" with no
// visible text and no aria-label at all) rather than a labeled button, so
// text/aria-label matching alone misses them. Fall back to: a small,
// icon-only button/link (no text of its own) inside a dialog-like overlay
// (role="dialog"/aria-modal, or a fixed/high-z-index container) — narrow
// enough to avoid misclicking into unrelated icon buttons elsewhere on the
// page, since it's scoped to an actual overlay container.
function findOverlayContainer() {
  return document.querySelector(
    "[role='dialog'], [aria-modal='true'], dialog[open]"
  );
}

function findIconOnlyCloseControl(root) {
  const candidates = Array.from(root.querySelectorAll("button, a, [role='button']"));
  return candidates.find((el) => {
    const text = (el.textContent || "").trim();
    if (text.length > 0) return false; // has visible text — not icon-only
    return el.querySelector("svg, img") != null;
  });
}

window.ScraperMining.dismissPromoModal = function dismissPromoModal() {
  const candidates = Array.from(
    document.querySelectorAll("button, a[role='button'], [role='button']")
  );
  const textMatch = candidates.find((el) => {
    const text = (el.textContent || "").trim();
    const ariaLabel = (el.getAttribute("aria-label") || "").trim();
    return CLOSE_TEXT_PATTERN.test(text) || CLOSE_ARIA_LABEL_PATTERN.test(ariaLabel);
  });
  if (textMatch) {
    textMatch.click();
    return true;
  }

  const overlay = findOverlayContainer();
  if (overlay) {
    const iconClose = findIconOnlyCloseControl(overlay);
    if (iconClose) {
      iconClose.click();
      return true;
    }
  }

  return false;
};
