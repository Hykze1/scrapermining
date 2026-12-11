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

  // Rating fallback — only when structured data (JSON-LD/microdata) didn't
  // already supply it, since this text-pattern match is less reliable.
  if (!fields["Rating"]) {
    const rating = window.ScraperMining.priceHeuristics.findRating(document);
    if (rating) {
      fields["Rating"] = rating.value;
      fields["Review Count"] = rating.count;
    }
  }

  const hasPrice = fields["New Price"] || fields["Old Price"];
  if (!hasPrice) return null;

  return fields;
};
