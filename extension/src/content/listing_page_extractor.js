// Extracts ALL records from a dedicated listing/catalog page (not a
// multi-section homepage) — e.g. the page a homepage section's "view all"
// link leads to, such as Jumia's /mlp-clearance-sale/ with 291 products
// across several pages. Single responsibility: find the one best-scoring
// repeating group on THIS page and extract it, plus report pagination info
// for the caller to follow. Reuses dom_grouper.js + group_scorer.js +
// field_extractor.js + pagination.js (all injected before this file) rather
// than duplicating their logic.

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.extractListingPage = async function extractListingPage() {
  const { findAllCandidateGroups, scoreGroup, extractFieldsFromRecord, isValidExtraction } =
    window.ScraperMining;

  const dismissedCookieBanner =
    window.ScraperMining.dismissCookieBanner && window.ScraperMining.dismissCookieBanner();
  const dismissedPromoModal =
    window.ScraperMining.dismissPromoModal && window.ScraperMining.dismissPromoModal();
  if (dismissedCookieBanner || dismissedPromoModal) {
    // Give the overlay's close animation/removal a moment to settle before
    // scanning the DOM, in case it was briefly intercepting layout/clicks.
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  const scored = findAllCandidateGroups()
    .map((c) => ({ ...c, score: scoreGroup(c) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);

  // A page can legitimately have more than one good-scoring listing grid
  // (e.g. jiji.ng/services has both a vendor grid and separate ad listings) —
  // picking the single highest-scoring one can grab the wrong grid for the
  // section the user actually asked to crawl. When the caller told us roughly
  // how many records that section had (via window.__smExpectedRecordCount,
  // set just before this script runs), prefer whichever candidate's size is
  // closest to that instead of blindly taking the top score. No hint set
  // (e.g. the original single-listing-page "view all" crawl path) falls back
  // to the exact original behavior.
  const expectedCount = window.__smExpectedRecordCount;
  let best;
  if (typeof expectedCount === "number" && expectedCount > 0 && scored.length > 1) {
    // Only let count-proximity disambiguate among candidates that are
    // already near the top score (e.g. two equally plausible "Sort"-labeled
    // grids) — never let it override a clearly best-scoring, much larger
    // grid just because a small noise candidate happens to match the
    // original (often small, carousel-preview) count more closely.
    const topScore = scored[0].score;
    const contenders = scored.filter((c) => c.score >= topScore * 0.7);
    best = contenders.slice().sort((a, b) => {
      const diffA = Math.abs(a.children.length - expectedCount);
      const diffB = Math.abs(b.children.length - expectedCount);
      if (diffA !== diffB) return diffA - diffB;
      return b.score - a.score;
    })[0];
  } else {
    best = scored[0];
  }

  if (!best) {
    return { records: [], pagination: { type: "none" } };
  }

  const records = best.children.map(extractFieldsFromRecord);
  if (!isValidExtraction(records)) {
    return { records: [], pagination: { type: "none" } };
  }

  const pagination = window.ScraperMining.detectPagination
    ? window.ScraperMining.detectPagination()
    : { type: "none" };

  return { records, pagination };
};

// Preserve the same "inject via files: [...] and read the last file's
// completion value as the executeScript result" pattern used elsewhere
// (e.g. detect.js, pagination.js) rather than requiring a separate call.
window.ScraperMining.extractListingPage();
