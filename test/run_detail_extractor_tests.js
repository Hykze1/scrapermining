// Offline test harness for detail_extractor.js. Loads local fixture HTML
// files in a real browser (no live network, no fetch-tool dependency),
// injects the actual extension source file, and asserts on its output.
// Run: node test/run_detail_extractor_tests.js

const { chromium } = require("playwright");
const path = require("path");

const HEURISTICS_PATH = path.resolve(__dirname, "../extension/src/content/price_heuristics.js");
const EXTRACTOR_PATH = path.resolve(__dirname, "../extension/src/content/detail_extractor.js");
const FIXTURES_DIR = path.resolve(__dirname, "fixtures");

const CASES = [
  {
    fixture: "jsonld_product.html",
    expect: {
      Title: "Syinix Electric Kettle 1.8L - Stainless Steel",
      Brand: "Syinix",
      SKU: "SYX-EK180",
      Rating: "4.3",
      "Review Count": "212",
      "New Price": "NGN 9500",
      Availability: "InStock",
      "Old Price": "NGN 14,000",
      Discount: "-32%",
      "Stock Left": "8 items left",
    },
  },
  {
    fixture: "microdata_product.html",
    expect: {
      Title: 'Infinix Hot 40 Pro 6.78" 8GB RAM 256GB ROM',
      Brand: "Infinix",
      "New Price": "135000",
      Rating: "4.1",
      "Review Count": "58",
      "Old Price": "₦165,000",
      Discount: "-18%",
      "Stock Left": "3 units remaining",
    },
  },
  {
    fixture: "heuristics_only_product.html",
    expect: {
      Title: "Generic Wireless Earbuds Pro",
      "Old Price": "$49.99",
      Discount: "-25%",
      "Stock Left": "5 items in stock",
    },
  },
  {
    fixture: "listing_page_negative.html",
    expectNull: true,
  },
  {
    // Reproduces the real Jumia-homepage bug: a page with a real repeating
    // card section (so detect.js would call extractProductDetail with
    // requireStructuredData=true) and scattered discount/old-price/stock
    // text elsewhere on the page, but no JSON-LD/microdata Product data at
    // all. Without requireStructuredData, the heuristics alone would (and
    // did, in production) false-positive this as a single product detail
    // page. With requireStructuredData=true, it must return null so
    // detect.js doesn't inject a bogus "Product Detail" section ahead of
    // the real ones.
    fixture: "homepage_with_sections_negative.html",
    requireStructuredData: true,
    expectNull: true,
  },
  {
    // Built from markup the user pasted directly off a live Jumia detail
    // page — no JSON-LD/microdata at all, so every field here must come
    // from the DOM heuristics (computed-style old price, DOM new-price
    // fallback, "X out of 5" + separate count-only rating, and shipping
    // fee/method label split across sibling elements).
    fixture: "jumia_real_detail_page.html",
    expect: {
      Title: "Syinix 2.2L Electric Kettle - Silver SKE22U1",
      Brand: "Syinix",
      "New Price": "₦ 5,999",
      "Old Price": "₦ 7,229",
      Discount: "17%",
      Rating: "3.9",
      "Review Count": "17123",
      "Pickup Station Fee": "₦ 1,000",
      "Door Delivery Fee": "₦ 1,600",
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
    // Fresh page per fixture — reusing one page across file:// navigations
    // let stale shipping-fee matches from a prior fixture leak into later
    // results (bfcache/navigation reuse), so isolate each case fully.
    const page = await browser.newPage();
    const fixturePath = path.join(FIXTURES_DIR, testCase.fixture);
    await page.goto(`file://${fixturePath}`, { waitUntil: "load" });
    await page.addScriptTag({ path: HEURISTICS_PATH });
    await page.addScriptTag({ path: EXTRACTOR_PATH });

    const result = await page.evaluate(
      (requireStructuredData) => window.ScraperMining.extractProductDetail(requireStructuredData),
      testCase.requireStructuredData || false
    );
    await page.close();

    console.log(`\n=== ${testCase.fixture} ===`);
    if (testCase.expectNull) {
      if (result === null) {
        console.log("PASS: correctly returned null (not a product detail page)");
      } else {
        console.log("FAIL: expected null, got:", result);
        failures++;
      }
      continue;
    }

    if (result === null) {
      console.log("FAIL: extractor returned null, expected fields:", testCase.expect);
      failures++;
      continue;
    }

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
