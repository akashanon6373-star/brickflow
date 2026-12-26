// Fills the coin's CA and links from token.json, the one file the client-sites Telegram bot edits.
// Markup: data-name / data-symbol → the coin's name / ticker (no $); data-ca → its text becomes the CA; data-ca-short → "AbCd…WxYz"; data-link="x" (pumpfun, jupiter, uniswap, pancakeswap,
// dexscreener, x, telegram, website) → its href becomes that link, or the element is hidden when the link is empty.
// Other scripts can wait for the data with: window.tokenReady.then((token) => …)  (token is null if loading failed)
(() => {
  const style = document.createElement("style");
  style.textContent = "[data-link][hidden]{display:none!important}";
  document.head.appendChild(style);

  const apply = (token) => {
    const ca = token.ca || "";
    if (token.name) document.querySelectorAll("[data-name]").forEach((el) => (el.textContent = token.name));
    if (token.symbol) document.querySelectorAll("[data-symbol]").forEach((el) => (el.textContent = token.symbol));
    document.querySelectorAll("[data-ca]").forEach((el) => (el.textContent = ca || "Coming soon"));
    document.querySelectorAll("[data-ca-short]").forEach((el) => (el.textContent = ca ? `${ca.slice(0, 4)}…${ca.slice(-4)}` : "Soon"));
    document.querySelectorAll("[data-link]").forEach((el) => {
      const url = token.links?.[el.dataset.link];
      if (url) {
        el.href = url;
        el.hidden = false;
      } else {
        el.hidden = true;
      }
    });
  };

  window.tokenReady = fetch("/token.json", { cache: "no-cache" })
    .then((res) => (res.ok ? res.json() : null))
    .then((token) => {
      if (!token) return null;
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => apply(token), { once: true });
      else apply(token);
      return token;
    })
    .catch(() => null);
})();
