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

  const best = findAllCandidateGroups()
    .map((c) => ({ ...c, score: scoreGroup(c) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)[0];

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
