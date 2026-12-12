// Many homepages (e.g. Konga) only mount most of their product-carousel
// sections once the user scrolls near them (IntersectionObserver-driven lazy
// render) — scanning the DOM immediately after page load sees only the
// first screenful of sections. Single responsibility: scroll the page down
// in steps, giving each step a moment for newly-mounted content to settle,
// stopping early once the page stops growing (nothing new is loading) or a
// step budget is spent, then scrolling back to top so heading-relative
// label/position logic sees the page in its natural reading order.

window.ScraperMining = window.ScraperMining || {};

const SCROLL_STEP_PX = 2000;
const SCROLL_WAIT_MS = 500;
const MAX_SCROLL_STEPS = 20;
const STABLE_STEPS_TO_STOP = 2;

window.ScraperMining.triggerLazyLoad = async function triggerLazyLoad() {
  let lastHeight = document.body.scrollHeight;
  let stableCount = 0;

  for (let step = 0; step < MAX_SCROLL_STEPS && stableCount < STABLE_STEPS_TO_STOP; step++) {
    window.scrollBy(0, SCROLL_STEP_PX);
    await new Promise((resolve) => setTimeout(resolve, SCROLL_WAIT_MS));

    const newHeight = document.body.scrollHeight;
    if (newHeight === lastHeight) {
      stableCount++;
    } else {
      stableCount = 0;
      lastHeight = newHeight;
    }
  }

  window.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 300));
};
