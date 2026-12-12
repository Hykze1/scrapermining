// Fallback for a section with no discoverable "view all" link: try to
// reveal more cards in place by scrolling/clicking the carousel widget's own
// controls, since many storefront carousels (including Jumia's) lazy-render
// additional cards only once their scroll container moves or a "next" arrow
// is used. Single responsibility: in-place expansion attempts only — no
// navigation, no field extraction (that's field_extractor.js's job, called
// again by the caller after each attempt).

window.ScraperMining = window.ScraperMining || {};

const CAROUSEL_NEXT_SELECTORS = [
  '[class*="next" i]',
  '[aria-label*="next" i]',
  ".rot-bnr-track",
  "[data-glr]",
];

function findScrollableAncestor(el) {
  let node = el;
  for (let hops = 0; hops < 5 && node; hops++, node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 10) return node;
  }
  return null;
}

function clickNextControls(root) {
  let clicked = false;
  for (const selector of CAROUSEL_NEXT_SELECTORS) {
    const el = root.querySelector(selector);
    if (el && typeof el.click === "function") {
      el.click();
      clicked = true;
    }
  }
  return clicked;
}

// attempts: how many scroll/click rounds to try before giving up.
// Returns true if the round-trip changed the child count (i.e. something
// new may have rendered), so the caller knows whether to keep trying.
window.ScraperMining.attemptCarouselExpansion = async function attemptCarouselExpansion(
  containerEl,
  attempts = 3
) {
  const scrollable = findScrollableAncestor(containerEl) || containerEl;
  let lastCount = containerEl.children.length;

  for (let i = 0; i < attempts; i++) {
    scrollable.scrollLeft += scrollable.clientWidth;
    scrollable.dispatchEvent(new Event("scroll", { bubbles: true }));
    clickNextControls(containerEl.closest("section") || containerEl.parentElement || containerEl);

    await new Promise((resolve) => setTimeout(resolve, 400));

    const newCount = containerEl.children.length;
    if (newCount <= lastCount) break;
    lastCount = newCount;
  }

  return lastCount;
};

// Entry point for the popup's "Scrape Full Section" action when a section
// has no sourceUrl to navigate to. Re-reaches the live DOM candidate stashed
// by detect.js (see detect.js for why a cache is needed here), attempts
// in-place expansion, then re-extracts records from whatever is now present.
window.ScraperMining.expandSectionInPlace = async function expandSectionInPlace(sectionIndex) {
  const candidate = (window.ScraperMining.__sectionCandidates || [])[sectionIndex];
  if (!candidate) {
    return { records: [], expanded: false };
  }

  const beforeCount = candidate.children.length;
  await window.ScraperMining.attemptCarouselExpansion(candidate.parent);

  // Re-filter the parent's current children by the same class signature
  // dom_grouper.js matched originally — candidate.parent.children includes
  // ALL of the parent's children, not just the repeating cards, and
  // expansion may have added more matching cards since candidate was built.
  const classSignature = window.ScraperMining.classSignature;
  const matching = Array.from(candidate.parent.children).filter(
    (el) => classSignature(el) === candidate.sig
  );

  const records = matching.map(window.ScraperMining.extractFieldsFromRecord);
  return { records, expanded: matching.length > beforeCount };
};
