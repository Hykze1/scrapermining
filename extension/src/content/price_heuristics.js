// Shared text-pattern heuristics for fields e-commerce sites don't expose
// via schema.org (old/new price, discount %, stock, rating, shipping fees).
// Used by both detail_extractor.js (whole document, single-product page)
// and field_extractor.js (one repeating card/record). Single
// responsibility: pattern-matching heuristics only, scoped to a root.
//
// These are deliberately layered (exact text match -> computed style ->
// container climbing) because the SAME site (Jumia) renders the same
// logical field differently depending on page type: a listing card
// strikes through the old price with class="old", while the detail page
// uses class="-lthr" (a minified utility class) for the identical thing.
// Guessing every class name in use is a losing game; a real line-through
// renders as text-decoration-line: line-through regardless of class name,
// so checking computed style generalizes across both and future sites too.

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.priceHeuristics = (function () {
  const PRICE_PATTERN = /([$£€₦¥₹₵₱₩]|\b[A-Z]{3}\b)\s?[\d,.]+/;
  const PRICE_MAX_TEXT_LENGTH = 30;
  // \b ensures a whole class *token* match (space-separated in className),
  // not a bare substring — plain "old" would otherwise also match classes
  // like "household" or "bold".
  const OLD_PRICE_CLASS_PATTERN = /\bold(-|_)?price\b|\bwas(-|_)?price\b|\bstrikethrough\b|\bold\b|\bwas\b/i;
  const DISCOUNT_PATTERN = /^-?\d{1,3}%$/;
  const STOCK_COUNT_PATTERN = /(\d[\d,]*)\s*(?:items?|units?)?\s*(?:in stock|left|remaining)/i;
  const STOCK_TEXT_PATTERN = /^(in stock|out of stock|sold out|available|unavailable)$/i;
  // "4.3 (17)" — value + count combined in one leaf.
  const RATING_COMBINED_PATTERN = /(\d(?:\.\d)?)\s*\(([\d,]+)\)/;
  // "3.9 out of 5" / "3.9/5" — value alone, rendered via a star-bar widget
  // with no count nearby (count is often a separate link elsewhere, see
  // RATING_COUNT_ONLY_PATTERN).
  const RATING_OUT_OF_5_PATTERN = /(\d(?:\.\d)?)\s*(?:out of|\/)\s*5\b/i;
  // "(17123 verified ratings)" / "(212 reviews)" — count alone, with the
  // "verified"/"ratings" wording *inside* the parens, not after them.
  const RATING_COUNT_ONLY_PATTERN = /\(([\d,]+)\s*(?:verified\s+)?(?:ratings?|reviews?)\)/i;
  const RATING_CONTAINER_CLASS_PATTERN = /\brating\b|\brev(iew)?s?\b|\brv\b/i;
  const SHIPPING_METHOD_PATTERN =
    /(pickup( station)?|home delivery|door delivery|standard shipping|express shipping)/i;
  const SHIPPING_LABEL_MAX_TEXT_LENGTH = 40;
  const SHIPPING_CONTEXT_PATTERN = /delivery fee|shipping fee/i;
  const SHIPPING_CLIMB_MAX_HOPS = 5;

  // Leaf elements only, excluding script/style — a <script> tag's textContent
  // is its own source code, which can spuriously match these text-pattern
  // heuristics (e.g. a code comment mentioning an example price).
  function leafTextElements(root) {
    return Array.from(root.querySelectorAll("*")).filter(
      (n) => n.children.length === 0 && n.tagName !== "SCRIPT" && n.tagName !== "STYLE"
    );
  }

  function isStrikethrough(n) {
    if (n.tagName === "DEL" || n.tagName === "S" || n.tagName === "STRIKE") return true;
    if (OLD_PRICE_CLASS_PATTERN.test(n.className || "")) return true;
    if (typeof getComputedStyle !== "function") return false;
    const decoration = getComputedStyle(n).textDecorationLine || getComputedStyle(n).textDecoration || "";
    return decoration.includes("line-through");
  }

  // Returns the element (not just its text) so findNewPrice can exclude it.
  function locateOldPriceEl(root) {
    return Array.from(root.querySelectorAll("*")).find((n) => {
      const text = n.textContent.trim();
      return (
        n.children.length === 0 &&
        text.length <= PRICE_MAX_TEXT_LENGTH &&
        PRICE_PATTERN.test(text) &&
        isStrikethrough(n)
      );
    });
  }

  function findOldPrice(root) {
    const el = locateOldPriceEl(root);
    return el ? el.textContent.trim() : null;
  }

  // A short leaf's nearby ancestors (within a couple of levels) mentioning
  // "delivery fee"/"shipping fee" means this price belongs to a shipping
  // option, not the product's own current price. Covers the split-leaf
  // case (method label and fee in separate sibling elements); the
  // combined-leaf case ("Home Delivery — $4.00") is caught directly by
  // testing the leaf's own text against SHIPPING_METHOD_PATTERN.
  function looksLikeShippingContext(n) {
    if (SHIPPING_METHOD_PATTERN.test(n.textContent.trim())) return true;
    let ancestor = n.parentElement;
    for (let hops = 0; ancestor && hops < 3; hops++, ancestor = ancestor.parentElement) {
      const text = ancestor.textContent;
      if (text.length > 500) break; // reached page-level content, not local context
      if (SHIPPING_CONTEXT_PATTERN.test(text)) return true;
    }
    return false;
  }

  // DOM fallback for sites with no schema.org price data at all. Picks the
  // first standalone price-looking leaf that isn't the struck-through old
  // price and doesn't sit inside a shipping-fee block.
  //
  // Deliberately NOT used to decide whether a page even IS a single-product
  // detail page (callers should still gate on a stronger signal first,
  // e.g. an already-found Old Price/Discount/structured price) — a listing
  // or grid page nearly always has *some* price-looking text on it too, so
  // treating this fallback's mere existence as proof of a detail page would
  // misclassify listing pages as detail pages.
  function findNewPrice(root) {
    const oldPriceEl = locateOldPriceEl(root);
    const el = leafTextElements(root).find((n) => {
      if (n === oldPriceEl) return false;
      const text = n.textContent.trim();
      if (text.length > PRICE_MAX_TEXT_LENGTH || !PRICE_PATTERN.test(text)) return false;
      if (DISCOUNT_PATTERN.test(text)) return false;
      return !looksLikeShippingContext(n);
    });
    return el ? el.textContent.trim() : null;
  }

  function findDiscount(root) {
    const el = leafTextElements(root).find((n) => DISCOUNT_PATTERN.test(n.textContent.trim()));
    return el ? el.textContent.trim() : null;
  }

  function findStockLeft(root) {
    const el = leafTextElements(root).find((n) => STOCK_COUNT_PATTERN.test(n.textContent));
    if (!el) return null;
    return el.textContent.match(STOCK_COUNT_PATTERN)[0].trim();
  }

  // Fallback when there's no numeric count (e.g. a plain "In stock" label,
  // with the real count injected client-side later via AJAX).
  function findStockText(root) {
    const el = leafTextElements(root).find((n) => STOCK_TEXT_PATTERN.test(n.textContent.trim()));
    return el ? el.textContent.trim() : null;
  }

  function findRating(root) {
    // Value + count combined in a single leaf (e.g. "4.3 (212)").
    const combined = leafTextElements(root).find((n) => RATING_COMBINED_PATTERN.test(n.textContent.trim()));
    if (combined) {
      const m = combined.textContent.trim().match(RATING_COMBINED_PATTERN);
      return { value: m[1], count: m[2] };
    }

    // Value and count split across sibling leaves under a rating/review-
    // labelled container (e.g. Jumia listing cards: <div class="rev">
    // <span class="rv-avg">3.5</span><span class="rv-cnt">(14342)</span></div>).
    const containers = Array.from(root.querySelectorAll("[class]")).filter((n) =>
      RATING_CONTAINER_CLASS_PATTERN.test(n.className || "")
    );
    for (const c of containers) {
      const text = c.textContent.replace(/\s+/g, " ").trim();
      const m = text.match(RATING_COMBINED_PATTERN);
      if (m) return { value: m[1], count: m[2] };
    }

    // Value-only star-bar widget (e.g. Jumia detail page: "3.9 out of 5"),
    // with the review count usually a separate link elsewhere on the page
    // (e.g. "(17123 verified ratings)").
    const outOf5 = Array.from(root.querySelectorAll("*")).find((n) => {
      const text = n.textContent.replace(/\s+/g, " ").trim();
      return text.length <= SHIPPING_LABEL_MAX_TEXT_LENGTH && RATING_OUT_OF_5_PATTERN.test(text);
    });
    const countOnly = leafTextElements(root).find((n) => RATING_COUNT_ONLY_PATTERN.test(n.textContent.trim()));
    if (outOf5 || countOnly) {
      const value = outOf5
        ? outOf5.textContent.replace(/\s+/g, " ").trim().match(RATING_OUT_OF_5_PATTERN)[1]
        : null;
      const count = countOnly ? countOnly.textContent.trim().match(RATING_COUNT_ONLY_PATTERN)[1] : null;
      return { value, count };
    }

    return null;
  }

  // Method label (e.g. "Pickup Station") and its fee are sometimes combined
  // in one leaf ("Pickup Station — ₦1,000") and sometimes in separate
  // sibling elements entirely (a method <h4> with the fee in a sibling
  // <div> several levels over). Check the label's own text first; only
  // climb ancestors — tightly scoped, short candidates only — when the
  // price isn't right there, to avoid picking up an unrelated price
  // elsewhere in a larger shared container.
  function findShippingFees(root) {
    const fees = {};
    const labels = leafTextElements(root).filter((n) => {
      const text = n.textContent.trim();
      return text.length <= SHIPPING_LABEL_MAX_TEXT_LENGTH && SHIPPING_METHOD_PATTERN.test(text);
    });

    labels.forEach((labelEl) => {
      const labelText = labelEl.textContent.trim();
      const method = labelText.match(SHIPPING_METHOD_PATTERN)[0];

      if (PRICE_PATTERN.test(labelText)) {
        fees[method] = labelText.match(PRICE_PATTERN)[0];
        return;
      }

      let container = labelEl.parentElement;
      let priceEl = null;
      for (
        let hops = 0;
        container && hops < SHIPPING_CLIMB_MAX_HOPS && !priceEl;
        hops++, container = container.parentElement
      ) {
        const containerText = container.textContent;
        // Bare proximity to the method keyword isn't enough — a short
        // feature blurb like "Pickup & Pay on Collection Available" can sit
        // right next to the product's own price with no real fee breakdown
        // at all, and climbing ancestors would otherwise misattribute that
        // price as the shipping fee. Require the climbed container to
        // actually say "delivery fee"/"shipping fee" somewhere, confirming
        // this is a real cost breakdown, not just incidental nearby text.
        if (containerText.length > 500) break; // left local context entirely
        if (!SHIPPING_CONTEXT_PATTERN.test(containerText)) continue;

        priceEl = leafTextElements(container).find((n) => {
          if (n === labelEl) return false;
          const text = n.textContent.trim();
          return text.length <= PRICE_MAX_TEXT_LENGTH && PRICE_PATTERN.test(text);
        });
      }
      if (priceEl) fees[method] = priceEl.textContent.trim().match(PRICE_PATTERN)[0];
    });

    return fees;
  }

  return {
    PRICE_PATTERN,
    leafTextElements,
    findOldPrice,
    findNewPrice,
    findDiscount,
    findStockLeft,
    findStockText,
    findRating,
    findShippingFees,
  };
})();
