// Scores candidate groups (from dom_grouper.js) by field richness (from
// field_extractor.js) and picks the best one. Single responsibility:
// selection logic only.

window.ScraperMining = window.ScraperMining || {};

// Score a candidate group by *field richness*, not raw member count. A
// nav list of 50 bare links scores low (no price signal, no image); a
// product grid of 20 cards with prices/images scores high. This is what
// actually distinguishes real content from navigation/boilerplate.
// A link list with no image/price AND very short per-item text (e.g. a
// language switcher: "العربية", "Español", one word each) is link-farm/nav
// content, not real records — even though it isn't wrapped in a literal
// <nav>/<aside> tag, which is what looksLikeNavContainer alone can miss.
const NAV_LIKE_MAX_AVG_TEXT_LENGTH = 15;

// Filter sidebars ("Brand", "Condition", "Price range"...) and cookie-consent
// banners almost always render as checkboxes/radio buttons/toggle controls —
// a pattern real content records never share, regardless of site-specific
// class naming (which varies/is A-B tested and can't be matched reliably by
// name alone, unlike the BBC language-dropdown case).
function looksLikeFormControlGroup(sample) {
  const withFormControl = sample.filter(
    (el) => el.querySelector('input[type="checkbox"], input[type="radio"]')
  ).length;
  return withFormControl / sample.length >= 0.5;
}

window.ScraperMining.scoreGroup = function scoreGroup(candidate) {
  const { looksLikeNavContainer, extractFieldsFromRecord } = window.ScraperMining;
  if (looksLikeNavContainer(candidate.parent)) return -1;

  const sample = candidate.children.slice(0, 10);
  if (looksLikeFormControlGroup(sample)) return -1;

  const fields = sample.map(extractFieldsFromRecord);
  const withPrice = fields.filter((f) => f["Price"]).length;
  const withImage = fields.filter((f) => f["Image"]).length;
  const signalRatio = (withPrice + withImage) / sample.length;

  if (signalRatio === 0) {
    const avgTextLength =
      fields.reduce((sum, f) => sum + (f["Text"] || "").length, 0) / sample.length;
    if (avgTextLength < NAV_LIKE_MAX_AVG_TEXT_LENGTH) return -1;
  }

  // Price is the strongest real-content signal; weight it heavily, then
  // let member count break ties among similarly-signalled groups.
  return signalRatio * 100 + Math.min(candidate.children.length, 50);
};

window.ScraperMining.findBestRepeatingGroup = function findBestRepeatingGroup() {
  const { findAllCandidateGroups, scoreGroup } = window.ScraperMining;
  const candidates = findAllCandidateGroups();
  let best = null;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const score = scoreGroup(candidate);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
};
