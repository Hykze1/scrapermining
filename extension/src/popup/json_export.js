// JSON export. Single responsibility: export only (mirrors csv_export.js).

window.ScraperMiningPopup = window.ScraperMiningPopup || {};

window.ScraperMiningPopup.exportToJson = function exportToJson(records, columns) {
  const filtered = records.map((r) => {
    const out = {};
    columns.forEach((c) => (out[c] = r[c] ?? ""));
    return out;
  });

  const json = JSON.stringify(filtered, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename: "scrapermining_export.json" });
};
