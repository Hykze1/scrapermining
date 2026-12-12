// DOM rendering + status display for the popup. Single responsibility:
// presentation only — no chrome.* API calls, no extraction logic.

window.ScraperMiningPopup = window.ScraperMiningPopup || {};

window.ScraperMiningPopup.setStatus = function setStatus(msg) {
  document.getElementById("status").textContent = msg;
};

window.ScraperMiningPopup.renderColumns = function renderColumns(columns, onChange) {
  const columnsEl = document.getElementById("columns");
  columnsEl.innerHTML = "";
  for (const col of columns) {
    const row = document.createElement("div");
    row.className = "col-row";
    row.innerHTML = `<input type="checkbox" checked data-col="${col}"/> <span>${col}</span>`;
    if (onChange) {
      row.querySelector("input").addEventListener("change", onChange);
    }
    columnsEl.appendChild(row);
  }
};

window.ScraperMiningPopup.getCheckedColumns = function getCheckedColumns() {
  return Array.from(
    document.querySelectorAll('#columns input[type="checkbox"]:checked')
  ).map((cb) => cb.dataset.col);
};

window.ScraperMiningPopup.setExtractButtonVisible = function setExtractButtonVisible(visible) {
  document.getElementById("extractCsvBtn").style.display = visible ? "block" : "none";
  document.getElementById("extractJsonBtn").style.display = visible ? "block" : "none";
};

// A page can have several distinct repeating sections (e.g. "Top selling
// items", "Flash Sales" carousels on a retail homepage). Show them as a picker
// instead of silently keeping only the single best-scoring one.
window.ScraperMiningPopup.renderSections = function renderSections(sections) {
  const select = document.getElementById("sectionSelect");
  select.innerHTML = "";
  if (sections.length <= 1) {
    select.style.display = "none";
    return;
  }
  sections.forEach((section, i) => {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = `${section.label} (${section.records.length} items)`;
    select.appendChild(opt);
  });
  select.style.display = "block";
};

window.ScraperMiningPopup.getSelectedSectionIndex = function getSelectedSectionIndex() {
  const select = document.getElementById("sectionSelect");
  if (select.style.display === "none" || !select.value) return 0;
  return parseInt(select.value, 10);
};

window.ScraperMiningPopup.setScrapeFullButtonVisible = function setScrapeFullButtonVisible(visible) {
  document.getElementById("scrapeFullBtn").style.display = visible ? "block" : "none";
};

window.ScraperMiningPopup.setFetchFeesButtonVisible = function setFetchFeesButtonVisible(visible) {
  document.getElementById("fetchFeesBtn").style.display = visible ? "block" : "none";
};
