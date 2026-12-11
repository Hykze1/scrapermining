# ScraperMining

A browser extension that scrapes structured data from any web page, generically — not tied to a specific site.

Paste a link (or run against the current tab), the extension detects repeating element sections on the page (listings, cards, carousels, etc.), lets you pick which section to extract, and exports the result as CSV or JSON.

## How it works

1. **Detection** (`extension/src/content/`) — finds candidate repeating-element groups on the page (`dom_grouper.js`), scores them (`group_scorer.js`), extracts fields from them (`field_extractor.js`), validates the extraction (`extraction_validator.js`), handles pagination (`pagination.js`), and surfaces anti-bot signals (`antibot_tier1.js`). `section_finder.js` composes these to return *all* good sections on the page (a page can have several distinct repeating sections, e.g. multiple carousels), and `detect.js` is the thin orchestrator injected into the page.
2. **Product detail extraction** (`detail_extractor.js`) — for a single product page (not a listing), pulls richer fields generically across e-commerce sites: title, brand, model, rating, review count, new/old price, discount %, stock left, and shipping fee per delivery method. Reads schema.org JSON-LD/microdata first (most storefronts emit it), falling back to DOM heuristics for fields schema.org has no standard slot for.
3. **Popup UI** (`extension/src/popup/`) — lets the user pick a section, preview it (`preview.js`), and export as CSV (`csv_export.js`) or JSON (`json_export.js`).
4. **Background** (`extension/src/background.js`) — coordinates the content scripts and popup.

## Development

Load `extension/` as an unpacked extension in Chrome (`chrome://extensions` → Developer mode → Load unpacked).

`inspect.js` / `inspect_bbc.js` / `test_driver.js` are standalone scripts for manually driving/debugging the detection logic outside the extension popup.
