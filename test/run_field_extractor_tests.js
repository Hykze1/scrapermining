// Offline test harness for field_extractor.js (repeating card/record fields,
// not the single-product detail page — see run_detail_extractor_tests.js).
// Run: node test/run_field_extractor_tests.js

const { chromium } = require("playwright");
const path = require("path");

const HEURISTICS_PATH = path.resolve(__dirname, "../extension/src/content/price_heuristics.js");
const EXTRACTOR_PATH = path.resolve(__dirname, "../extension/src/content/field_extractor.js");
const FIXTURES_DIR = path.resolve(__dirname, "fixtures");

const CASES = [
  {
    fixture: "flash_sale_card.html",
    recordSelector: ".card",
    expect: {
      Price: "₦ 5,999",
      Title: "Syinix 2.2L Electric Kettle - Silver SKE22U1",
      "Old Price": "₦ 7,229",
      Discount: "-17%",
      "Stock Left": "20 items in stock",
      Rating: "3.9",
      "Review Count": "17104",
    },
  },
];

function checkFields(actual, expected) {
  const mismatches = [];
  for (const [key, value] of Object.entries(expected)) {
    if (actual[key] !== value) {
      mismatches.push(`  ${key}: expected ${JSON.stringify(value)}, got ${JSON.stringify(actual[key])}`);
    }
  }
  return mismatches;
}

(async () => {
  const browser = await chromium.launch();

  let failures = 0;

  for (const testCase of CASES) {
    const page = await browser.newPage();
    const fixturePath = path.join(FIXTURES_DIR, testCase.fixture);
    await page.goto(`file://${fixturePath}`, { waitUntil: "load" });
    await page.addScriptTag({ path: HEURISTICS_PATH });
    await page.addScriptTag({ path: EXTRACTOR_PATH });

    const result = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return window.ScraperMining.extractFieldsFromRecord(el);
    }, testCase.recordSelector);
    await page.close();

    console.log(`\n=== ${testCase.fixture} ===`);
    const mismatches = checkFields(result, testCase.expect);
    if (mismatches.length === 0) {
      console.log("PASS: all expected fields matched");
      console.log("  Full output:", result);
    } else {
      console.log("FAIL: field mismatches:");
      mismatches.forEach((m) => console.log(m));
      console.log("  Full output:", result);
      failures++;
    }
  }

  await browser.close();

  console.log(`\n${CASES.length - failures}/${CASES.length} cases passed.`);
  process.exit(failures > 0 ? 1 : 0);
})().catch((err) => {
  console.error("TEST RUNNER ERROR:", err);
  process.exit(1);
});
