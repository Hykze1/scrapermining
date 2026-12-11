const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto("https://books.toscrape.com/");
  const groups = await page.evaluate(() => {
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
          results.push({ sig, count: children.length, parentTag: parent.tagName, parentClass: parent.className });
        }
      }
    });
    return results.sort((a,b)=>b.count-a.count).slice(0,10);
  });
  console.log(JSON.stringify(groups, null, 2));
  await browser.close();
})();
