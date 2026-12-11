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
} = window.ScraperMiningPopup;
const { exportToCsv, exportToJson } = window.ScraperMiningPopup;

const urlInput = document.getElementById("urlInput");
const analyzeBtn = document.getElementById("analyzeBtn");
const extractCsvBtn = document.getElementById("extractCsvBtn");
const extractJsonBtn = document.getElementById("extractJsonBtn");
const sectionSelect = document.getElementById("sectionSelect");

let lastSections = null;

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

function refreshPreview() {
  const section = lastSections[getSelectedSectionIndex()];
  const checked = getCheckedColumns();
  renderPreview(section.records, checked);
}

function showSection(index) {
  const section = lastSections[index];
  renderColumns(section.columns, refreshPreview);
  setExtractButtonVisible(true);
  renderPreview(section.records, section.columns);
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

    setStatus("Detecting repeating structures and columns...");
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        "src/content/antibot_tier1.js",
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
