const { chromium } = require("playwright");
const path = require("path");
const os = require("os");
const fs = require("fs");

const EXT_PATH = path.resolve(__dirname, "extension");
const OUT_DIR = path.resolve(__dirname, "jiji_output");

// One session per category, exactly like the user wants: each jiji.ng/<category>
// is its own full scrape run, saved to its own file.
const CATEGORIES = process.argv[2] === "--smoke" ? ["vehicles", "real-estate"] : [
  "vehicles",
  "real-estate",
  "mobile-phones-tablets",
  "electronics",
  "home-garden",
  "fashion-and-beauty",
  "health-and-beauty",
  "services",
  "repair-and-construction",
  "office-and-commercial-equipment-tools",
  "hobbies-art-sport",
  "babies-and-kids",
  "agriculture-and-foodstuff",
  "animals-and-pets",
  "jobs",
  "seeking-work-cvs",
  "business-and-industry",
];

async function scrapeCategory(context, extensionId, slug) {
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
    return { slug, url, status: "no_sections" };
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

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outFile = path.join(OUT_DIR, `${slug}.json`);
  fs.writeFileSync(outFile, JSON.stringify(records, null, 2));
  console.log(`Saved ${records.length} records -> ${outFile}`);

  await popup.close();
  await page.close();

  return { slug, url, status, recordCount: records.length };
}

(async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-ext-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${EXT_PATH}`,
      `--load-extension=${EXT_PATH}`,
      "--no-first-run",
    ],
  });

  let sw = context.serviceWorkers()[0];
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 10000 });
  const extensionId = sw.url().split("/")[2];
  console.log("Extension ID:", extensionId);

  const results = [];
  for (const slug of CATEGORIES) {
    try {
      const r = await scrapeCategory(context, extensionId, slug);
      results.push(r);
    } catch (err) {
      console.error(`FAILED ${slug}:`, err.message);
      results.push({ slug, error: err.message });
    }
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "_summary.json"), JSON.stringify(results, null, 2));
  console.log("\n=== SUMMARY ===");
  console.log(JSON.stringify(results, null, 2));

  await context.close();
})().catch((err) => {
  console.error("DRIVER ERROR:", err);
  process.exit(1);
});
