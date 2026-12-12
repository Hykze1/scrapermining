// Single responsibility: given the current document IS an individual
// product's own page, read its delivery/shipping fee sidebar (the only place
// this data exists — it's never present on a listing/card page) and return
// it as plain fields, e.g. { "Pickup Station Fee": "₦ 750", "Door Delivery Fee": "₦ 1,550" }.

window.ScraperMining = window.ScraperMining || {};

// The delivery-fee sidebar is often hydrated by client-side JS shortly after
// the tab's "complete" event fires (e.g. a follow-up API call resolving the
// user's default/saved address), so a single synchronous read can run before
// it exists. Poll briefly instead of assuming it's there immediately.
const FEE_POLL_INTERVAL_MS = 400;
const FEE_POLL_MAX_WAIT_MS = 4000;

window.ScraperMining.extractDeliveryFees = async function extractDeliveryFees() {
  const { findShippingFees } = window.ScraperMining.priceHeuristics;
  const start = Date.now();
  let shippingFees = findShippingFees(document);

  while (Object.keys(shippingFees).length === 0 && Date.now() - start < FEE_POLL_MAX_WAIT_MS) {
    await new Promise((resolve) => setTimeout(resolve, FEE_POLL_INTERVAL_MS));
    shippingFees = findShippingFees(document);
  }

  const fields = {};
  Object.entries(shippingFees).forEach(([method, price]) => {
    fields[`${method} Fee`] = price;
  });
  return fields;
};

window.ScraperMining.extractDeliveryFees();
