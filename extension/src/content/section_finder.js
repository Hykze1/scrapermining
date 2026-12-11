// Finds ALL good repeating-element sections on a page (not just the single
// best one) — e.g. a retail homepage can have distinct carousels ("Top
// selling items", "Flash Sales") that are each their own valid section.
// Single responsibility: multi-section discovery + labeling + de-duplication,
// built on top of dom_grouper.js + group_scorer.js.

window.ScraperMining = window.ScraperMining || {};

// Walk up from a candidate group looking for the nearest preceding heading —
// that's usually the section's human-readable name ("Flash Sales", etc).
window.ScraperMining.findLabelForGroup = function findLabelForGroup(candidate) {
  let node = candidate.parent;
  for (let hops = 0; hops < 4 && node; hops++) {
    let sibling = node.previousElementSibling;
    while (sibling) {
      const heading = sibling.matches("h1,h2,h3,h4")
        ? sibling
        : sibling.querySelector("h1,h2,h3,h4");
      if (heading && heading.textContent.trim()) {
        return heading.textContent.trim();
      }
      sibling = sibling.previousElementSibling;
    }
    node = node.parentElement;
  }
  return null;
};

window.ScraperMining.findAllGoodSections = function findAllGoodSections(maxSections = 8) {
  const { findAllCandidateGroups, scoreGroup, findLabelForGroup } = window.ScraperMining;

  const scored = findAllCandidateGroups()
    .map((c) => ({ ...c, score: scoreGroup(c) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);

  // De-duplicate nested/overlapping matches (e.g. a wrapper div and its inner
  // row both "matching" the same set of product cards) by skipping a
  // candidate that mostly reuses elements an already-picked section covers.
  const picked = [];
  for (const candidate of scored) {
    const overlapsExisting = picked.some((p) => {
      const existingSet = new Set(p.children);
      const overlapCount = candidate.children.filter((ch) =>
        existingSet.has(ch)
      ).length;
      return overlapCount / candidate.children.length > 0.5;
    });
    if (overlapsExisting) continue;

    const label = findLabelForGroup(candidate) || `Section ${picked.length + 1}`;

    // A different nesting level around the same conceptual content (e.g. an
    // outer "quote" wrapper and an inner element within each quote) can both
    // score well and inherit the same nearest-heading label even though
    // their elements don't literally overlap by reference. Treat a repeat of
    // an already-picked label + record count as the same section.
    const isDuplicateLabel = picked.some(
      (p) => p.label === label && p.children.length === candidate.children.length
    );
    if (isDuplicateLabel) continue;

    picked.push({ ...candidate, label });
    if (picked.length >= maxSections) break;
  }
  return picked;
};
