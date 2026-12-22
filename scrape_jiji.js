// CLI: scrape chosen jiji.ng sessions (a category, or one of its
// subcategories) instead of always running everything.
//
//   node scrape_jiji.js --list                 list every available session
//   node scrape_jiji.js vehicles cars jobs      scrape just these slugs
//   node scrape_jiji.js --all                   scrape every category + subcategory
//
// Each session is scraped independently (its own browser tab pair, its own
// output file), so picking a handful costs nothing extra over picking one.

const { chromium } = require("playwright");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { scrapeSession } = require("./lib/jiji_session");

const EXT_PATH = path.resolve(__dirname, "extension");
const OUT_DIR = path.resolve(__dirname, "jiji_output");
const CATEGORIES = require("./jiji_categories.json");

function printList() {
  console.log("Available sessions (slug — label):\n");
  for (const cat of CATEGORIES) {
    console.log(`${cat.slug} — ${cat.label}`);
    for (const sub of cat.subcategories) {
      console.log(`  ${sub.slug} — ${sub.label}`);
    }
  }
}

function resolveSlugs(args) {
  if (args.includes("--all")) {
    return CATEGORIES.flatMap((cat) => [cat.slug, ...cat.subcategories.map((s) => s.slug)]);
  }
  const known = new Set(
    CATEGORIES.flatMap((cat) => [cat.slug, ...cat.subcategories.map((s) => s.slug)])
  );
  const unknown = args.filter((a) => !known.has(a));
  if (unknown.length > 0) {
    console.error(`Unknown session slug(s): ${unknown.join(", ")}`);
    console.error("Run with --list to see available slugs.");
    process.exit(1);
  }
  return args;
}

(async () => {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes("--list")) {
    printList();
    return;
  }

  const slugs = resolveSlugs(args);
  console.log(`Scraping ${slugs.length} session(s): ${slugs.join(", ")}`);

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
  for (const slug of slugs) {
    try {
      results.push(await scrapeSession(context, extensionId, slug, OUT_DIR));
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
