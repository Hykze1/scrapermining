// Rejects low-signal/false-positive extractions before they're shown to the
// user. Single responsibility: validation only.

window.ScraperMining = window.ScraperMining || {};

// A detected group is only trustworthy if most of its records actually
// yielded a Title or Price — otherwise it's probably a false positive (e.g.
// a nav menu or a row of social icons), not real data.
window.ScraperMining.isValidExtraction = function isValidExtraction(records) {
  if (records.length === 0) return false;
  const withSignal = records.filter((r) => r["Title"] || r["Price"]).length;
  return withSignal / records.length >= 0.6; // at least 60% of records look real
};
