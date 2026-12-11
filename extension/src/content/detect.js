// Phase 1 column/repeating-element detection — thin orchestrator.
// Composes dom_grouper.js + field_extractor.js + group_scorer.js +
// section_finder.js + extraction_validator.js (all injected before this file
// in the same executeScript call). Holds no detection logic of its own.
//
// Returns ALL good sections on the page (e.g. separate "Top selling items"
// and "Flash Sales" carousels on a retail site are each their own section), not just one —
// the user picks which section to extract in the popup.

(function detect() {
  const {
    findAllGoodSections,
    extractFieldsFromRecord,
    isValidExtraction,
    extractProductDetail,
  } = window.ScraperMining;

  const candidates = findAllGoodSections();
  const sections = [];

  for (const candidate of candidates) {
    const records = candidate.children.map(extractFieldsFromRecord);
    if (!isValidExtraction(records)) continue;

    const columnSet = new Set();
    records.forEach((r) => Object.keys(r).forEach((k) => columnSet.add(k)));

    sections.push({ label: candidate.label, columns: Array.from(columnSet), records });
  }

  // A single product detail page (not a listing) has no repeating section
  // for findAllGoodSections() to find — it's one record with many labeled
  // fields, so it's detected and extracted separately.
  const detail = extractProductDetail();
  if (detail) {
    sections.unshift({ label: "Product Detail", columns: Object.keys(detail), records: [detail] });
  }

  if (sections.length === 0) {
    return { sections: [], valid: false, reason: "no_repeating_group" };
  }

  return { sections, valid: true };
})();
