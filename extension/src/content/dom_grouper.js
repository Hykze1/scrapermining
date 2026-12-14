// Finds candidate "repeating sibling group" structures on the page — the raw
// material group_scorer.js picks from. Single responsibility: structural
// discovery only, no scoring/field-extraction opinions here.

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.classSignature = function classSignature(el) {
  return el.tagName + "." + Array.from(el.classList).sort().join(".");
};

// Nav/menu-like containers are a common false positive (e.g. a sidebar
// category list) and should be deprioritised relative to real content grids.
window.ScraperMining.looksLikeNavContainer = function looksLikeNavContainer(parent) {
  const cls = (parent.className || "").toString().toLowerCase();
  if (parent.closest && parent.closest("nav, aside, footer")) return true;
  // Not restricted to UL/OL: a styled-components DIV like
  // "LanguageDropdown-styles__DropdownContentTableStyled..." (BBC's language
  // switcher) is exactly this kind of boilerplate wearing a different tag.
  return /nav|menu|sidebar|breadcrumb|dropdown|language-switch|lang-switch|locale-switch|cookie|consent|-cc-|modal/.test(
    cls
  );
};

// Masonry/Pinterest-style layouts (e.g. jiji.ng's listing grid) split what is
// really one record set across several sibling "column" wrapper elements —
// each column alone looks like a valid but incomplete candidate group (e.g.
// 8 of 23 real cards). Climbing from a candidate's parent, find an ancestor
// that is itself one of 2+ siblings sharing the same tag+class signature —
// that signature match across siblings (not a single-parent coincidence) is
// the signal that these are parallel "columns" of the same layout, not
// unrelated elements that merely look alike.
function climbToColumnSiblings(el, maxHops = 3) {
  let node = el;
  for (let hops = 0; hops < maxHops && node && node.parentElement; hops++) {
    const grandparent = node.parentElement;
    const sig = window.ScraperMining.classSignature(node);
    const siblings = Array.from(grandparent.children).filter(
      (sibling) => window.ScraperMining.classSignature(sibling) === sig
    );
    if (siblings.length >= 2) return siblings;
    node = grandparent;
  }
  return null;
}

window.ScraperMining.findAllCandidateGroups = function findAllCandidateGroups() {
  const classSignature = window.ScraperMining.classSignature;
  const candidates = [];

  document.querySelectorAll("body *").forEach((parent) => {
    if (parent.children.length < 3) return;
    const bySignature = new Map();
    for (const child of parent.children) {
      const sig = classSignature(child);
      if (!bySignature.has(sig)) bySignature.set(sig, []);
      bySignature.get(sig).push(child);
    }
    for (const [sig, children] of bySignature) {
      if (children.length >= 3) {
        candidates.push({ sig, children, parent });
      }
    }
  });

  // Additive pass: for each candidate that sits inside a "column" wrapper,
  // merge the same-signature descendants across all sibling columns into one
  // flattened candidate. Does not remove the original per-column candidates —
  // group_scorer.js's overlap-based de-duplication (section_finder.js) picks
  // the merged one (higher child count -> higher score) and skips the
  // individual columns on its own, so a normal single-column site (where this
  // never fires, since no 2+ identically-classed sibling wrappers exist) is
  // completely unaffected.
  const mergedSigsByAncestor = new Map();
  candidates.slice().forEach((c) => {
    const columnSiblings = climbToColumnSiblings(c.parent);
    if (!columnSiblings) return;
    const ancestor = columnSiblings[0].parentElement;
    if (!ancestor) return;

    if (!mergedSigsByAncestor.has(ancestor)) mergedSigsByAncestor.set(ancestor, new Set());
    const doneSigs = mergedSigsByAncestor.get(ancestor);
    if (doneSigs.has(c.sig)) return;
    doneSigs.add(c.sig);

    const mergedChildren = [];
    columnSiblings.forEach((col) => {
      Array.from(col.querySelectorAll("*"))
        .filter((n) => classSignature(n) === c.sig)
        .forEach((n) => mergedChildren.push(n));
    });
    if (mergedChildren.length >= 3) {
      candidates.push({ sig: c.sig, children: mergedChildren, parent: ancestor });
    }
  });

  return candidates;
};
