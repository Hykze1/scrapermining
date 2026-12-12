// Phase 1 pagination detection: finds a likely "next page" control without
// clicking it. Returns info the popup can show/use; does not auto-paginate yet
// (multi-page crawling is a later Phase 1 increment, not this first pass).

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.detectPagination = function detectPagination() {
  const NEXT_TEXT_MARKERS = ["next", "load more", "show more", "»", "›"];

  function textMatchesNext(el) {
    const t = (el.textContent || "").trim().toLowerCase();
    return NEXT_TEXT_MARKERS.some((m) => t === m || t.includes(m));
  }

  // 1. Rel="next" link (most reliable signal when present).
  const relNext = document.querySelector('link[rel="next"], a[rel="next"]');
  if (relNext && relNext.href) {
    return { type: "rel_next", target: relNext.href };
  }

  // 2. Numbered pagination: a row of sibling <a>/<button> whose text is mostly digits.
  const numericCandidates = Array.from(
    document.querySelectorAll("a, button")
  ).filter((el) => /^\d+$/.test((el.textContent || "").trim()));
  if (numericCandidates.length >= 3) {
    const current = numericCandidates.find(
      (el) =>
        el.getAttribute("aria-current") === "page" ||
        el.classList.contains("active") ||
        el.classList.contains("current")
    );
    const currentNum = current ? parseInt(current.textContent, 10) : null;
    const next = numericCandidates.find(
      (el) => parseInt(el.textContent, 10) === (currentNum ?? 0) + 1
    );
    if (next) {
      return {
        type: "numbered",
        target: next.href || null,
        clickSelector: next.id ? `#${next.id}` : null,
      };
    }
  }

  // 3. Text-based "Next" / "Load more" button or link.
  const textCandidates = Array.from(
    document.querySelectorAll("a, button")
  ).filter(textMatchesNext);
  if (textCandidates.length > 0) {
    const el = textCandidates[0];
    return {
      type: el.tagName === "A" ? "next_link" : "load_more_button",
      target: el.href || null,
      clickSelector: el.id ? `#${el.id}` : null,
    };
  }

  return { type: "none" };
};

// Preserve existing behavior for callers (e.g. popup.js) that inject this
// file alone via chrome.scripting.executeScript and read the file's own
// top-level return value as the executeScript result.
window.ScraperMining.detectPagination();
