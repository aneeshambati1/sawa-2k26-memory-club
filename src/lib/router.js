const routes = new Map();
let outlet = null;
let notFoundHandler = null;

export function registerRoute(path, handler, meta = {}) {
  routes.set(path, { handler, meta });
}

export function setNotFound(handler) {
  notFoundHandler = handler;
}

export function currentPath() {
  const hash = location.hash.replace(/^#/, "");
  return hash || "/";
}

export function navigate(path) {
  if (currentPath() === path) return;
  location.hash = path;
}

async function render() {
  const path = currentPath();
  const route = routes.get(path) || (notFoundHandler ? { handler: notFoundHandler, meta: {} } : null);
  if (!route || !outlet) return;

  document.documentElement.dataset.theme = route.meta.theme || "student";
  document.title = route.meta.title
    ? `${route.meta.title} — SAWA 2K26`
    : "SAWA 2K26 — The Memory Club";

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (!reduce && outlet.childElementCount > 0) {
    try {
      await outlet.animate(
        [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(10px)" }],
        { duration: 150, easing: "ease-in" }
      ).finished;
    } catch { /* animation interrupted */ }
  }

  outlet.innerHTML = "";
  route.handler(outlet);
  window.scrollTo(0, 0);

  if (!reduce) {
    try {
      outlet.animate(
        [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "translateY(0)" }],
        { duration: 320, easing: "cubic-bezier(.2,.7,.2,1)" }
      );
    } catch { /* animation interrupted */ }
  }
}

export function startRouter(el) {
  outlet = el;
  addEventListener("hashchange", render);
  render();
}
