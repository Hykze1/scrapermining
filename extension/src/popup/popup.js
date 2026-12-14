// Thin controller: wires UI (ui.js), export (csv_export.js/json_export.js),
// preview (preview.js) and the content scripts together. Holds no
// rendering or extraction logic of its own.

const {
  setStatus,
  renderColumns,
  getCheckedColumns,
  setExtractButtonVisible,
  renderSections,
  getSelectedSectionIndex,
  renderPreview,
  setScrapeFullButtonVisible,
  setFetchFeesButtonVisible,
} = window.ScraperMiningPopup;
const { exportToCsv, exportToJson } = window.ScraperMiningPopup;

const urlInput = document.getElementById("urlInput");
const analyzeBtn = document.getElementById("analyzeBtn");
const extractCsvBtn = document.getElementById("extractCsvBtn");
const extractJsonBtn = document.getElementById("extractJsonBtn");
const sectionSelect = document.getElementById("sectionSelect");
const scrapeFullBtn = document.getElementById("scrapeFullBtn");
const fetchFeesBtn = document.getElementById("fetchFeesBtn");

// Safety cap on how many individual product pages "Fetch Delivery Fees"
// will visit per section, since each fetched fee means one extra request.
// Free-tier cap — acceptable risk of hitting a CAPTCHA on a large section;
// paid/Pro tier is expected to have CAPTCHA-bypass handling to go beyond it.
const MAX_FEE_FETCHES = 70;

// Safety cap on how many listing pages "Scrape Full Section" will follow,
// so a misdetected/infinite pagination loop can't run forever.
const MAX_CRAWL_PAGES = 50;

// Free-tier cap: "Scrape Full Section" only follows pagination this many
// pages deep before stopping and flagging the result as truncated, so the
// popup can prompt for Pro instead of silently handing over the full crawl.
const FREE_TIER_PAGE_LIMIT = 10;

// Free-tier cap: a page can have many more than 10 real sections (e.g.
// Konga found 35 after the detection cap fix) — deep per-section actions
// ("Scrape Full Section", "Fetch Delivery Fees") beyond the first 10 are a
// Pro feature; the first 10 are still fully usable on the free plan, and
// Analyze itself keeps finding/previewing every section it detects.
const FREE_TIER_SECTION_LIMIT = 10;

function isSectionWithinFreeTier(index) {
  return index < FREE_TIER_SECTION_LIMIT;
}

let lastSections = null;
let lastTabId = null;
let lastPagination = null;
let lastAnalyzedUrl = null;

// Some SPA-heavy pages (e.g. Yahoo Finance, with persistent background
// XHR/websocket activity for live-updating data) never fire a "complete"
// tab status at all, which previously made this hang forever before
// detection even started. A bounded fallback timeout means we proceed with
// whatever the page has rendered so far instead of hanging indefinitely.
const TAB_COMPLETE_FALLBACK_MS = 12000;

