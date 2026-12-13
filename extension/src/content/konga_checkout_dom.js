// Single responsibility: the small DOM reads/interactions needed to drive
// Konga's login -> add-to-cart -> checkout flow. Konga never publishes a
// fixed delivery fee anywhere pre-checkout (confirmed live: product pages
// only show delivery-time estimates, and the cart page explicitly says
// "Delivery charges not included yet... add your delivery address at
// checkout") — this is the only way to read a real fee for a Konga product.
// Pure DOM functions only; the actual multi-page navigation sequence lives
// in popup/konga_checkout_fee.js, which calls these one at a time.

window.ScraperMining = window.ScraperMining || {};

window.ScraperMining.kongaIsLoggedIn = function kongaIsLoggedIn() {
  const header = document.querySelector("header") || document.body;
  return /hi,\s*\w/i.test(header.textContent.slice(0, 500));
};

function setNativeInputValue(el, value) {
  const proto = Object.getPrototypeOf(el);
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

window.ScraperMining.kongaSubmitLogin = function kongaSubmitLogin(email, password) {
  const userField = document.querySelector('input[name="username"]');
  const passField = document.querySelector('input[name="password"]');
  if (!userField || !passField) return false;

  setNativeInputValue(userField, email);
  setNativeInputValue(passField, password);

  const loginBtn = Array.from(document.querySelectorAll("button")).find((b) =>
    /^login$/i.test((b.textContent || "").trim())
  );
  if (!loginBtn) return false;
  loginBtn.click();
  return true;
};

window.ScraperMining.kongaClickAddToCart = function kongaClickAddToCart() {
  const btn = Array.from(document.querySelectorAll("button, a")).find((b) =>
    /add to cart/i.test((b.textContent || "").trim())
  );
  if (!btn) return false;
  btn.click();
  return true;
};

// Navigating straight to /checkout by URL comes up with no delivery address
// selected at all ("Click on Add Delivery Address..."), even though the
// account has a saved default address — the address only gets auto-applied
// when reached by clicking the cart page's own "Checkout" button, which
// must set some client-side route/state that a raw URL navigation skips.
// So checkout must always be reached this way, not by navigating directly.
window.ScraperMining.kongaClickCheckoutFromCart = function kongaClickCheckoutFromCart() {
  const btn = Array.from(document.querySelectorAll("button, a")).find((b) =>
    /^checkout$/i.test((b.textContent || "").trim())
  );
  if (!btn) return false;
  btn.click();
  return true;
};

// Checkout renders "Delivery Fee" as its own label with the amount a short
// distance after it in the DOM text flow (not on the same line) — match
// loosely across a small character budget rather than requiring an exact
// adjacent pattern, so unrelated whitespace/line-break choices don't break
// this.
const KONGA_FEE_LINE_PATTERN = /delivery fee[\s\S]{0,20}?(₦[\d,]+)/i;

window.ScraperMining.kongaReadCheckoutFee = function kongaReadCheckoutFee() {
  const match = document.body.innerText.match(KONGA_FEE_LINE_PATTERN);
  if (!match) return null;
  return { "Delivery Fee": match[1] };
};

window.ScraperMining.kongaRemoveFirstCartItem = function kongaRemoveFirstCartItem() {
  const removeLink = Array.from(document.querySelectorAll("a, button")).find((b) =>
    /remove item/i.test((b.textContent || "").trim())
  );
  if (!removeLink) return { removed: false };
  removeLink.click();
  return { removed: true };
};
