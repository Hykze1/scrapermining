// CSV building + download. Single responsibility: export only.

window.ScraperMiningPopup = window.ScraperMiningPopup || {};

window.ScraperMiningPopup.csvEscape = function csvEscape(value) {
  const s = String(value).replace(/"/g, '""');
  return /[",\n]/.test(s) ? `"${s}"` : s;
};

window.ScraperMiningPopup.exportToCsv = function exportToCsv(records, columns) {
  const { csvEscape } = window.ScraperMiningPopup;
  const rows = records.map((r) => columns.map((c) => csvEscape(r[c] ?? "None")));
  const csv = [columns.join(","), ...rows.map((r) => r.join(","))].join("\n");

  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename: "scrapermining_export.csv" });
};