async function getOrCreateTabForUrl(url) {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  await chrome.tabs.update(tab.id, { url });
  return new Promise((resolve) => {
    let settled = false;
    function finish(tabId) {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(tabId);
    }
    function listener(tabId, info) {
      if (tabId === tab.id && info.status === "complete") {
        finish(tabId);
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    setTimeout(() => finish(tab.id), TAB_COMPLETE_FALLBACK_MS);
  });
}

// Navigates an already-open tab to a new URL and waits for load, same
// "complete" + bounded-fallback approach as getOrCreateTabForUrl above, but
// for a tab we already have (no active-tab query needed).
function navigateTabTo(tabId, url) {
  return new Promise((resolve) => {
    let settled = false;
    function finish() {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }
    function listener(updatedTabId, info) {
      if (updatedTabId === tabId && info.status === "complete") finish();
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.update(tabId, { url });
    setTimeout(finish, TAB_COMPLETE_FALLBACK_MS);
  });
}

function mergeColumns(records) {
  const columnSet = new Set();
  records.forEach((r) => Object.keys(r).forEach((k) => columnSet.add(k)));
  return Array.from(columnSet);
}

const DELIVERY_FEE_EXTRACTOR_FILES = [
  "src/content/cookie_consent.js",
  "src/content/price_heuristics.js",
  "src/content/delivery_fee_extractor.js",
];

// The HTTP-only path (fetchDeliveryFeesHttp, in delivery_fee_http.js) needs no
// tab at all — just a plain fetch + DOMParser — so it can run with much
// higher concurrency than the old tab-based approach, no CAPTCHA risk from
// tab/rendering churn since nothing is actually rendered.
const FEE_FETCH_HTTP_CONCURRENCY = 8;

// Fallback for sites where the HTTP-only path finds nothing (e.g. fees
// rendered client-side rather than baked into the initial HTML) — opens a
// real background tab instead, so it still works, just slower. Kept small
// and staggered since this path actually renders the page.
const FEE_FETCH_TAB_CONCURRENCY = 3;
const FEE_FETCH_TAB_STAGGER_MS = 350;

// Konga never publishes a fixed delivery fee anywhere pre-checkout (see
// konga_checkout_fee.js) — only reaching actual checkout reveals a real
// number, via a shared dummy account. This is a much heavier operation per
// record (multiple real page navigations + cart mutations, strictly
// sequential since it's one shared account/session) than the HTTP or
// tab-render tiers above, so it gets its own, lower cap.
const MAX_KONGA_CHECKOUT_FEE_FETCHES = 30;

function createBackgroundTab(url) {
  return new Promise((resolve) => {
    chrome.tabs.create({ url, active: false }, (tab) => {
      let settled = false;
      function finish() {
        if (settled) return;
        settled = true;
        chrome.tabs.onUpdated.removeListener(listener);
        resolve(tab.id);
      }
      function listener(updatedTabId, info) {
        if (updatedTabId === tab.id && info.status === "complete") finish();
      }
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(finish, TAB_COMPLETE_FALLBACK_MS);
    });
  });
}

async function fetchFeesForOneRecordViaTab(record, tabLaunchDelayMs) {
  await new Promise((resolve) => setTimeout(resolve, tabLaunchDelayMs));
  const tabId = await createBackgroundTab(record.URL);
  try {
    const [{ result: fees }] = await chrome.scripting.executeScript({
      target: { tabId },
      files: DELIVERY_FEE_EXTRACTOR_FILES,
    });
    return { ...record, ...(fees || {}) };
  } finally {
    chrome.tabs.remove(tabId).catch(() => {});
  }
}

// A listing/card section never has fee data on the card itself (Jumia only
// renders delivery fees on a product's own page), so this visits each
// record's own URL and merges the fees back in. Opt-in and capped, since
// each record costs at least one extra network request. Tries the fast
// no-tab HTTP path first (high concurrency, nothing rendered); any record it
// can't get fees for falls back to the slower background-tab path.
async function fetchDeliveryFeesForSection(_tabId, records) {
  // Only the first MAX_FEE_FETCHES records with a URL are eligible; everything
  // else (missing URL, or beyond the cap) passes through unchanged.
  const eligibleIndexes = [];
  for (let i = 0; i < records.length && eligibleIndexes.length < MAX_FEE_FETCHES; i++) {
    if (records[i].URL) eligibleIndexes.push(i);
  }

  const updated = records.slice();
  const needsTabFallback = [];
  let nextQueuePos = 0;
  let completed = 0;

  async function httpWorker() {
    while (nextQueuePos < eligibleIndexes.length) {
      const recordIndex = eligibleIndexes[nextQueuePos++];
      const record = records[recordIndex];
      let fees = null;
      try {
        fees = await window.ScraperMiningPopup.fetchDeliveryFeesHttp(record.URL);
      } catch {
        fees = null;
      }

      if (fees) {
        updated[recordIndex] = { ...record, ...fees };
      } else {
        needsTabFallback.push(recordIndex);
      }

      completed++;
      setStatus(`Fetching delivery fees: ${completed}/${eligibleIndexes.length}...`);
    }
  }

  const httpWorkers = Array.from({ length: FEE_FETCH_HTTP_CONCURRENCY }, () => httpWorker());
  await Promise.all(httpWorkers);

  if (needsTabFallback.length > 0) {
    setStatus(`Fetching delivery fees: ${needsTabFallback.length} via slower fallback...`);
    let nextFallbackPos = 0;

    async function tabWorker() {
      while (nextFallbackPos < needsTabFallback.length) {
        const myPos = nextFallbackPos++;
        const recordIndex = needsTabFallback[myPos];
        updated[recordIndex] = await fetchFeesForOneRecordViaTab(
          records[recordIndex],
          myPos * FEE_FETCH_TAB_STAGGER_MS
        );
      }
    }

    const tabWorkers = Array.from({ length: FEE_FETCH_TAB_CONCURRENCY }, () => tabWorker());
    await Promise.all(tabWorkers);
  }

  // Last resort, Konga only: any record that still has no fee column after
  // both faster tiers is a site where the fee simply isn't published
  // anywhere pre-checkout — try the login+checkout flow instead. Strictly
  // sequential (one shared account/cart, not parallel tabs) and capped
  // lower than the other tiers since each one is a real multi-page
  // navigation, not just a render.
  const needsCheckoutFlow = eligibleIndexes.filter((i) => {
    const hasFeeColumn = Object.keys(updated[i]).some((k) => k.endsWith(" Fee"));
    return !hasFeeColumn && /konga\.com/i.test(updated[i].URL || "");
  });

  if (needsCheckoutFlow.length > 0 && window.ScraperMiningPopup.fetchKongaFeeViaCheckout) {
    const capped = needsCheckoutFlow.slice(0, MAX_KONGA_CHECKOUT_FEE_FETCHES);
    const checkoutTabId = await createBackgroundTab("about:blank");
    try {
      for (let i = 0; i < capped.length; i++) {
        setStatus(`Fetching Konga delivery fees via checkout: ${i + 1}/${capped.length}...`);
        const recordIndex = capped[i];
        const fee = await window.ScraperMiningPopup.fetchKongaFeeViaCheckout(
          checkoutTabId,
          updated[recordIndex]
        );
        if (fee) updated[recordIndex] = { ...updated[recordIndex], ...fee };
      }
    } finally {
      chrome.tabs.remove(checkoutTabId).catch(() => {});
    }
  }

  return updated;
}

// Follows a section's "view all" link and pages through every page of its
// full listing, aggregating records. Bails out early (keeping whatever was
// collected so far) on a missing/failing extraction rather than losing all
// progress.
const LISTING_EXTRACTOR_FILES = [
  "src/content/cookie_consent.js",
  "src/content/dom_grouper.js",
  "src/content/price_heuristics.js",
  "src/content/field_extractor.js",
  "src/content/group_scorer.js",
  "src/content/extraction_validator.js",
  "src/content/pagination.js",
  "src/content/listing_page_extractor.js",
];

const PAGE_SETTLE_WAIT_MS = 2000;

async function crawlFullListing(
  tabId,
  sourceUrl,
  label,
  pageLimit = FREE_TIER_PAGE_LIMIT,
  expectedRecordCount = null
) {
  const allRecords = [];
  let url = sourceUrl;
  let navigate = true;
  let truncated = false;
  // Only a true "load more"/infinite-scroll control appends to the same
  // page's DOM, making its extraction result cumulative (replace, don't
  // append). A clicked "next page" control — numbered pagination or a
  // "Next" link with no href, both common in SPA listing grids (e.g.
  // Konga's search results) — swaps in a brand-new page of distinct
  // records just like a real navigation would, so it must append like any
  // other page, not replace what's already been collected.
  let isCumulativeClick = false;

  for (let page = 1; page <= MAX_CRAWL_PAGES; page++) {
    if (page > pageLimit) {
      // Free-tier cap reached while pagination still had more to give —
      // stop fetching further pages and flag this for the Pro upsell.
      truncated = true;
      break;
    }

    setStatus(`Scraping "${label}": page ${page}...`);
    if (navigate) {
      await navigateTabTo(tabId, url);
      // navigateTabTo only waits for the tab's "complete" status (initial
      // HTML/network load) — on an SPA/React listing page (e.g. Konga
      // search results) the product grid itself hydrates and renders
      // slightly after that, so extracting immediately found 0 records on
      // every page here even though the exact same page had the full grid
      // a couple seconds later. A short settle wait avoids racing that
      // client-side render.
      await new Promise((resolve) => setTimeout(resolve, PAGE_SETTLE_WAIT_MS));
    }

    if (expectedRecordCount) {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (count) => {
          window.__smExpectedRecordCount = count;
        },
        args: [expectedRecordCount],
      });
    }

    let [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      files: LISTING_EXTRACTOR_FILES,
    });

    // Belt-and-suspenders: if this was a fresh navigation and still came up
    // empty, the settle wait above wasn't long enough for this particular
    // page — give it one more, longer wait and retry once rather than
    // treating a slow render as "no more pages" and cutting the crawl short.
    if (navigate && (!result || !result.records || result.records.length === 0)) {
      await new Promise((resolve) => setTimeout(resolve, PAGE_SETTLE_WAIT_MS * 2));
      [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        files: LISTING_EXTRACTOR_FILES,
      });
    }

    const pagination = result?.pagination;

    if (result && result.records && result.records.length > 0) {
      if (isCumulativeClick) {
        // A "load more" click appends to the SAME page rather than
        // navigating, so this extraction's full result already includes
        // everything accumulated so far — replace, don't append, or every
        // earlier record would be duplicated on each subsequent click.
        allRecords.length = 0;
        allRecords.push(...result.records);
      } else {
        allRecords.push(...result.records);
      }
    }

    if (!pagination || pagination.type === "none") break;

    if (pagination.target) {
      url = pagination.target;
      navigate = true;
      isCumulativeClick = false;
    } else if (pagination.clickSelector) {
      // Decide append-vs-replace for the NEXT iteration's extraction based
      // on what kind of control this is, not on the mere fact that it's a
      // click rather than a navigation (see isCumulativeClick comment
      // above for why that distinction matters).
      isCumulativeClick = pagination.type === "load_more_button";
      const [{ result: clicked }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: (selector) => {
          const el = document.querySelector(selector);
          if (el) {
            el.click();
            return true;
          }
          return false;
        },
        args: [pagination.clickSelector],
      });
      if (!clicked) break;
      await new Promise((resolve) => setTimeout(resolve, 800));
      navigate = false;
    } else {
      break;
    }
  }

  return { records: allRecords, truncated };
}

