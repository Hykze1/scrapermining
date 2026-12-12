// Data preview: shows the first few extracted records as an actual table,
// not just column names, before the user commits to exporting. Single
// responsibility: preview rendering only.

window.ScraperMiningPopup = window.ScraperMiningPopup || {};

const PREVIEW_ROW_LIMIT = 5;
const PREVIEW_CELL_MAX_CHARS = 60;

window.ScraperMiningPopup.renderPreview = function renderPreview(records, columns, truncated) {
  const el = document.getElementById("preview");
  if (!records.length || !columns.length) {
    el.innerHTML = "";
    return;
  }

  const rows = records.slice(0, PREVIEW_ROW_LIMIT);
  const truncate = (v) => {
    const s = String(v ?? "");
    return s.length > PREVIEW_CELL_MAX_CHARS
      ? s.slice(0, PREVIEW_CELL_MAX_CHARS) + "…"
      : s;
  };

  const thead = `<tr>${columns.map((c) => `<th>${c}</th>`).join("")}</tr>`;
  const tbody = rows
    .map(
      (r) =>
        `<tr>${columns.map((c) => `<td>${truncate(r[c])}</td>`).join("")}</tr>`
    )
    .join("");

  const note =
    records.length > PREVIEW_ROW_LIMIT
      ? `<div class="preview-note">Showing ${PREVIEW_ROW_LIMIT} of ${records.length} records.</div>`
      : "";

  // Free tier stopped following pagination early — show a blurred stand-in
  // for the rows that exist beyond the cap instead of silently cutting them,
  // with an upsell prompting the user toward Pro for the rest.
  const upsell = truncated
    ? `<div class="pro-upsell">
        <div class="pro-upsell-rows">
          ${Array.from({ length: 3 }).map(() => `<div class="pro-upsell-row"></div>`).join("")}
        </div>
        <div class="pro-upsell-message">
          Free plan shows the first ${FREE_TIER_PAGE_LIMIT} pages only.<br/>
          Subscribe to <strong>Pro</strong> to unlock the complete results.
        </div>
      </div>`
    : "";

  el.innerHTML = `<table>${thead}${tbody}</table>${note}${upsell}`;
};
