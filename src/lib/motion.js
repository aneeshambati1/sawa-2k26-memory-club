export const prefersReducedMotion = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

let revealObserver = null;

export function initReveals(root = document) {
  const els = root.querySelectorAll(".reveal");
  if (prefersReducedMotion()) {
    els.forEach((el) => el.classList.add("is-visible"));
    return;
  }
  if (revealObserver) revealObserver.disconnect();
  revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15, rootMargin: "0px 0px -40px 0px" });
  els.forEach((el) => revealObserver.observe(el));
}

export function revealWords(el) {
  if (!el || prefersReducedMotion()) return;
  const words = el.textContent.trim().split(/\s+/);
  el.textContent = "";
  el.classList.add("words");
  words.forEach((word, i) => {
    const mask = document.createElement("span");
    mask.className = "word";
    const inner = document.createElement("span");
    inner.className = "word-inner";
    inner.textContent = word;
    inner.style.transitionDelay = `${120 + i * 70}ms`;
    mask.appendChild(inner);
    el.appendChild(mask);
    el.appendChild(document.createTextNode(" "));
  });
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("is-revealed")));
}

export function countUp(el, target, duration = 1200) {
  if (prefersReducedMotion()) { el.textContent = String(target); return; }
  const start = performance.now();
  const tick = (now) => {
    if (!el.isConnected) return;
    const p = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = String(Math.round(target * eased));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let parallaxItems = [];
let parallaxInstalled = false;
let parallaxRaf = null;

export function initParallax(stage) {
  parallaxItems = Array.from(stage.querySelectorAll("[data-depth]"));
  if (prefersReducedMotion() || !matchMedia("(pointer: fine)").matches || parallaxInstalled) return;
  parallaxInstalled = true;
  addEventListener("pointermove", (e) => {
    if (parallaxRaf) return;
    parallaxRaf = requestAnimationFrame(() => {
      parallaxRaf = null;
      const cx = e.clientX / innerWidth - 0.5;
      const cy = e.clientY / innerHeight - 0.5;
      parallaxItems.forEach((item) => {
        if (!item.isConnected) return;
        const depth = parseFloat(item.dataset.depth || "0");
        item.style.transform = `translate(${cx * depth}px, ${cy * depth}px)`;
      });
    });
  }, { passive: true });
}
