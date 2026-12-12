// Pulls field values (Title/Price/Image/URL/Text) out of a single record
// element. Single responsibility: per-record field extraction only.

window.ScraperMining = window.ScraperMining || {};

// A real price is a short, standalone piece of text (e.g. "$24.99"), not a
// currency symbol buried somewhere inside a long paragraph/headline blob. On
// a news page, an article summary can legitimately mention "$1 billion" —
// matching that as a "price" is a false positive. Require both the pattern
// match AND that the element's own trimmed text is short and leaf-like.
const PRICE_MAX_TEXT_LENGTH = 20;

window.ScraperMining.extractFieldsFromRecord = function extractFieldsFromRecord(el) {
  const fields = {};

  // Currency symbols: $ £ € ₦ (Naira) ¥ ₹ (Rupee) ₵ (Cedi) ₱ (Peso) ₩ (Won),
  // plus common 3-letter codes (NGN, USD, GBP, EUR, KES, GHS, ZAR...) since
  // many sites render prices as "NGN 7,488" / "KES 1,200" rather than a symbol.
  const PRICE_PATTERN = /([$£€₦¥₹₵₱₩]|\b[A-Z]{3}\b)\s?\d/;

  const priceEl = Array.from(el.querySelectorAll("*")).find((n) => {
    const text = n.textContent.trim();
    return (
      text.length <= PRICE_MAX_TEXT_LENGTH &&
      n.children.length === 0 &&
      PRICE_PATTERN.test(text)
    );
  });
  if (priceEl) fields["Price"] = priceEl.textContent.trim();

  // Lazy-loaded images (common on e-commerce/content sites) leave `src` as a
  // tiny placeholder (a blank/transparent gif, or an inline data:image/svg+xml
  // stand-in) until the real image scrolls into view or a loader script
  // swaps it in. Reading `src` alone grabs that placeholder, not the real
  // photo. Prefer the common lazy-load attributes sites stash the real URL
  // in, falling back to `src` only if none are present or `src` itself looks
  // like real content (not a data: URI placeholder).
  const img = el.querySelector("img");
  if (img) {
    const lazyAttr =
      img.getAttribute("data-src") ||
      img.getAttribute("data-original") ||
      img.getAttribute("data-lazy-src") ||
      img.getAttribute("data-lazy") ||
      img.getAttribute("data-srcset")?.split(" ")[0];
    const srcLooksLikePlaceholder = (img.src || "").startsWith("data:");
    fields["Image"] = lazyAttr || (srcLooksLikePlaceholder ? "" : img.src);
    if (!fields["Image"]) delete fields["Image"];
  }

  // Some storefronts (e.g. Konga) wrap the entire card in a single <a>,
  // making the record element itself the link rather than a descendant of
  // it — querySelector only searches descendants, so check el itself first.
  const link = el.matches("a[href]") ? el : el.querySelector("a[href]");
  if (link) fields["URL"] = link.href;

  // Many storefront cards wrap the whole card (name + rating + price +
  // discount badge) in a single <a> with no heading tag inside — falling
  // back to that anchor's full textContent then grabs all of it concatenated
  // as "the title". Prefer a dedicated name/title element (an extremely
  // common class/itemprop convention across e-commerce sites) first.
  const TITLE_SELECTOR = '[class*="name" i], [class*="title" i], [itemprop="name"]';
  const heading = el.querySelector(TITLE_SELECTOR) || el.querySelector("h1,h2,h3,h4,strong,b");
  if (heading) {
    fields["Title"] = heading.textContent.trim();
  } else if (link) {
    // Last resort: the whole anchor's text. Trim off anything from the
    // price onward (rating/price/discount reliably follow the name in these
    // concatenated card layouts) so the title isn't duplicated noise.
    let title = link.textContent.trim();
    if (priceEl) {
      const priceText = priceEl.textContent.trim();
      const idx = title.indexOf(priceText);
      if (idx > 0) title = title.slice(0, idx).trim();
    }
    fields["Title"] = title;
  }

  const text = el.textContent.trim().replace(/\s+/g, " ");
  fields["Text"] = text.slice(0, 300);

  // Fields a card doesn't expose via plain structure but commonly renders as
  // text (rating, old/strikethrough price, discount badge, stock count) —
  // shared with detail_extractor.js's single-product-page heuristics.
  const { findOldPrice, findDiscount, findStockLeft, findRating } =
    window.ScraperMining.priceHeuristics;

  const oldPrice = findOldPrice(el);
  if (oldPrice) fields["Old Price"] = oldPrice;

  const discount = findDiscount(el);
  if (discount) fields["Discount"] = discount;

  const stock = findStockLeft(el);
  if (stock) fields["Stock Left"] = stock;

  const rating = findRating(el);
  if (rating) {
    fields["Rating"] = rating.value;
    fields["Review Count"] = rating.count;
  }

  return fields;
};
