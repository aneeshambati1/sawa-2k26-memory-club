let region = null;

function ensureRegion() {
  if (region) return region;
  region = document.createElement("div");
  region.className = "toast-region";
  region.setAttribute("aria-live", "polite");
  document.body.appendChild(region);
  return region;
}

export function toast(message, tone = "info", ms = 4200) {
  const r = ensureRegion();
  const el = document.createElement("div");
  el.className = `toast toast--${tone}`;
  el.textContent = message;
  r.appendChild(el);
  requestAnimationFrame(() => el.classList.add("is-in"));
  setTimeout(() => {
    el.classList.remove("is-in");
    el.classList.add("is-out");
    setTimeout(() => el.remove(), 350);
  }, ms);
}
