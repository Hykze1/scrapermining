// One jiji.ng "session" = one category or subcategory page, scraped to its
// own JSON file via the extension's own "Analyze Page" + "Scrape Full
// Section" flow (driven through Playwright, same as a real user would).
// Kept separate from the CLI entrypoint so other scripts can reuse it.

const path = require("path");
const fs = require("fs");

async function scrapeSession(context, extensionId, slug, outDir) {
  const url = `https://jiji.ng/${slug}`;
  console.log(`\n=== ${slug} (${url}) ===`);

  const page = await context.newPage();
  page.on("pageerror", () => {});
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);

  const popup = await context.newPage();
  popup.on("pageerror", () => {});
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await page.bringToFront();

  await popup.fill("#urlInput", url);
  await popup.click("#analyzeBtn");

  let status = "";
  let start = Date.now();
  while (Date.now() - start < 45000) {
    status = (await popup.textContent("#status")) || "";
    if (!status.startsWith("Loading page") && !status.startsWith("Detecting")) break;
    await popup.waitForTimeout(1000);
  }
  console.log("ANALYZE STATUS:", status);

  const sectionOptions = await popup.$$eval("#sectionSelect option", (els) =>
    els.map((e, i) => ({ index: i, text: e.textContent }))
  );
  console.log("SECTIONS:", sectionOptions.map((o) => o.text));

  if (sectionOptions.length === 0) {
    console.log(`No sections found for ${slug}, skipping.`);
    await popup.close();
    await page.close();
    return { slug, url, status: "no_sections", recordCount: 0 };
  }

  // Pick the section with the largest item count reported in its label
  // (e.g. "Sort (24 items)") rather than always index 0, since sidebar
  // noise sections can sort before the real listing section.
  const countOf = (text) => {
    const m = text.match(/\((\d+)\s*items?\)/i);
    return m ? parseInt(m[1], 10) : 0;
  };
  const best = sectionOptions.reduce((a, b) => (countOf(b.text) > countOf(a.text) ? b : a));
  await popup.selectOption("#sectionSelect", { index: best.index });
  console.log("Selected section:", best.text);

  await popup.click("#scrapeFullBtn");

  start = Date.now();
  while (Date.now() - start < 180000) {
    status = (await popup.textContent("#status")) || "";
    const isDone = !/scraping|crawl|loading|fetching|expanding/i.test(status);
    if (isDone) break;
    await popup.waitForTimeout(2000);
  }
  console.log("SCRAPE STATUS:", status);

  // Pull the scraped records directly out of the popup's JS state instead of
  // driving the CSV download dialog — same data, no file-picker to wrangle.
  const records = await popup.evaluate((idx) => {
    try {
      return lastSections[idx].records;
    } catch {
      return [];
    }
  }, best.index);

  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${slug}.json`);
  fs.writeFileSync(outFile, JSON.stringify(records, null, 2));
  console.log(`Saved ${records.length} records -> ${outFile}`);

  await popup.close();
  await page.close();

  return { slug, url, status, recordCount: records.length };
}

module.exports = { scrapeSession };
