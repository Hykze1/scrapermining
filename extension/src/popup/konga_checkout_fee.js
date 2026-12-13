// Single responsibility: orchestrates Konga's login -> add-to-cart ->
// checkout -> read-fee -> clear-cart sequence across multiple page
// navigations in one background tab. Konga has no fixed, publicly-visible
// delivery fee anywhere pre-checkout (see konga_checkout_dom.js for the
// investigation this is based on) — reaching checkout with a logged-in
// account and a saved default address is the only way to read a real fee.
//
// Uses one shared dummy account so every ScraperMining user gets the same
// account rather than each needing to sign up (and verify) their own. The
// account already has "12 Admiralty Way, Lekki Phase 1, Eti Osa, Lagos" set
// as its default shipping address.

window.ScraperMiningPopup = window.ScraperMiningPopup || {};

const KONGA_DUMMY_ACCOUNT = {
  email: "chidinma.okeke1797199192052@mailinator.com",
  password: "KongaBuyer2026!",
};

const KONGA_SETTLE_WAIT_MS = 2500;
const KONGA_NAV_FALLBACK_MS = 15000;
const KONGA_DOM_FILES = ["src/content/konga_checkout_dom.js"];

function kongaWait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function kongaNavigate(tabId, url) {
  return new Promise((resolve) => {
    let settled = false;
    function finish() {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }
    function listener(updatedTabId, info) {
      if (updatedTabId === tabId && info.status === "complete") finish();
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.update(tabId, { url });
    setTimeout(finish, KONGA_NAV_FALLBACK_MS);
  });
}

async function kongaInjectDom(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: KONGA_DOM_FILES });
}

async function kongaEnsureLoggedIn(tabId) {
  await kongaNavigate(tabId, "https://www.konga.com/account/profile");
  await kongaWait(KONGA_SETTLE_WAIT_MS);
  await kongaInjectDom(tabId);
  const [{ result: alreadyLoggedIn }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => window.ScraperMining.kongaIsLoggedIn(),
  });
  if (alreadyLoggedIn) return true;

  await kongaNavigate(tabId, "https://www.konga.com/account/login");
  await kongaWait(KONGA_SETTLE_WAIT_MS);
  await kongaInjectDom(tabId);
  const [{ result: submitted }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (email, password) => window.ScraperMining.kongaSubmitLogin(email, password),
    args: [KONGA_DUMMY_ACCOUNT.email, KONGA_DUMMY_ACCOUNT.password],
  });
  if (!submitted) return false;

  // Clicking Login is a client-side (SPA) state change, not a real page
  // navigation — there's no "complete" tab-status event to wait for, and
  // how long the session cookie takes to actually apply varies run to run
  // (confirmed live: a fixed wait was sometimes enough, sometimes not).
  // Force a fresh page load (so the check reflects the real session cookie,
  // not in-place client state) and poll it rather than trusting one fixed
  // wait to always be long enough.
  const LOGIN_POLL_INTERVAL_MS = 2000;
  const LOGIN_POLL_MAX_ATTEMPTS = 5;
  for (let attempt = 0; attempt < LOGIN_POLL_MAX_ATTEMPTS; attempt++) {
    await kongaWait(LOGIN_POLL_INTERVAL_MS);
    await kongaNavigate(tabId, "https://www.konga.com/account/profile");
    await kongaWait(KONGA_SETTLE_WAIT_MS);
    await kongaInjectDom(tabId);
    const [{ result: loggedInNow }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => window.ScraperMining.kongaIsLoggedIn(),
    });
    if (loggedInNow) return true;
  }
  return false;
}

// Each fee reading must reflect exactly ONE product's own checkout, since
// Konga's "Delivery Fee" line is an aggregate across everything in the
// cart — any leftover item from a previous record would silently corrupt
// every fee read after it. Bounded attempts so a page that unexpectedly
// has no "Remove Item" control (already empty, or markup changed) can't
// loop forever.
async function kongaClearCart(tabId) {
  await kongaNavigate(tabId, "https://www.konga.com/cart");
  await kongaWait(KONGA_SETTLE_WAIT_MS);
  await kongaInjectDom(tabId);
  for (let i = 0; i < 10; i++) {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => window.ScraperMining.kongaRemoveFirstCartItem(),
    });
    if (!result || !result.removed) break;
    await kongaWait(1200);
  }
}

window.ScraperMiningPopup.fetchKongaFeeViaCheckout = async function fetchKongaFeeViaCheckout(tabId, record) {
  try {
    const loggedIn = await kongaEnsureLoggedIn(tabId);
    if (!loggedIn) return null;

    await kongaClearCart(tabId);

    await kongaNavigate(tabId, record.URL);
    await kongaWait(KONGA_SETTLE_WAIT_MS);
    await kongaInjectDom(tabId);
    const [{ result: added }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => window.ScraperMining.kongaClickAddToCart(),
    });
    if (!added) return null;
    await kongaWait(KONGA_SETTLE_WAIT_MS);

    // Must reach checkout by clicking the cart page's own "Checkout"
    // button, not by navigating straight to /checkout — a raw URL
    // navigation skips whatever client-side state that click sets, and
    // checkout comes up with no delivery address selected at all even
    // though the account has one saved (see konga_checkout_dom.js).
    await kongaNavigate(tabId, "https://www.konga.com/cart");
    await kongaWait(KONGA_SETTLE_WAIT_MS);
    await kongaInjectDom(tabId);
    const [{ result: checkoutClicked }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => window.ScraperMining.kongaClickCheckoutFromCart(),
    });
    if (!checkoutClicked) return null;

    // The checkout page computes the fee client-side after it loads, so
    // (like the login check above) a single fixed wait isn't reliably
    // enough — poll a few times rather than giving up on the first null.
    let fee = null;
    for (let attempt = 0; attempt < 4 && !fee; attempt++) {
      await kongaWait(KONGA_SETTLE_WAIT_MS);
      await kongaInjectDom(tabId);
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => window.ScraperMining.kongaReadCheckoutFee(),
      });
      fee = result;
    }

    await kongaClearCart(tabId);
    return fee;
  } catch {
    return null;
  }
};
