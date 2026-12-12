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

  return candidates;
};
