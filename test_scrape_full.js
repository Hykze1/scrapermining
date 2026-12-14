const { chromium } = require("playwright");
const path = require("path");
const os = require("os");
const fs = require("fs");

const EXT_PATH = path.resolve(__dirname, "extension");
const TEST_URL = process.argv[2] || "https://jiji.ng/vehicles";
const SECTION_LABEL_SUBSTR = process.argv[3] || null; // optional: pick a specific section by label substring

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

  const page = await context.newPage();
  page.on("pageerror", (err) => console.log("[page error]", err.message));
  await page.goto(TEST_URL, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);

  const popup = await context.newPage();
  popup.on("console", (msg) => console.log("[popup console]", msg.text()));
  popup.on("pageerror", (err) => console.log("[popup error]", err.message));
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);

  await page.bringToFront();
  await popup.fill("#urlInput", TEST_URL);
  await popup.click("#analyzeBtn");

  const MAX_WAIT_MS = 45000;
  let start = Date.now();
  let status = "";
  while (Date.now() - start < MAX_WAIT_MS) {
    status = (await popup.textContent("#status")) || "";
    if (!status.startsWith("Loading page") && !status.startsWith("Detecting")) break;
    await popup.waitForTimeout(1000);
  }
  console.log("ANALYZE STATUS:", status);

  const sectionOptions = await popup.$$eval("#sectionSelect option", (els) =>
    els.map((e, i) => ({ index: i, text: e.textContent }))
  );
  console.log("SECTIONS:", sectionOptions.map((o) => o.text));

  if (SECTION_LABEL_SUBSTR) {
    const match = sectionOptions.find((o) => o.text.includes(SECTION_LABEL_SUBSTR));
    if (match) {
      await popup.selectOption("#sectionSelect", { index: match.index });
      console.log("Selected section:", match.text);
    } else {
      console.log(`No section matched "${SECTION_LABEL_SUBSTR}", using default selection.`);
    }
  }

  console.log("Clicking Scrape Full Section...");
  await popup.click("#scrapeFullBtn");

  const SCRAPE_MAX_WAIT_MS = 180000; // multi-page crawl can take a while
  start = Date.now();
  while (Date.now() - start < SCRAPE_MAX_WAIT_MS) {
    status = (await popup.textContent("#status")) || "";
    const isDone = !/scraping|crawl|loading|fetching|expanding/i.test(status);
    if (isDone) break;
    await popup.waitForTimeout(2000);
  }
  console.log("SCRAPE STATUS:", status);

  const previewRows = await popup
    .$$eval("#preview tbody tr, #preview table tr", (els) => els.length)
    .catch(() => 0);
  console.log("Preview rows rendered:", previewRows);

  const sectionOptionsAfter = await popup.$$eval("#sectionSelect option", (els) =>
    els.map((e) => e.textContent)
  );
  console.log("SECTIONS AFTER SCRAPE:", sectionOptionsAfter);

  await popup.screenshot({ path: process.argv[4] || "scrape_full_screenshot.png" });
  console.log("Screenshot saved.");

  await context.close();
})().catch((err) => {
  console.error("DRIVER ERROR:", err);
  process.exit(1);
});
