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

  const link = el.querySelector("a[href]");
  if (link) fields["URL"] = link.href;

  const heading = el.querySelector("h1,h2,h3,h4,strong,b") || el.querySelector("a");
  if (heading) fields["Title"] = heading.textContent.trim();

  const text = el.textContent.trim().replace(/\s+/g, " ");
  fields["Text"] = text.slice(0, 300);

  return fields;
};