function refreshPreview() {
  const section = lastSections[getSelectedSectionIndex()];
  const checked = getCheckedColumns();
  renderPreview(section.records, checked, section.truncated);
}

function showSection(index) {
  const section = lastSections[index];
  renderColumns(section.columns, refreshPreview);
  setExtractButtonVisible(true);
  setScrapeFullButtonVisible(!section.isSingleProductDetail);
  // Only offer fee-fetching for a card/listing section (not the synthetic
  // "Product Detail" entry, which already has its own fees) that has records
  // with a URL to visit and doesn't already have the fee columns.
  const canFetchFees =
    !section.isSingleProductDetail &&
    section.records.some((r) => r.URL) &&
    !section.columns.some((c) => c.endsWith(" Fee"));
  setFetchFeesButtonVisible(canFetchFees);
  renderPreview(section.records, section.columns, section.truncated);
}

analyzeBtn.addEventListener("click", async () => {
  const url = urlInput.value.trim();
  if (!url) {
    setStatus("Enter a URL first.");
    return;
  }

  setStatus("Loading page and waiting out any bot-check interstitial...");
  renderColumns([]);
  renderSections([]);
  renderPreview([], []);
  setExtractButtonVisible(false);
  lastSections = null;

  try {
    const tabId = await getOrCreateTabForUrl(url);
    lastTabId = tabId;

    setStatus("Detecting repeating structures and columns...");
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        "src/content/antibot_tier1.js",
        "src/content/cookie_consent.js",
        "src/content/lazy_load_trigger.js",
        "src/content/dom_grouper.js",
        "src/content/price_heuristics.js",
        "src/content/field_extractor.js",
        "src/content/detail_extractor.js",
        "src/content/group_scorer.js",
        "src/content/section_finder.js",
        "src/content/extraction_validator.js",
        "src/content/detect.js",
      ],
    });

    if (!result || !result.valid) {
      const reason =
        result?.reason === "low_signal_extraction"
          ? "Found a repeating structure, but it didn't look like real data (low signal) — rejected rather than returning noise."
          : "No repeating structure detected on this page yet.";
      setStatus(reason);
      return;
    }

    lastSections = result.sections;

    const [{ result: pagination }] = await chrome.scripting.executeScript({
      target: { tabId },
      files: ["src/content/pagination.js"],
    });
    lastPagination = pagination;
    lastAnalyzedUrl = url;

    const pagMsg =
      pagination && pagination.type !== "none"
        ? ` Pagination detected (${pagination.type}).`
        : " No pagination detected (single page).";

    const sectionMsg =
      lastSections.length > 1
        ? `Found ${lastSections.length} sections on this page.`
        : `Found ${lastSections[0].records.length} records with ${lastSections[0].columns.length} columns.`;

    setStatus(sectionMsg + pagMsg);
    renderSections(lastSections);
    showSection(getSelectedSectionIndex());
  } catch (err) {
    setStatus("Error: " + err.message);
  }
});

