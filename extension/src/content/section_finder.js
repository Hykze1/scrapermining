// Finds ALL good repeating-element sections on a page (not just the single
// best one) — e.g. a retail homepage can have distinct carousels ("Top
// selling items", "Flash Sales") that are each their own valid section.
// Single responsibility: multi-section discovery + labeling + de-duplication,
// built on top of dom_grouper.js + group_scorer.js.

window.ScraperMining = window.ScraperMining || {};

const VIEW_ALL_TEXT_PATTERN = /^(view all|see all|shop all|view more|show all)\b/i;

// A heading wrapped in (or containing) a link is usually the section's own
// "view all" / "see more" destination — e.g. a "Clearance Sale" homepage
// carousel heading links to the full /mlp-clearance-sale/ listing page. A
// dedicated "View All" sibling link near the heading is the other common
// pattern. Either gives us a URL to crawl for the section's full record set.
function findSourceUrlNear(heading) {
  if (!heading) return null;

  const headingLink = heading.matches("a") ? heading : heading.querySelector("a[href]");
  if (headingLink && headingLink.href) return headingLink.href;

  const container = heading.closest("header") || heading.parentElement;
  if (container) {
    const viewAllLink = Array.from(container.querySelectorAll("a[href]")).find((a) =>
      VIEW_ALL_TEXT_PATTERN.test((a.textContent || "").trim())
    );
    if (viewAllLink) return viewAllLink.href;
  }

  return null;
}

// Not every site marks its section title up as an actual h1-h4 — some
// (e.g. Konga) just style a plain <div>/<span> to look like a heading. When
// no semantic heading tag is present, fall back to the first short, leaf-ish
// piece of text in the sibling that isn't itself a "view all" link — that's
// usually the title sharing a header row with the view-all link (e.g.
// "Today's Deals - Unbeatable PriceSee all items" is really a title leaf
// plus a separate "See all items" link leaf side by side).
const HEADING_LIKE_MAX_TEXT_LENGTH = 60;

function findHeadingLikeText(sibling) {
  const leaves = Array.from(sibling.querySelectorAll("*")).filter(
    (n) => n.children.length === 0
  );
  const candidate = leaves.find((n) => {
    const text = n.textContent.trim();
    return (
      text.length > 0 &&
      text.length <= HEADING_LIKE_MAX_TEXT_LENGTH &&
      !VIEW_ALL_TEXT_PATTERN.test(text)
    );
  });
  return candidate ? candidate.textContent.trim() : null;
}

// Walk up from a candidate group looking for the nearest preceding heading —
// that's usually the section's human-readable name ("Flash Sales", etc) —
// and, alongside it, any "view all"/full-listing link for the section.
window.ScraperMining.findLabelForGroup = function findLabelForGroup(candidate) {
  let node = candidate.parent;
  for (let hops = 0; hops < 4 && node; hops++) {
    let sibling = node.previousElementSibling;
    while (sibling) {
      const heading = sibling.matches("h1,h2,h3,h4")
        ? sibling
        : sibling.querySelector("h1,h2,h3,h4");
      if (heading && heading.textContent.trim()) {
        return { label: heading.textContent.trim(), sourceUrl: findSourceUrlNear(heading) };
      }
      const headingLikeText = findHeadingLikeText(sibling);
      if (headingLikeText) {
        return { label: headingLikeText, sourceUrl: findSourceUrlNear(sibling) };
      }
      sibling = sibling.previousElementSibling;
    }
    node = node.parentElement;
  }
  return null;
};

// Some homepages (e.g. Konga) genuinely have 20+ distinct real carousels —
// an arbitrary low cap here would silently drop real sections rather than
// let the user choose among all of them, so this is generous rather than
// tight; de-duplication above is what keeps the list free of noise, not
// this limit.
window.ScraperMining.findAllGoodSections = function findAllGoodSections(maxSections = 40) {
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

    const found = findLabelForGroup(candidate);
    const label = found?.label || `Section ${picked.length + 1}`;
    const sourceUrl = found?.sourceUrl || null;

    // A different nesting level around the same conceptual content (e.g. an
    // outer "quote" wrapper and an inner element within each quote) can both
    // score well and inherit the same nearest-heading label even though
    // their elements don't literally overlap by reference. Treat a repeat of
    // an already-picked label + record count as the same section.
    const isDuplicateLabel = picked.some(
      (p) => p.label === label && p.children.length === candidate.children.length
    );
    if (isDuplicateLabel) continue;

    picked.push({ ...candidate, label, sourceUrl });
    if (picked.length >= maxSections) break;
  }
  return picked;
};
