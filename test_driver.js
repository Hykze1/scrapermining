const { chromium } = require("playwright");
const path = require("path");
const os = require("os");
const fs = require("fs");

const EXT_PATH = path.resolve(__dirname, "extension");
const TEST_URL = process.argv[2] || "https://books.toscrape.com/";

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

  // Wait for the extension's service worker to register so we can get its id.
  let sw = context.serviceWorkers()[0];
  if (!sw) {
    sw = await context.waitForEvent("serviceworker", { timeout: 10000 });
  }
  const extensionId = sw.url().split("/")[2];
  console.log("Extension ID:", extensionId);

  // Open the target page in its own tab first (extension's Analyze button
  // navigates the active tab, so make it the active one).
  const page = await context.newPage();
  page.on("console", (msg) => console.log("[page console]", msg.text()));
  page.on("pageerror", (err) => console.log("[page error]", err.message));
  await page.goto(TEST_URL, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1000);

  // Open the popup directly as a page (works for testing logic even though
  // it's not the literal toolbar popup UI).
  const popup = await context.newPage();
  popup.on("console", (msg) => console.log("[popup console]", msg.text()));
  popup.on("pageerror", (err) => console.log("[popup error]", err.message));
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);

  // Popup.js queries chrome.tabs for the *active* tab and navigates it. Since
  // we opened the popup as a normal tab (not a real toolbar popup), it became
  // "active" itself. Re-activate the target content tab before clicking so
  // popup.js's active-tab lookup resolves to the right one.
  await page.bringToFront();
  await popup.fill("#urlInput", TEST_URL);
  await popup.click("#analyzeBtn");

  // Poll for completion instead of a fixed sleep — heavy/ad-laden real sites
  // can take much longer than a simple test page to finish loading + detecting.
  const MAX_WAIT_MS = 45000;
  const start = Date.now();
  let status = "";
  while (Date.now() - start < MAX_WAIT_MS) {
    status = (await popup.textContent("#status")) || "";
    if (!status.startsWith("Loading page") && !status.startsWith("Detecting")) break;
    await popup.waitForTimeout(1000);
  }
  console.log("STATUS:", status);

  const columns = await popup.$$eval(".col-row span", (els) =>
    els.map((e) => e.textContent)
  );
  console.log("COLUMNS (current section):", columns);

  const sectionOptions = await popup
    .$$eval("#sectionSelect option", (els) => els.map((e) => e.textContent))
    .catch(() => []);
  if (sectionOptions.length > 0) {
    console.log("SECTIONS:", sectionOptions);
  }

  const csvVisible = await popup.isVisible("#extractCsvBtn");
  const jsonVisible = await popup.isVisible("#extractJsonBtn");
  console.log("Export buttons visible (CSV/JSON):", csvVisible, jsonVisible);

  const previewRows = await popup.$$eval("#preview tbody tr, #preview table tr", (els) => els.length).catch(() => 0);
  console.log("Preview rows rendered:", previewRows);

  await popup.screenshot({ path: process.argv[3] || "popup_screenshot.png" });
  console.log("Screenshot saved.");

  await context.close();
})().catch((err) => {
  console.error("DRIVER ERROR:", err);
  process.exit(1);
});