sectionSelect.addEventListener("change", () => {
  if (!lastSections) return;
  showSection(getSelectedSectionIndex());
});

scrapeFullBtn.addEventListener("click", async () => {
  if (!lastSections || lastTabId == null) return;

  const index = getSelectedSectionIndex();
  const section = lastSections[index];
  if (section.isSingleProductDetail) return;

  // Pro gate temporarily disabled for testing; isSectionWithinFreeTier/FREE_TIER_SECTION_LIMIT kept for re-enabling later.
  // if (!isSectionWithinFreeTier(index)) {
  //   setStatus(
  //     `"${section.label}" is section ${index + 1} — deep-scraping beyond the first ${FREE_TIER_SECTION_LIMIT} sections requires Pro. Upgrade to Pro to unlock it.`
  //   );
  //   return;
  // }

  scrapeFullBtn.disabled = true;
  try {
    let records;
    let truncated = false;

    // A homepage carousel section has its own "view all" sourceUrl to crawl
    // from page 1. A section with no sourceUrl can still be a full listing
    // page in its own right (e.g. jiji.ng's /vehicles, which has no "view
    // all" link because it already IS the complete listing) — if real
    // pagination was detected on the currently-open page, crawl from here
    // rather than assuming there's nothing more to fetch and falling back to
    // in-place expansion (which only works for same-page lazy-load/carousels).
    const canCrawlCurrentPage = lastPagination && lastPagination.type !== "none" && lastAnalyzedUrl;

    if (section.sourceUrl) {
      const crawlResult = await crawlFullListing(
        lastTabId,
        section.sourceUrl,
        section.label,
        FREE_TIER_PAGE_LIMIT,
        section.records.length
      );
      records = crawlResult.records;
      truncated = crawlResult.truncated;
    } else if (canCrawlCurrentPage) {
      const crawlResult = await crawlFullListing(
        lastTabId,
        lastAnalyzedUrl,
        section.label,
        FREE_TIER_PAGE_LIMIT,
        section.records.length
      );
      records = crawlResult.records;
      truncated = crawlResult.truncated;
    } else {
      setStatus(`No "view all" link found for "${section.label}" — trying to expand it in place...`);
      await chrome.scripting.executeScript({
        target: { tabId: lastTabId },
        files: ["src/content/carousel_expander.js"],
      });
      const [{ result: expandResult }] = await chrome.scripting.executeScript({
        target: { tabId: lastTabId },
        func: (idx) => window.ScraperMining.expandSectionInPlace(idx),
        args: [index],
      });
      records = expandResult?.records && expandResult.records.length > 0 ? expandResult.records : section.records;
    }

    if (records && records.length > 0) {
      lastSections[index] = { ...section, records, columns: mergeColumns(records), truncated };
    }

    const statusSuffix = truncated
      ? ` Free plan limit reached (first ${FREE_TIER_PAGE_LIMIT} pages) — upgrade to Pro for the complete list.`
      : "";
    setStatus(`"${section.label}": ${lastSections[index].records.length} records total.` + statusSuffix);
    renderSections(lastSections);
    sectionSelect.value = String(index);
    showSection(index);
  } catch (err) {
    setStatus("Error scraping full section: " + err.message);
  } finally {
    scrapeFullBtn.disabled = false;
  }
});

