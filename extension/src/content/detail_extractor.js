// Extracts fields from a single-product DETAIL page (not a repeating list
// section — see field_extractor.js for that). Generic across e-commerce
// sites: prefers the schema.org Product data most storefronts already emit
// (JSON-LD or itemprop microdata), then falls back to DOM heuristics for
// fields schema.org has no standard slot for (old price, discount %, stock
// count, shipping fee options).

window.ScraperMining = window.ScraperMining || {};

function findProductJsonLd() {
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const script of scripts) {
    let data;
    try {
      data = JSON.parse(script.textContent);
    } catch {
      continue;
    }
    const nodes = Array.isArray(data) ? data : data["@graph"] || [data];
    const product = nodes.find((n) => {
      const type = n && n["@type"];
      return type === "Product" || (Array.isArray(type) && type.includes("Product"));
    });
    if (product) return product;
  }
  return null;
}

function fieldsFromJsonLd(product) {
  const fields = {};
  if (!product) return fields;

  if (product.name) fields["Title"] = product.name;
  if (product.brand) fields["Brand"] = product.brand.name || product.brand;
  if (product.model) fields["Model"] = product.model;
  if (product.sku) fields["SKU"] = product.sku;
  if (product.image) {
    fields["Image"] = Array.isArray(product.image) ? product.image[0] : product.image;
  }

  const rating = product.aggregateRating;
  if (rating) {
    if (rating.ratingValue) fields["Rating"] = String(rating.ratingValue);
    if (rating.reviewCount) fields["Review Count"] = String(rating.reviewCount);
  }

  const offer = Array.isArray(product.offers) ? product.offers[0] : product.offers;
  if (offer) {
    if (offer.price) fields["New Price"] = offer.priceCurrency
      ? `${offer.priceCurrency} ${offer.price}`
      : String(offer.price);
    if (offer.availability) fields["Availability"] = String(offer.availability).replace(/^.*schema\.org\//, "");
    if (offer.url) fields["URL"] = offer.url;
  }

  return fields;
}

// Fallback for sites that don't emit JSON-LD: standard schema.org microdata
// attributes (itemprop="name"/"price"/etc.), which are just as common.
function fieldsFromMicrodata() {
  const fields = {};
  const get = (prop) => document.querySelector(`[itemprop="${prop}"]`);

  const name = get("name");
  if (name) fields["Title"] = name.textContent.trim();

  const brand = get("brand");
  if (brand) fields["Brand"] = brand.getAttribute("content") || brand.textContent.trim();

  const price = get("price");
  if (price) fields["New Price"] = price.getAttribute("content") || price.textContent.trim();

  const rating = get("ratingValue");
  if (rating) fields["Rating"] = rating.getAttribute("content") || rating.textContent.trim();

  const reviewCount = get("reviewCount");
  if (reviewCount) fields["Review Count"] = reviewCount.getAttribute("content") || reviewCount.textContent.trim();

  return fields;
}

const OLD_PRICE_SELECTOR = "del, s, strike, [class*='old-price' i], [class*='was-price' i], [class*='strikethrough' i]";
const PRICE_PATTERN = /([$£€₦¥₹₵₱₩]|\b[A-Z]{3}\b)\s?[\d,.]+/;

// Leaf elements only, excluding script/style — a <script> tag's textContent
// is its own source code, which can spuriously match these text-pattern
// heuristics (e.g. a code comment mentioning an example price).
function leafTextElements() {
  return Array.from(document.querySelectorAll("*")).filter(
    (n) => n.children.length === 0 && n.tagName !== "SCRIPT" && n.tagName !== "STYLE"
  );
}

function findOldPrice() {
  const el = Array.from(document.querySelectorAll(OLD_PRICE_SELECTOR)).find((n) =>
    PRICE_PATTERN.test(n.textContent)
  );
  return el ? el.textContent.trim() : null;
}

function findDiscount() {
  const el = leafTextElements().find((n) => /^-?\d{1,3}%$/.test(n.textContent.trim()));
  return el ? el.textContent.trim() : null;
}

const STOCK_PATTERN = /(\d[\d,]*)\s*(?:items?|units?)?\s*(?:in stock|left|remaining)/i;

function findStockLeft() {
  const el = leafTextElements().find((n) => STOCK_PATTERN.test(n.textContent));
  if (!el) return null;
  return el.textContent.match(STOCK_PATTERN)[0].trim();
}

// Shipping/delivery options are usually a short labeled list ("Pickup
// Station — ₦1,000", "Door Delivery — ₦1,600"). Collect every leaf node
// whose text names a delivery method AND contains a price, pairing the
// method label with its fee.
const SHIPPING_METHOD_PATTERN = /(pickup( station)?|home delivery|door delivery|standard shipping|express shipping)/i;

function findShippingFees() {
  const fees = {};
  leafTextElements().forEach((n) => {
    const text = n.textContent.trim();
    if (!SHIPPING_METHOD_PATTERN.test(text) || !PRICE_PATTERN.test(text)) return;
    const method = text.match(SHIPPING_METHOD_PATTERN)[0];
    const price = text.match(PRICE_PATTERN)[0];
    fees[method] = price;
  });
  return fees;
}

function fieldsFromHeuristics() {
  const fields = {};

  const oldPrice = findOldPrice();
  if (oldPrice) fields["Old Price"] = oldPrice;

  const discount = findDiscount();
  if (discount) fields["Discount"] = discount;

  const stock = findStockLeft();
  if (stock) fields["Stock Left"] = stock;

  const shippingFees = findShippingFees();
  Object.entries(shippingFees).forEach(([method, price]) => {
    fields[`Shipping (${method})`] = price;
  });

  return fields;
}

// Returns null when the page doesn't look like a product detail page (no
// price found anywhere), so the caller can fall back to section detection.
window.ScraperMining.extractProductDetail = function extractProductDetail() {
  const product = findProductJsonLd();
  const fields = {
    ...fieldsFromMicrodata(),
    ...fieldsFromJsonLd(product),
    ...fieldsFromHeuristics(),
  };

  if (!fields["Title"]) {
    const h1 = document.querySelector("h1");
    if (h1) fields["Title"] = h1.textContent.trim();
  }
  if (!fields["URL"]) fields["URL"] = location.href;

  const hasPrice = fields["New Price"] || fields["Old Price"];
  if (!hasPrice) return null;

  return fields;
};
