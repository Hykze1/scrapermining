const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto("https://www.bbc.com/news", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);
  const info = await page.evaluate(() => {
    function classSignature(el) {
      return el.tagName + "." + Array.from(el.classList).sort().join(".");
    }
    const results = [];
    document.querySelectorAll("body *").forEach((parent) => {
      if (parent.children.length < 3) return;
      const bySig = new Map();
      for (const child of parent.children) {
        const sig = classSignature(child);
        if (!bySig.has(sig)) bySig.set(sig, []);
        bySig.get(sig).push(child);
      }
      for (const [sig, children] of bySig) {
        if (children.length >= 3) {
          const sample = children[0];
          const priceMatch = Array.from(sample.querySelectorAll("*")).find(n => /[$£€]\s?\d/.test(n.textContent));
          results.push({ sig, count: children.length, priceSample: priceMatch ? priceMatch.textContent.trim().slice(0,80) : null });
        }
      }
    });
    return results.filter(r => r.priceSample).slice(0, 10);
  });
  console.log(JSON.stringify(info, null, 2));
  await browser.close();
})();