fetchFeesBtn.addEventListener("click", async () => {
  if (!lastSections || lastTabId == null) return;

  const index = getSelectedSectionIndex();
  const section = lastSections[index];
  if (section.isSingleProductDetail) return;

  // Pro gate temporarily disabled for testing; isSectionWithinFreeTier/FREE_TIER_SECTION_LIMIT kept for re-enabling later.
  // if (!isSectionWithinFreeTier(index)) {
  //   setStatus(
  //     `"${section.label}" is section ${index + 1} — fetching delivery fees beyond the first ${FREE_TIER_SECTION_LIMIT} sections requires Pro. Upgrade to Pro to unlock it.`
  //   );
  //   return;
  // }

  fetchFeesBtn.disabled = true;
  try {
    const records = await fetchDeliveryFeesForSection(lastTabId, section.records);

    // The fee column's presence shouldn't depend on at least one record
    // actually getting a value — if every record came back with no fee
    // (e.g. the checkout tier failed for all of them), there'd be no " Fee"
    // key anywhere and the column would silently vanish instead of showing
    // as empty/"None" like a normal missing field.
    const feeColumns = new Set();
    records.forEach((r) => Object.keys(r).forEach((k) => { if (k.endsWith(" Fee")) feeColumns.add(k); }));
    if (feeColumns.size === 0) feeColumns.add("Delivery Fee");
    const normalized = records.map((r) => {
      const withFees = { ...r };
      feeColumns.forEach((c) => { if (!(c in withFees)) withFees[c] = "None"; });
      return withFees;
    });

    lastSections[index] = { ...section, records: normalized, columns: mergeColumns(normalized) };

    const fetchedCount = Math.min(section.records.length, MAX_FEE_FETCHES);
    setStatus(`"${section.label}": fetched delivery fees for ${fetchedCount} of ${section.records.length} records.`);
    showSection(index);
  } catch (err) {
    setStatus("Error fetching delivery fees: " + err.message);
  } finally {
    fetchFeesBtn.disabled = false;
  }
});

extractCsvBtn.addEventListener("click", () => {
  if (!lastSections) return;
  const section = lastSections[getSelectedSectionIndex()];
  const checked = getCheckedColumns();
  exportToCsv(section.records, checked);
});

extractJsonBtn.addEventListener("click", () => {
  if (!lastSections) return;
  const section = lastSections[getSelectedSectionIndex()];
  const checked = getCheckedColumns();
  exportToJson(section.records, checked);
});
