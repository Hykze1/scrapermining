// Phase 1 column/repeating-element detection — thin orchestrator.
// Composes dom_grouper.js + field_extractor.js + group_scorer.js +
// section_finder.js + extraction_validator.js (all injected before this file
// in the same executeScript call). Holds no detection logic of its own.
//
// Returns ALL good sections on the page (e.g. separate "Top selling items"
// and "Flash Sales" carousels on a retail site are each their own section), not just one —
// the user picks which section to extract in the popup.

(async function detect() {
  const {
    findAllGoodSections,
    extractFieldsFromRecord,
    isValidExtraction,
    extractProductDetail,
  } = window.ScraperMining;

  // Top-level safety net: whatever goes wrong below (including inside
  // findAllGoodSections/extractProductDetail themselves), always resolve to
  // a well-formed result rather than letting an uncaught error propagate out
  // of executeScript as an undefined result with no explanation.
  try {
    return await runDetection();
  } catch (err) {
    return { sections: [], valid: false, reason: "error", message: String(err && err.message) };
  }

  async function runDetection() {
  try {
    if (window.ScraperMining.dismissCookieBanner) {
      window.ScraperMining.dismissCookieBanner();
    }
  } catch {
    // Never let an overlay-dismissal failure block detection itself.
  }
  try {
    if (window.ScraperMining.dismissPromoModal) {
      window.ScraperMining.dismissPromoModal();
    }
  } catch {
    // Same as above.
  }

  // Many homepages (e.g. Konga) only mount most of their carousel sections
  // once the user scrolls near them — scan the DOM as-is immediately after
  // load and most sections simply aren't there yet to find. But scrolling is
  // itself a risk on some sites (virtualized carousels that unmount
  // off-screen cards, layout quirks, etc.), so: capture a baseline BEFORE
  // scrolling, try the scroll, and only keep the post-scroll result if it
  // found at least as much as the baseline — otherwise fall back to what was
  // there to begin with. A thrown error during the scroll attempt is caught
  // and treated the same way: fall back to the baseline, never let a lazy
  // -load failure break detection entirely.
  const candidatesBeforeScroll = findAllGoodSections();
  const totalRecords = (list) => list.reduce((sum, c) => sum + c.children.length, 0);

  let candidates = candidatesBeforeScroll;
  if (window.ScraperMining.triggerLazyLoad) {
    try {
      await window.ScraperMining.triggerLazyLoad();
      const candidatesAfterScroll = findAllGoodSections();
      // Compare total records across all sections, not just section count —
      // a site whose carousel virtualizes/unmounts off-screen cards while
      // scrolling could keep the same number of sections but with fewer
      // records in each, which a section-count-only check would miss.
      if (
        candidatesAfterScroll.length >= candidatesBeforeScroll.length &&
        totalRecords(candidatesAfterScroll) >= totalRecords(candidatesBeforeScroll)
      ) {
        candidates = candidatesAfterScroll;
      }
    } catch {
      candidates = candidatesBeforeScroll;
    }
  }

  const sections = [];
  // Parallel array of the raw DOM candidate behind each entry in `sections`
  // (null for the synthetic "Product Detail" entry below), kept on window so
  // a later executeScript call in the same tab (e.g. the "Scrape Full
  // Section" carousel-expansion fallback) can re-reach the live DOM nodes —
  // results returned from executeScript must be serializable, so the nodes
  // themselves can't travel back to the popup directly.
  const sectionCandidates = [];

  for (const candidate of candidates) {
    const records = candidate.children.map(extractFieldsFromRecord);
    if (!isValidExtraction(records)) continue;

    const columnSet = new Set();
    records.forEach((r) => Object.keys(r).forEach((k) => columnSet.add(k)));

    sections.push({
      label: candidate.label,
      sourceUrl: candidate.sourceUrl || null,
      columns: Array.from(columnSet),
      records,
    });
    sectionCandidates.push(candidate);
  }

  // A single product detail page (not a listing) has no repeating section
  // for findAllGoodSections() to find — it's one record with many labeled
  // fields, so it's detected and extracted separately. When real repeating
  // sections WERE found (e.g. a retail homepage with several carousels),
  // require structured data before trusting the heuristics-only path, since
  // such pages almost always have some stray price/discount/stock text
  // somewhere that would otherwise false-positive as a "detail page".
  const detail = extractProductDetail(sections.length > 0);
  if (detail) {
    sections.unshift({
      label: "Product Detail",
      columns: Object.keys(detail),
      records: [detail],
      isSingleProductDetail: true,
    });
    sectionCandidates.unshift(null);
  }

  window.ScraperMining.__sectionCandidates = sectionCandidates;

  if (sections.length === 0) {
    return { sections: [], valid: false, reason: "no_repeating_group" };
  }

  return { sections, valid: true };
  }
})();
