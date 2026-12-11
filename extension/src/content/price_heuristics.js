// Shared text-pattern heuristics for fields e-commerce sites don't expose
// via schema.org (old price, discount %, stock count, rating). Used by both
// detail_extractor.js (whole document, single-product page) and
// field_extractor.js (one repeating card/record). Single responsibility:
// pattern-matching heuristics only, scoped to a given root element.

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.priceHeuristics = (function () {
  const PRICE_PATTERN = /([$£€₦¥₹₵₱₩]|\b[A-Z]{3}\b)\s?[\d,.]+/;
  // \b ensures a whole class *token* match (space-separated in className),
  // not a bare substring — plain "old" would otherwise also match classes
  // like "household" or "bold". Covers both common conventions: a dedicated
  // "old-price"/"was-price" class, and sites (e.g. Jumia) that just use a
  // short standalone "old" token.
  const OLD_PRICE_CLASS_PATTERN = /\bold(-|_)?price\b|\bwas(-|_)?price\b|\bstrikethrough\b|\bold\b|\bwas\b/i;
  const OLD_PRICE_MAX_TEXT_LENGTH = 30;
  const DISCOUNT_PATTERN = /^-?\d{1,3}%$/;
  const STOCK_PATTERN = /(\d[\d,]*)\s*(?:items?|units?)?\s*(?:in stock|left|remaining)/i;
  // "4.3 (17)" / "3.7  (14703)" — a star-rating widget's numeric value and
  // review count, rendered as adjacent/sibling text rather than schema.org
  // microdata on most non-JSON-LD storefronts.
  const RATING_PATTERN = /(\d(?:\.\d)?)\s*\(([\d,]+)\)/;

  // Leaf elements only, excluding script/style — a <script> tag's textContent
  // is its own source code, which can spuriously match these text-pattern
  // heuristics (e.g. a code comment mentioning an example price).
  function leafTextElements(root) {
    return Array.from(root.querySelectorAll("*")).filter(
      (n) => n.children.length === 0 && n.tagName !== "SCRIPT" && n.tagName !== "STYLE"
    );
  }

  function findOldPrice(root) {
    const candidates = Array.from(root.querySelectorAll("del, s, strike, [class]"));
    const el = candidates.find((n) => {
      const isStruckTag = n.tagName === "DEL" || n.tagName === "S" || n.tagName === "STRIKE";
      const classMatch = OLD_PRICE_CLASS_PATTERN.test(n.className || "");
      const text = n.textContent.trim();
      return (
        (isStruckTag || classMatch) &&
        text.length <= OLD_PRICE_MAX_TEXT_LENGTH &&
        PRICE_PATTERN.test(text)
      );
    });
    return el ? el.textContent.trim() : null;
  }

  function findDiscount(root) {
    const el = leafTextElements(root).find((n) => DISCOUNT_PATTERN.test(n.textContent.trim()));
    return el ? el.textContent.trim() : null;
  }

  function findStockLeft(root) {
    const el = leafTextElements(root).find((n) => STOCK_PATTERN.test(n.textContent));
    if (!el) return null;
    return el.textContent.match(STOCK_PATTERN)[0].trim();
  }

  function findRating(root) {
    const el = leafTextElements(root).find((n) => RATING_PATTERN.test(n.textContent.trim()));
    if (!el) return null;
    const match = el.textContent.trim().match(RATING_PATTERN);
    return { value: match[1], count: match[2] };
  }

  const SHIPPING_METHOD_PATTERN =
    /(pickup( station)?|home delivery|door delivery|standard shipping|express shipping)/i;

  function findShippingFees(root) {
    const fees = {};
    leafTextElements(root).forEach((n) => {
      const text = n.textContent.trim();
      if (!SHIPPING_METHOD_PATTERN.test(text) || !PRICE_PATTERN.test(text)) return;
      const method = text.match(SHIPPING_METHOD_PATTERN)[0];
      const price = text.match(PRICE_PATTERN)[0];
      fees[method] = price;
    });
    return fees;
  }

  return {
    PRICE_PATTERN,
    leafTextElements,
    findOldPrice,
    findDiscount,
    findStockLeft,
    findRating,
    findShippingFees,
  };
})();
