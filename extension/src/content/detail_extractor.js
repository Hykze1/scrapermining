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

// "Brand: Syinix | Similar products from Syinix" style line — not a
// structured field on many sites, just a labeled text block.
function findBrandText() {
  const el = Array.from(document.querySelectorAll("*")).find((n) => {
    const text = n.textContent.replace(/\s+/g, " ").trim();
    return /^brand\s*:/i.test(text) && text.length < 150;
  });
  if (!el) return null;
  const text = el.textContent.replace(/\s+/g, " ").trim();
  const match = text.match(/^brand\s*:\s*([^|]+)/i);
  return match ? match[1].trim() : null;
}

function fieldsFromHeuristics() {
  const { findOldPrice, findDiscount, findStockLeft, findShippingFees } =
    window.ScraperMining.priceHeuristics;
  const fields = {};

  const oldPrice = findOldPrice(document);
  if (oldPrice) fields["Old Price"] = oldPrice;

  const discount = findDiscount(document);
  if (discount) fields["Discount"] = discount;

  const stock = findStockLeft(document);
  if (stock) fields["Stock Left"] = stock;

  const shippingFees = findShippingFees(document);
  Object.entries(shippingFees).forEach(([method, price]) => {
    fields[`${method} Fee`] = price;
  });

  return fields;
}

// Returns null when the page doesn't look like a product detail page (no
// price found anywhere), so the caller can fall back to section detection.
//
// requireStructuredData: when true, refuses to call the page a product
// detail page unless schema.org JSON-LD/microdata Product data is present.
// Callers pass this when the page already has real repeating sections
// elsewhere (e.g. a retail homepage with several carousels) — on such a
// page, stray discount/stock/price-looking text is near-guaranteed
// somewhere, so the heuristics-only path alone is too easily tripped into a
// false positive. Structured data is a much stronger signal since a real
// detail page emits it on purpose (for SEO), so it's safe to trust even
// when sections exist elsewhere on the page.
window.ScraperMining.extractProductDetail = function extractProductDetail(requireStructuredData) {
  const product = findProductJsonLd();
  const microdataFields = fieldsFromMicrodata();
  if (requireStructuredData && !product && !microdataFields["Title"] && !microdataFields["New Price"]) {
    return null;
  }

  const fields = {
    ...microdataFields,
    ...fieldsFromJsonLd(product),
    ...fieldsFromHeuristics(),
  };

  if (!fields["Title"]) {
    const h1 = document.querySelector("h1");
    if (h1) fields["Title"] = h1.textContent.trim();
  }
  if (!fields["URL"]) fields["URL"] = location.href;
  if (!fields["Brand"]) {
    const brand = findBrandText();
    if (brand) fields["Brand"] = brand;
  }

  // DOM fallbacks below only apply when structured data (JSON-LD/microdata)
  // didn't already supply the field, since these text-pattern matches are
  // less reliable than schema.org data.

  // This "is it even a detail page" decision is made BEFORE the New Price
  // DOM fallback runs, using only structured New Price / heuristic Old
  // Price — both strong signals a real product page already has. The DOM
  // fallback's mere presence (some price-looking text) is too weak a
  // signal on its own: a listing/grid page almost always has *some* price
  // text on it too, so letting it count here would misclassify every
  // listing page as a single-product detail page.
  const hasStrongPriceSignal = fields["New Price"] || fields["Old Price"];

  if (hasStrongPriceSignal && !fields["New Price"]) {
    const newPrice = window.ScraperMining.priceHeuristics.findNewPrice(document);
    if (newPrice) fields["New Price"] = newPrice;
  }

  if (!fields["Rating"]) {
    const rating = window.ScraperMining.priceHeuristics.findRating(document);
    if (rating) {
      if (rating.value) fields["Rating"] = rating.value;
      if (rating.count) fields["Review Count"] = rating.count;
    }
  }

  if (!fields["Stock Left"]) {
    const stockText = window.ScraperMining.priceHeuristics.findStockText(document);
    if (stockText) fields["Availability"] = fields["Availability"] || stockText;
  }

  const hasPrice = fields["New Price"] || fields["Old Price"];
  if (!hasPrice) return null;

  return fields;
};
