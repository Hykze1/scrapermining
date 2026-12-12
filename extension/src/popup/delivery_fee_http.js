// Fast path for delivery-fee fetching: Jumia (and likely other server-rendered
// storefronts) bakes the delivery-fee sidebar directly into the initial HTML
// response — no client-side API call or JS rendering involved. That means we
// can skip opening a browser tab entirely: fetch the raw HTML as text (the
// extension's own host_permissions cover cross-origin fetch, no CORS issue)
// and parse it with DOMParser, then reuse the same findShippingFees()
// heuristic already used for the live-DOM paths. Single responsibility: the
// HTTP-only fee lookup; falls back to the tab-based path in popup.js when
// this finds nothing (e.g. a site that only renders fees via client-side JS).

window.ScraperMiningPopup = window.ScraperMiningPopup || {};

window.ScraperMiningPopup.fetchDeliveryFeesHttp = async function fetchDeliveryFeesHttp(url) {
  const { findShippingFees } = window.ScraperMining.priceHeuristics;

  const res = await fetch(url);
  if (!res.ok) return null;
  const html = await res.text();

  const parsedDoc = new DOMParser().parseFromString(html, "text/html");
  const shippingFees = findShippingFees(parsedDoc);
  if (Object.keys(shippingFees).length === 0) return null;

  const fields = {};
  Object.entries(shippingFees).forEach(([method, price]) => {
    fields[`${method} Fee`] = price;
  });
  return fields;
};
