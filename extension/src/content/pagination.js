// Phase 1 pagination detection: finds a likely "next page" control without
// clicking it. Returns info the popup can show/use; does not auto-paginate yet
// (multi-page crawling is a later Phase 1 increment, not this first pass).

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.detectPagination = function detectPagination() {
  const NEXT_TEXT_MARKERS = ["next", "load more", "show more", "»", "›"];
  const MARKER_ATTR = "data-sm-pagination-next";

  function textMatchesNext(el) {
    const t = (el.textContent || "").trim().toLowerCase();
    return NEXT_TEXT_MARKERS.some((m) => t === m || t.includes(m));
  }

  // A clickable "next" control with no href and no id has nothing stable to
  // build a CSS selector from (e.g. Konga's search-results pagination, whose
  // page links are plain buttons/spans with only generated class names) —
  // without this, crawlFullListing got back a usable `type` but a null
  // `clickSelector`, silently stopping the crawl after page 1. Stamp a
  // one-off marker attribute on the element itself so it's always
  // addressable, regardless of what (if any) stable attributes it has.
  function clickSelectorFor(el) {
    if (el.id) return `#${el.id}`;
    el.setAttribute(MARKER_ATTR, "true");
    return `[${MARKER_ATTR}]`;
  }

  // 1. Rel="next" link (most reliable signal when present).
  const relNext = document.querySelector('link[rel="next"], a[rel="next"]');
  if (relNext && relNext.href) {
    return { type: "rel_next", target: relNext.href };
  }

  // 2a. URL `page` query-param increment — more robust than reading which
  // numbered DOM link is marked "current" (step 2b below). Right after a
  // navigation, the "active"/"aria-current" marker on a numbered link can
  // lag or be briefly wrong, which was observed to cause a multi-page crawl
  // to skip pages (jumping 1 -> 3 -> 4 -> 6, etc.) rather than stepping
  // through every page in order. The URL itself is ground truth for "what
  // page am I on," so increment that directly whenever at least one
  // numbered link's href encodes a `page` (or trailing digit) greater than
  // the current page — that tells us pagination continues without having
  // to trust any DOM "current" indicator at all.
  const numericLinksWithHref = Array.from(document.querySelectorAll("a[href]")).filter((el) =>
    /^\d+$/.test((el.textContent || "").trim())
  );
  if (numericLinksWithHref.length >= 3) {
    const pageNumberFromHref = (href) => {
      try {
        const url = new URL(href, location.href);
        const param = url.searchParams.get("page");
        if (param && /^\d+$/.test(param)) return parseInt(param, 10);
      } catch {
        // fall through
      }
      return null;
    };
    const currentPageParam = new URL(location.href).searchParams.get("page");
    const currentPage = currentPageParam && /^\d+$/.test(currentPageParam) ? parseInt(currentPageParam, 10) : 1;

    const knownPageNumbers = numericLinksWithHref
      .map((el) => pageNumberFromHref(el.href))
      .filter((n) => n !== null);

    if (knownPageNumbers.length > 0 && Math.max(...knownPageNumbers) > currentPage) {
      const nextUrl = new URL(location.href);
      nextUrl.searchParams.set("page", String(currentPage + 1));
      return { type: "query_param", target: nextUrl.href };
    }
  }

  // 2b. Fallback: numbered pagination where links don't carry the page
  // number in their href (e.g. onclick-driven JS pagination) — read which
  // one is marked current/active in the DOM instead.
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
        clickSelector: next.href ? null : clickSelectorFor(next),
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
      clickSelector: el.href ? null : clickSelectorFor(el),
    };
  }

  // 4. Fallback: no visible pager/next control at all (e.g. jiji.ng's
  // classifieds listings), but each card's own detail-page link encodes
  // page/ads_per_page/ads_count query params — not a pagination control,
  // just metadata every link happens to carry — enough to compute whether
  // more pages exist and build the next page's URL directly, without
  // relying on any numbered link or "Next" text being present at all.
  const sampleLinkWithPageParams = document.querySelector(
    "a[href*='page='][href*='ads_per_page='][href*='ads_count=']"
  );
  if (sampleLinkWithPageParams) {
    try {
      const sampleUrl = new URL(sampleLinkWithPageParams.href);
      const currentPage = parseInt(sampleUrl.searchParams.get("page"), 10) || 1;
      const perPage = parseInt(sampleUrl.searchParams.get("ads_per_page"), 10);
      const totalCount = parseInt(sampleUrl.searchParams.get("ads_count"), 10);
      if (perPage > 0 && totalCount > 0) {
        const totalPages = Math.ceil(totalCount / perPage);
        if (currentPage < totalPages) {
          const nextUrl = new URL(location.href);
          nextUrl.searchParams.set("page", String(currentPage + 1));
          return { type: "query_param", target: nextUrl.href };
        }
      }
    } catch {
      // malformed URL — fall through to "none"
    }
  }

  return { type: "none" };
};

// Preserve existing behavior for callers (e.g. popup.js) that inject this
// file alone via chrome.scripting.executeScript and read the file's own
// top-level return value as the executeScript result.
window.ScraperMining.detectPagination();
