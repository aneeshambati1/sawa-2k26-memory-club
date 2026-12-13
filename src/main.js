/* ==========================================================================
   SAWA 2K26 — THE MEMORY CLUB
   Complete application. Self-contained: this file + style.css are the app.
   ========================================================================== */

import { createClient } from "@supabase/supabase-js";
import "./style.css";

/* ---------- CONFIG ---------- */
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const sb = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

if (!configured) {
  console.warn("[SAWA] Supabase keys missing. Create a .env file with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then restart.");
}

/* ---------- CONSTANTS ---------- */
const BRAND = {
  years: "2025 — 2027",
  tagline: "Four campuses. A thousand stories. Zero chance we're forgetting this."
};
const LOGO_PATH = "/assets/brand/unacademy-symbol.svg";
const CAMPUSES = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];
const COHORTS = {
  Junior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  Senior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  "Long Term": {
    MPC: ["MPC Long Term"],
    BiPC: ["Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"]
  }
};
const SECTIONS = [
  { id: "sec-you", label: "You" },
  { id: "sec-batch", label: "Your batch" },
  { id: "sec-contact", label: "Optional bits" },
  { id: "sec-photo", label: "Your photo" },
  { id: "sec-consent", label: "Permissions" }
];

/* ---------- UTILITIES ---------- */
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[c]);
}

function orNull(raw) {
  const t = String(raw ?? "").trim();
  return t === "" ? null : t;
}

function opts(list, placeholder) {
  return `<option value="">${placeholder}</option>` +
    list.map((i) => `<option value="${esc(i)}">${esc(i)}</option>`).join("");
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- SESSION (code + token only, tab-scoped) ---------- */
const SESSION_KEY = "sawa.session";

function saveSession(code, token) {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code, token })); } catch { /* unavailable */ }
}
function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && typeof p.code === "string" && typeof p.token === "string" ? p : null;
  } catch { return null; }
}
function clearSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* unavailable */ }
}

/* ---------- TOASTS ---------- */
let toastRegion = null;

function toast(message, tone = "info", ms = 4200) {
  if (!toastRegion) {
    toastRegion = document.createElement("div");
    toastRegion.className = "toast-region";
    toastRegion.setAttribute("aria-live", "polite");
    document.body.appendChild(toastRegion);
  }
  const el = document.createElement("div");
  el.className = `toast toast--${tone}`;
  el.textContent = message;
  toastRegion.appendChild(el);
  requestAnimationFrame(() => el.classList.add("is-in"));
  setTimeout(() => {
    el.classList.remove("is-in");
    el.classList.add("is-out");
    setTimeout(() => el.remove(), 350);
  }, ms);
}

/* ---------- API ---------- */
const OFFLINE_MSG = "The club isn't connected to its server yet. Add your Supabase keys to .env and restart.";

async function unwrap(error) {
  let message = "Something went wrong. Please try again.";
  try {
    const body = await error?.context?.json();
    if (body?.error) message = body.error;
  } catch { /* keep default */ }
  return new Error(message);
}

async function invoke(name, body, timeout = 20000) {
  if (!sb) throw new Error(OFFLINE_MSG);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const { data, error } = await sb.functions.invoke(name, { body, signal: ctrl.signal });
    if (error) throw await unwrap(error);
    return data;
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("The server took too long. Please try again.");
    throw err;
  } finally { clearTimeout(timer); }
}

async function invokeForm(name, formData) {
  if (!configured) throw new Error(OFFLINE_MSG);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: formData,
      signal: ctrl.signal
    });
    let data = {};
    try { data = await res.json(); } catch { /* non-JSON */ }
    if (!res.ok) throw new Error(data.error || "Upload failed. Please try again.");
    return data;
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("The upload took too long. Please try again.");
    throw err;
  } finally { clearTimeout(timer); }
}

const api = {
  register: (payload) => invoke("register-participant", payload),
  uploadPortrait: ({ code, token, file }) => {
    const fd = new FormData();
    fd.append("participant_code", code);
    fd.append("manage_token", token);
    fd.append("photo", file);
    return invokeForm("upload-photo", fd);
  },
  removePortrait: ({ code, token }) => invoke("upload-photo", { action: "remove", participant_code: code, manage_token: token }),
  gallery: (params) => invoke("public-gallery", params),
  stats: async () => {
    if (!configured) return null;
    try { return (await invoke("public-gallery", { type: "stats" }))?.stats ?? null; }
    catch { return null; }
  },
  manage: ({ code, token, ...rest }) => invoke("manage-participant", { participant_code: code, manage_token: token, ...rest })
};

/* ---------- MOTION ---------- */
let revealObserver = null;

function initReveals(root) {
  const els = root.querySelectorAll(".reveal");
  if (reduced()) { els.forEach((e) => e.classList.add("is-visible")); return; }
  if (revealObserver) revealObserver.disconnect();
  revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) {
        en.target.classList.add("is-visible");
        revealObserver.unobserve(en.target);
      }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  els.forEach((e) => revealObserver.observe(e));
}

function revealWords(el) {
  if (!el || reduced()) return;
  const words = el.textContent.trim().split(/\s+/);
  el.textContent = "";
  el.classList.add("words");
  words.forEach((w, i) => {
    const mask = document.createElement("span");
    mask.className = "word";
    const inner = document.createElement("span");
    inner.className = "word-inner";
    inner.textContent = w;
    inner.style.transitionDelay = `${100 + i * 70}ms`;
    mask.appendChild(inner);
    el.appendChild(mask);
    el.appendChild(document.createTextNode(" "));
  });
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("is-revealed")));
}

function countUp(el, target, duration = 1200) {
  if (!el) return;
  if (reduced()) { el.textContent = String(target); return; }
  const start = performance.now();
  const tick = (now) => {
    if (!el.isConnected) return;
    const p = Math.min((now - start) / duration, 1);
    el.textContent = String(Math.round(target * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let parallaxItems = [];
let parallaxReady = false;
let parallaxRaf = null;

function initParallax(root) {
  parallaxItems = Array.from(root.querySelectorAll("[data-depth]"));
  if (reduced() || !matchMedia("(pointer: fine)").matches || parallaxReady) return;
  parallaxReady = true;
  addEventListener("pointermove", (e) => {
    if (parallaxRaf) return;
    parallaxRaf = requestAnimationFrame(() => {
      parallaxRaf = null;
      const cx = e.clientX / innerWidth - 0.5;
      const cy = e.clientY / innerHeight - 0.5;
      parallaxItems.forEach((it) => {
        if (!it.isConnected) return;
        const d = parseFloat(it.dataset.depth || "0");
        it.style.transform = `translate(${cx * d}px, ${cy * d}px)`;
      });
    });
  }, { passive: true });
}

/* ---------- ART ---------- */
const ART = {
  polaroid: `<svg viewBox="0 0 80 92" class="keepsake-art" aria-hidden="true"><rect x="6" y="10" width="68" height="78" rx="6" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/><rect x="14" y="18" width="52" height="50" rx="3" fill="#F2CDD3"/><circle cx="34" cy="38" r="8" fill="#C4838F" opacity=".55"/><path d="M14 60 L30 48 L44 58 L56 46 L66 54 L66 68 L14 68 Z" fill="#E9DCC8"/><rect x="26" y="2" width="28" height="10" rx="2" fill="#F5EBDD" transform="rotate(-4 40 7)"/></svg>`,
  ticket: `<svg viewBox="0 0 96 56" class="keepsake-art" aria-hidden="true"><rect x="4" y="8" width="88" height="40" rx="8" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/><circle cx="4" cy="28" r="6" fill="#FBF6EC"/><circle cx="92" cy="28" r="6" fill="#FBF6EC"/><line x1="62" y1="12" x2="62" y2="44" stroke="rgba(67,56,47,.25)" stroke-dasharray="3 4"/><text x="15" y="33" font-size="11" font-family="DM Sans, sans-serif" fill="#A96672" font-weight="700">ADMIT ONE</text></svg>`,
  sparkle: `<svg viewBox="0 0 48 48" class="keepsake-art" aria-hidden="true"><path d="M24 4 C26 16 32 22 44 24 C32 26 26 32 24 44 C22 32 16 26 4 24 C16 22 22 16 24 4 Z" fill="#C4838F" opacity=".8"/></svg>`,
  plane: `<svg viewBox="0 0 64 64" class="keepsake-art" aria-hidden="true"><path d="M6 30 L58 10 L40 54 L30 38 Z" fill="#FFFDF7" stroke="rgba(67,56,47,.2)" stroke-linejoin="round"/><path d="M30 38 L58 10 L34 42 Z" fill="#E9DCC8"/></svg>`,
  laurel: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 50 C10 38 12 22 24 12" fill="none" stroke="#9DB29B" stroke-width="2.5" stroke-linecap="round"/><path d="M44 50 C54 38 52 22 40 12" fill="none" stroke="#9DB29B" stroke-width="2.5" stroke-linecap="round"/><circle cx="32" cy="26" r="7" fill="none" stroke="#A9814F" stroke-width="2.5"/><path d="M32 33 L32 46" stroke="#A9814F" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  card: `<svg viewBox="0 0 72 52" aria-hidden="true"><rect x="4" y="6" width="64" height="40" rx="8" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/><path d="M36 14 C37 20 40 23 46 24 C40 25 37 28 36 34 C35 28 32 25 26 24 C32 23 35 20 36 14 Z" fill="#C4838F"/><line x1="14" y1="38" x2="58" y2="38" stroke="rgba(67,56,47,.2)"/></svg>`,
  sleeve: `<svg viewBox="0 0 72 60" aria-hidden="true"><rect x="6" y="8" width="60" height="44" rx="6" fill="#FFFDF7" stroke="rgba(67,56,47,.18)"/><rect x="14" y="15" width="44" height="26" rx="3" fill="#F2CDD3"/><circle cx="28" cy="26" r="5" fill="#C4838F" opacity=".6"/><path d="M14 38 L26 29 L36 35 L46 26 L58 33 L58 41 L14 41 Z" fill="#E9DCC8"/><path d="M6 8 L36 30 L66 8" fill="none" stroke="#C4838F" stroke-width="1.6" opacity=".7"/></svg>`,
  gallery: `<svg viewBox="0 0 72 52" aria-hidden="true"><rect x="8" y="12" width="34" height="30" rx="4" fill="#F2CDD3" transform="rotate(-5 25 27)"/><rect x="32" y="10" width="34" height="30" rx="4" fill="#E9DCC8" transform="rotate(4 49 25)"/><rect x="22" y="16" width="30" height="26" rx="4" fill="#FFFDF7" stroke="rgba(67,56,47,.16)"/></svg>`,
  star: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 8 C34 22 42 30 56 32 C42 34 34 42 32 56 C30 42 22 34 8 32 C22 30 30 22 32 8 Z" fill="#C4838F" opacity=".7"/><circle cx="32" cy="32" r="4" fill="#FFFDF7"/></svg>`,
  seal: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 C13 9 15 11 21 12 C15 13 13 15 12 21 C11 15 9 13 3 12 C9 11 11 9 12 3 Z" fill="#FFF3F0" opacity=".92"/></svg>`,
  ig: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/></svg>`
};

/* ---------- FLUID BACKGROUND ---------- */
function mountFluid() {
  const stage = document.createElement("div");
  stage.className = "fluid-stage";
  stage.setAttribute("aria-hidden", "true");
  stage.innerHTML = `
    <svg class="fluid fluid--a" viewBox="0 0 600 600" focusable="false">
      <defs><radialGradient id="sawaA" cx="35%" cy="35%" r="78%">
        <stop class="stop-a1" offset="0%"/><stop class="stop-a2" offset="100%"/>
      </radialGradient></defs>
      <path fill="url(#sawaA)" d="M300 52 C424 34 546 128 552 252 C558 376 470 476 348 514 C226 552 104 500 62 388 C20 276 84 136 196 84 C230 68 264 58 300 52 Z"/>
    </svg>
    <svg class="fluid fluid--b" viewBox="0 0 600 600" focusable="false">
      <defs><radialGradient id="sawaB" cx="62%" cy="38%" r="80%">
        <stop class="stop-b1" offset="0%"/><stop class="stop-b2" offset="100%"/>
      </radialGradient></defs>
      <path fill="url(#sawaB)" d="M310 70 C430 96 540 190 528 316 C516 442 402 532 280 522 C158 512 60 420 66 296 C72 172 190 44 310 70 Z"/>
    </svg>
    <svg class="fluid-thread" viewBox="0 0 1200 800" preserveAspectRatio="none" focusable="false">
      <path d="M-40 560 C220 420 420 660 640 520 C860 380 1020 560 1260 420" fill="none"/>
    </svg>
    <div class="grain"></div>`;
  document.body.prepend(stage);
}

/* ---------- BRAND + FOOTER ---------- */
function brandMark() {
  const wrap = document.createElement("div");
  wrap.className = "brand-mark";
  wrap.innerHTML = `
    <img class="brand-symbol" src="${LOGO_PATH}" alt="Unacademy symbol" />
    <div class="brand-fallback" hidden>
      <span class="brand-word">SAWA <em>2K26</em></span>
      <span class="brand-club">THE MEMORY CLUB</span>
    </div>
    <span class="brand-years">${BRAND.years}</span>`;
  const img = wrap.querySelector(".brand-symbol");
  const fb = wrap.querySelector(".brand-fallback");
  img.addEventListener("error", () => { img.hidden = true; fb.hidden = false; });
  return wrap;
}

function buildFooter() {
  const f = document.createElement("footer");
  f.className = "site-footer";
  f.appendChild(brandMark());
  const nav = document.createElement("nav");
  nav.className = "footer-nav";
  nav.setAttribute("aria-label", "Footer");
  nav.innerHTML = `
    <a href="#/gallery">Common Gallery</a>
    <a href="#/memories">My Memories</a>
    <a href="#/faculty">Faculty &amp; Staff</a>
    <a href="#/admin">Admin</a>`;
  f.appendChild(nav);
  const note = document.createElement("p");
  note.className = "footer-note";
  note.textContent = "Phone numbers and private details never appear publicly. Photos are stored privately and shown only with consent.";
  f.appendChild(note);
  const line = document.createElement("p");
  line.className = "footer-line";
  line.textContent = `Benz Circle · HT Line · Novotel · Edupugallu — ${BRAND.years}`;
  f.appendChild(line);
  return f;
}

/* ---------- NAV ---------- */
const NAV_LINKS = [
  { path: "/", label: "Home" },
  { path: "/gallery", label: "Gallery" },
  { path: "/memories", label: "My Memories" },
  { path: "/faculty", label: "Faculty" }
];

function buildNav() {
  const nav = document.createElement("header");
  nav.className = "site-nav";
  nav.innerHTML = `
    <a class="nav-brand" href="#/">SAWA <em>2K26</em></a>
    <nav class="nav-links" aria-label="Primary">
      ${NAV_LINKS.map((l) => `<a href="#${l.path}" data-nav="${l.path}">${l.label}</a>`).join("")}
    </nav>
    <a class="nav-cta" href="#/student">Join the club</a>`;
  return nav;
}

function syncNav(path) {
  document.querySelectorAll("[data-nav]").forEach((a) => {
    a.classList.toggle("is-active", a.dataset.nav === path);
  });
}

/* ---------- ROUTER ---------- */
const routes = new Map();
let outlet = null;
let fallbackHandler = null;
let pageCleanup = null;

function route(path, handler, meta = {}) { routes.set(path, { handler, meta }); }
function currentPath() { return location.hash.replace(/^#/, "") || "/"; }
function navigate(path) { if (currentPath() !== path) location.hash = path; }

async function renderRoute() {
  const path = currentPath();
  const r = routes.get(path) || { handler: fallbackHandler, meta: {} };
  if (!r.handler || !outlet) return;

  document.documentElement.dataset.theme = r.meta.theme || "student";
  document.title = r.meta.title ? `${r.meta.title} — SAWA 2K26` : "SAWA 2K26 — The Memory Club";
  syncNav(path);

  if (typeof pageCleanup === "function") { try { pageCleanup(); } catch { /* ignore */ } pageCleanup = null; }

  if (!reduced() && outlet.childElementCount) {
    try {
      await outlet.animate(
        [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(10px)" }],
        { duration: 140, easing: "ease-in" }
      ).finished;
    } catch { /* interrupted */ }
  }

  outlet.innerHTML = "";
  pageCleanup = r.handler(outlet) || null;
  window.scrollTo(0, 0);

  if (!reduced()) {
    try {
      outlet.animate(
        [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "translateY(0)" }],
        { duration: 320, easing: "cubic-bezier(.2,.7,.2,1)" }
      );
    } catch { /* interrupted */ }
  }
}

/* ---------- PHOTO ENVELOPE ---------- */
function createPhotoEnvelope() {
  const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
  const MAX = 5 * 1024 * 1024;
  let file = null;
  let url = null;

  const root = document.createElement("div");
  root.className = "envelope";
  root.dataset.state = "empty";
  root.innerHTML = `
    <div class="envelope-flap" aria-hidden="true"></div>
    <div class="envelope-body"><div class="envelope-inner">
      <div class="envelope-empty" data-p="empty">
        ${ART.sleeve}
        <p class="envelope-title">Slip a photo into your memory sleeve</p>
        <p class="envelope-hint">JPG, PNG or WebP · up to 5 MB · completely optional</p>
        <div class="envelope-actions">
          <button type="button" class="btn btn--soft" data-act="device">Choose from device</button>
          <button type="button" class="btn btn--ghost" data-act="camera">Use camera</button>
        </div>
      </div>
      <div class="envelope-preview" data-p="preview" hidden>
        <div class="envelope-frame">
          <span class="envelope-tape" aria-hidden="true"></span>
          <img data-p="img" alt="The photo you selected" />
        </div>
        <div class="envelope-bar">
          <span class="envelope-filename" data-p="name"></span>
          <div class="envelope-bar-actions">
            <button type="button" class="link-btn" data-act="retake">Retake</button>
            <button type="button" class="link-btn link-btn--danger" data-act="remove">Remove</button>
          </div>
        </div>
      </div>
      <div class="envelope-busy" data-p="busy" hidden>
        <span class="spinner spinner--dark" aria-hidden="true"></span><span>Sealing your photo into the club…</span>
      </div>
      <p class="envelope-error" data-p="err" role="alert"></p>
    </div></div>
    <input type="file" accept="image/jpeg,image/png,image/webp" data-r="device" hidden />
    <input type="file" accept="image/*" capture="environment" data-r="camera" hidden />`;

  const p = {
    empty: root.querySelector('[data-p="empty"]'),
    preview: root.querySelector('[data-p="preview"]'),
    busy: root.querySelector('[data-p="busy"]'),
    img: root.querySelector('[data-p="img"]'),
    name: root.querySelector('[data-p="name"]'),
    err: root.querySelector('[data-p="err"]'),
    device: root.querySelector('[data-r="device"]'),
    camera: root.querySelector('[data-r="camera"]')
  };

  const size = (b) => b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`;

  function state(s) {
    root.dataset.state = s;
    p.empty.hidden = s !== "empty";
    p.preview.hidden = s !== "preview";
    p.busy.hidden = s !== "busy";
  }

  function revoke() { if (url) { URL.revokeObjectURL(url); url = null; } }

  function pick(f) {
    if (!f) return;
    if (!ACCEPT.includes(f.type)) { p.err.textContent = "Please choose a JPG, PNG or WebP image."; return; }
    if (f.size > MAX) { p.err.textContent = `That photo is ${size(f.size)}. Please choose one under 5 MB.`; return; }
    if (f.size === 0) { p.err.textContent = "That file looks empty. Please choose another photo."; return; }
    revoke();
    file = f;
    url = URL.createObjectURL(f);
    p.img.classList.remove("is-in");
    p.img.src = url;
    p.name.textContent = `${f.name} · ${size(f.size)}`;
    state("preview");
    p.err.textContent = "";
    requestAnimationFrame(() => requestAnimationFrame(() => p.img.classList.add("is-in")));
  }

  function reset() {
    revoke();
    file = null;
    p.img.removeAttribute("src");
    p.device.value = "";
    p.camera.value = "";
    state("empty");
    p.err.textContent = "";
  }

  p.device.addEventListener("change", (e) => pick(e.target.files?.[0]));
  p.camera.addEventListener("change", (e) => pick(e.target.files?.[0]));

  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "device") p.device.click();
    if (b.dataset.act === "camera") p.camera.click();
    if (b.dataset.act === "retake") { p.device.value = ""; p.device.click(); }
    if (b.dataset.act === "remove") reset();
  });

  return {
    element: root,
    getFile: () => file,
    setBusy: (b) => state(b ? "busy" : (file ? "preview" : "empty")),
    destroy: revoke
  };
}

/* ---------- IDENTITY CARD ---------- */
function createIdentityCard({ title, message, name, campus, batch, code, photoUrl }) {
  const card = document.createElement("article");
  card.className = "identity-card";
  card.setAttribute("aria-label", "Your memory identity card");
  const place = [campus, batch].filter(Boolean).map(esc).join(" · ");
  card.innerHTML = `
    <div class="identity-foil" aria-hidden="true"></div>
    <header class="identity-head"><span>THE MEMORY CLUB</span><span>SAWA 2K26</span></header>
    <div class="identity-photo">${photoUrl ? `<img src="${esc(photoUrl)}" alt="" />` : ART.star}</div>
    <p class="identity-title">${esc(title || "THE MEMORY MAKER")}</p>
    <h2 class="identity-name">${esc(name || "You")}</h2>
    <p class="identity-message">${esc(message || "You turned random moments into core memories.")}</p>
    <footer class="identity-foot"><span>${place}</span><span class="identity-code">${esc(code || "")}</span></footer>`;

  if (!reduced() && matchMedia("(pointer: fine)").matches) {
    let frame = null;
    card.addEventListener("pointermove", (e) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `rotateY(${px * 9}deg) rotateX(${-py * 9}deg) translateY(-4px)`;
      });
    });
    card.addEventListener("pointerleave", () => {
      if (frame) { cancelAnimationFrame(frame); frame = null; }
      card.style.transform = "";
    });
  }
  return card;
}

/* ---------- POUCH ---------- */
function createPouch() {
  const wrap = document.createElement("div");
  wrap.className = "pouch-wrap";
  wrap.innerHTML = `
    <div class="pouch" data-p="pouch" aria-hidden="true">
      <div class="pouch-body"></div><div class="pouch-flap"></div>
      <div class="pouch-seal">${ART.seal}</div>
    </div>
    <p class="pouch-label" data-p="label">SAFELY IN YOUR MEMORY POUCH</p>`;
  const pouch = wrap.querySelector('[data-p="pouch"]');
  const label = wrap.querySelector('[data-p="label"]');
  return {
    element: wrap, pouch,
    show: () => pouch.classList.add("is-visible"),
    open: () => { pouch.classList.add("is-open"); pouch.classList.remove("is-sealed"); },
    close: () => pouch.classList.remove("is-open"),
    seal: () => { pouch.classList.add("is-sealed"); label.classList.add("is-visible"); },
    unseal: () => { pouch.classList.remove("is-sealed"); label.classList.remove("is-visible"); }
  };
}

async function playPouch({ card, pouch, onDone }) {
  const done = () => { if (typeof onDone === "function") onDone(); };
  if (!card || !pouch) { done(); return; }

  if (reduced()) {
    pouch.show(); pouch.close(); pouch.seal();
    card.classList.add("is-stowed");
    done(); return;
  }

  pouch.show();
  await wait(400);
  pouch.open();
  await wait(540);

  const c = card.getBoundingClientRect();
  const p = pouch.pouch.getBoundingClientRect();
  const dx = (p.left + p.width / 2) - (c.left + c.width / 2);
  const dy = (p.top + p.height / 2) - (c.top + c.height / 2);

  card.style.transformOrigin = "center center";
  card.style.zIndex = "1";
  try {
    await card.animate([
      { transform: "translate(0,0) scale(1) rotate(0deg)", opacity: 1 },
      { transform: `translate(${dx * .45}px, ${dy * .5}px) scale(.78) rotate(-4deg)`, opacity: 1, offset: .55 },
      { transform: `translate(${dx}px, ${dy}px) scale(.34) rotate(-8deg)`, opacity: 0 }
    ], { duration: 1150, easing: "cubic-bezier(.4,.05,.3,1)" }).finished;
  } catch { /* interrupted */ }

  card.classList.add("is-stowed");
  card.style.transform = "";
  card.style.zIndex = "";
  await wait(130);
  pouch.close();
  await wait(600);
  pouch.seal();
  await wait(380);
  done();
}

/* ---------- PAGE: WELCOME ---------- */
function renderWelcome(root) {
  const line = CAMPUSES.map((c) => `<span>${esc(c)}</span><i>✦</i>`).join("");
  root.innerHTML = `
  <div class="page">
    <section class="hero">
      <span class="keepsake keepsake--polaroid" data-depth="22">${ART.polaroid}</span>
      <span class="keepsake keepsake--ticket" data-depth="14">${ART.ticket}</span>
      <span class="keepsake keepsake--sparkle" data-depth="30">${ART.sparkle}</span>
      <span class="keepsake keepsake--plane" data-depth="18">${ART.plane}</span>
      <p class="eyebrow reveal">FOUR CAMPUSES · ONE THOUSAND STORIES</p>
      <h1 class="hero-title">
        <span class="hero-line" id="hl1">SAWA 2K26</span>
        <span class="hero-line hero-line--italic" id="hl2">The Memory Club.</span>
      </h1>
      <p class="hero-tagline reveal">Four campuses. A thousand stories.<br/>Zero chance we're forgetting this.</p>
      <p class="stats-chip reveal"><span class="stats-dot" aria-hidden="true"></span><span id="statsText">Opening the album…</span></p>
      <div class="choice-grid">
        <a class="choice choice--student reveal" href="#/student">
          <span class="choice-art">${ART.polaroid}</span>
          <span class="choice-title">I'm a Student</span>
          <span class="choice-copy">Your card, your photo, your people.</span>
          <span class="choice-arrow" aria-hidden="true">→</span>
        </a>
        <a class="choice choice--faculty reveal" href="#/faculty">
          <span class="choice-art">${ART.laurel}</span>
          <span class="choice-title">I'm Faculty / Staff</span>
          <span class="choice-copy">A quieter door, built with respect.</span>
          <span class="choice-arrow" aria-hidden="true">→</span>
        </a>
      </div>
    </section>

    <div class="campus-marquee reveal" aria-label="Our campuses"><div class="marquee-track">${line}${line}</div></div>

    <section class="inside" id="inside">
      <p class="eyebrow reveal">WHAT'S INSIDE</p>
      <h2 class="inside-title reveal">A club made of <em>small, keepsake things.</em></h2>
      <div class="inside-grid">
        <article class="inside-block inside-block--a reveal">
          <span class="inside-num">01</span><span class="inside-art">${ART.card}</span>
          <h3>The Identity Card</h3>
          <p>Register, and the club hands you a title you didn't choose — THE MAIN CHARACTER, THE PLOT TWIST, THE DAY ONE — sealed into your memory pouch.</p>
        </article>
        <article class="inside-block inside-block--b reveal">
          <span class="inside-num">02</span><span class="inside-art">${ART.sleeve}</span>
          <h3>The Photo Envelope</h3>
          <p>No boring upload box. Your photo slips into a paper sleeve, gets reviewed by the team, and only then joins the wall.</p>
        </article>
        <article class="inside-block inside-block--c reveal">
          <span class="inside-num">03</span><span class="inside-art">${ART.gallery}</span>
          <h3>The Common Gallery</h3>
          <p>Opt in, and your name, campus, batch and Instagram become a door for your batchmates to find you. Opt out, and you're invisible. Your call, always.</p>
        </article>
      </div>
      <div class="load-more" style="margin-top:36px"><a class="btn btn--primary" href="#/gallery">Open the Common Gallery</a></div>
    </section>
  </div>`;

  revealWords(root.querySelector("#hl1"));
  revealWords(root.querySelector("#hl2"));
  initReveals(root);
  initParallax(root);

  const el = root.querySelector("#statsText");
  api.stats().then((s) => {
    if (!el.isConnected) return;
    if (s && s.total > 0) {
      el.innerHTML = `<strong id="statsCount">0</strong>&nbsp;memories already inside`;
      countUp(root.querySelector("#statsCount"), s.total);
    } else if (s) {
      el.textContent = "The album is open — be the first memory.";
    } else {
      el.textContent = "The album opens soon.";
    }
  });
}

/* ---------- PAGE: STUDENT REGISTER ---------- */
function renderStudentRegister(root) {
  const mountedAt = Date.now();

  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">THE STUDENT DOOR</p>
      <h1 class="page-title reveal">Let's make it <em>official.</em></h1>
      <p class="page-sub reveal">Five little minutes. Then the club hands you a title you didn't choose, and a photo sleeve with your name on it.</p>
    </div>

    ${configured ? "" : `<p class="banner"><strong>Server not connected.</strong> This form is live, but nothing can be saved until Supabase keys are added to a <code>.env</code> file in the project root and the dev server is restarted. Nothing is faked in the meantime.</p>`}

    <div class="form-layout">
      <aside class="step-rail" aria-label="Form sections">
        <span class="step-rail-title">YOUR PROGRESS</span>
        ${SECTIONS.map((s, i) => `<span class="step-item" data-step="${s.id}"><b>0${i + 1}</b>${s.label}</span>`).join("")}
      </aside>

      <form class="form-shell" id="form" novalidate>
        <input class="honeypot" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />

        <section class="form-section" id="sec-you">
          <div class="section-head"><span class="section-num">01</span><h2 class="section-title">Who's joining?</h2></div>
          <p class="section-hint">Just the essentials. Everything else on this page is optional.</p>

          <div class="field" data-field="name">
            <label class="field-label" for="f-name">Your name</label>
            <input class="input" id="f-name" name="name" maxlength="80" autocomplete="name" placeholder="What should the club call you?" />
            <p class="error-text" data-error="name"></p>
          </div>

          <div class="field" data-field="campus">
            <label class="field-label" for="f-campus">Your campus</label>
            <select class="select" id="f-campus" name="campus">${opts(CAMPUSES, "Choose your campus")}</select>
            <p class="error-text" data-error="campus"></p>
          </div>

          <div class="field">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="under_18" id="f-under18" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>I'm under 18</strong>
              <p>If this is you, we need a parent or guardian's name and permission before you can join. It's a legal requirement, and it protects you.</p></span>
            </label>
          </div>

          <div class="guardian-box" id="guardianBox" hidden>
            <h4>Parent / guardian permission</h4>
            <p>Ask a parent or guardian to read this and confirm. We only use their details to verify permission for your participation.</p>
            <div class="field" data-field="guardian_name">
              <label class="field-label" for="f-gname">Parent / guardian name</label>
              <input class="input" id="f-gname" name="guardian_name" maxlength="80" placeholder="Their full name" />
              <p class="error-text" data-error="guardian_name"></p>
            </div>
            <div class="field" data-field="guardian_phone">
              <label class="field-label" for="f-gphone">Their phone <span>(optional)</span></label>
              <input class="input" id="f-gphone" name="guardian_phone" type="tel" maxlength="20" placeholder="Only if we need to verify" />
              <p class="error-text" data-error="guardian_phone"></p>
            </div>
            <div class="field" data-field="guardian_consent">
              <label class="consent-item">
                <span class="switch"><input type="checkbox" name="guardian_consent" /><span class="switch-track"></span></span>
                <span class="consent-copy"><strong>My parent / guardian agrees</strong>
                <p>They allow me to join The Memory Club and share the details on this form.</p></span>
              </label>
              <p class="error-text" data-error="guardian_consent"></p>
            </div>
          </div>
        </section>

        <section class="form-section" id="sec-batch">
          <div class="section-head"><span class="section-num">02</span><h2 class="section-title">Where do you belong?</h2></div>
          <p class="section-hint">Pick your category first — we'll only show the streams and batches that actually apply to you.</p>
          <div class="field-row-3">
            <div class="field" data-field="level">
              <label class="field-label" for="f-level">Category</label>
              <select class="select" id="f-level" name="level">${opts(["Junior", "Senior", "Long Term"], "Choose")}</select>
              <p class="error-text" data-error="level"></p>
            </div>
            <div class="field" data-field="stream" id="streamField" hidden>
              <label class="field-label" for="f-stream">Stream</label>
              <select class="select" id="f-stream" name="stream">${opts(["MPC", "BiPC"], "Choose")}</select>
              <p class="error-text" data-error="stream"></p>
            </div>
            <div class="field" data-field="cohort" id="cohortField" hidden>
              <label class="field-label" for="f-cohort">Batch</label>
              <select class="select" id="f-cohort" name="cohort"><option value="">Choose</option></select>
              <p class="error-text" data-error="cohort"></p>
            </div>
          </div>
        </section>

        <section class="form-section" id="sec-contact">
          <div class="section-head"><span class="section-num">03</span><h2 class="section-title">The optional bits</h2></div>
          <p class="section-hint">Leave these blank if you'd rather not. Your phone number is never shown publicly — ever.</p>
          <div class="field-row">
            <div class="field" data-field="phone">
              <label class="field-label" for="f-phone">Phone <span>(optional)</span></label>
              <input class="input" id="f-phone" name="phone" type="tel" maxlength="20" autocomplete="tel" placeholder="Only for fest updates" />
              <p class="error-text" data-error="phone"></p>
            </div>
            <div class="field" data-field="instagram">
              <label class="field-label" for="f-instagram">Instagram <span>(optional)</span></label>
              <input class="input" id="f-instagram" name="instagram" maxlength="30" placeholder="@yourusername" />
              <p class="error-text" data-error="instagram"></p>
              <p class="field-help">Needed only if you want to appear in the Common Gallery.</p>
            </div>
          </div>
        </section>

        <section class="form-section" id="sec-photo">
          <div class="section-head"><span class="section-num">04</span><h2 class="section-title">Your photo</h2></div>
          <p class="section-hint">Optional, but it's the part people remember. Photos stay private until the team reviews them.</p>
          <div id="envelopeSlot"></div>
        </section>

        <section class="form-section" id="sec-consent">
          <div class="section-head"><span class="section-num">05</span><h2 class="section-title">Your permissions</h2></div>
          <p class="section-hint">Every switch is off by default. You can change any of them later from My Memories.</p>
          <div class="consent-list">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_gallery" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Use my photo in fest galleries</strong>
              <p>The team may include my approved photo in campus, batch and fest collections.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_common_gallery" id="f-common" disabled /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Show me in the Common Gallery</strong>
              <p>Students from all four campuses will see my approved photo, name, campus, batch and a clickable link to my Instagram profile, so they can find and message me.</p>
              <p class="consent-note" id="commonNote">Add your Instagram username above to turn this on.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_contact" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Contact me on the phone number I gave</strong>
              <p>Only for SAWA 2K26 coordination. Never published, never shared.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_directory" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>List me in the opt-in participant directory</strong>
              <p>Name, campus and batch only — so batchmates can look you up.</p></span>
            </label>
          </div>
          <p class="privacy-strip">Your phone number and private IDs never appear anywhere public. You can withdraw any permission, ask for your photo to be removed, or request full deletion at any time.</p>
        </section>

        <div class="submit-bar">
          <p class="form-error" id="formError" role="alert"></p>
          <button class="btn-submit" type="submit" id="submitBtn" ${configured ? "" : "disabled"}><span id="submitLabel">Make this memory official</span></button>
          <p class="submit-note">By joining you confirm the details above are yours and accurate.</p>
        </div>
      </form>
    </div>
  </div>`;

  const form = root.querySelector("#form");
  const submitBtn = root.querySelector("#submitBtn");
  const submitLabel = root.querySelector("#submitLabel");
  const formError = root.querySelector("#formError");
  const levelSel = root.querySelector("#f-level");
  const streamSel = root.querySelector("#f-stream");
  const cohortSel = root.querySelector("#f-cohort");
  const streamField = root.querySelector("#streamField");
  const cohortField = root.querySelector("#cohortField");
  const under18 = root.querySelector("#f-under18");
  const guardianBox = root.querySelector("#guardianBox");
  const igInput = root.querySelector("#f-instagram");
  const commonSwitch = root.querySelector("#f-common");
  const commonNote = root.querySelector("#commonNote");

  const envelope = createPhotoEnvelope();
  root.querySelector("#envelopeSlot").appendChild(envelope.element);

  function syncSwitches() {
    root.querySelectorAll(".consent-item").forEach((item) => {
      const input = item.querySelector('input[type="checkbox"]');
      if (!input) return;
      item.classList.toggle("is-on", input.checked);
      item.classList.toggle("is-disabled", input.disabled);
    });
  }

  function refreshCohorts() {
    const list = COHORTS[levelSel.value]?.[streamSel.value] || [];
    cohortSel.innerHTML = `<option value="">Choose your batch</option>` +
      list.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    cohortField.hidden = list.length === 0;
    if (!list.length) cohortSel.value = "";
  }

  levelSel.addEventListener("change", () => {
    streamSel.value = "";
    cohortSel.innerHTML = `<option value="">Choose</option>`;
    cohortField.hidden = true;
    streamField.hidden = !levelSel.value;
  });
  streamSel.addEventListener("change", refreshCohorts);

  under18.addEventListener("change", () => {
    guardianBox.hidden = !under18.checked;
    syncSwitches();
  });

  function refreshCommon() {
    const has = igInput.value.trim().replace(/^@/, "").length > 0;
    commonSwitch.disabled = !has;
    if (!has) commonSwitch.checked = false;
    commonNote.textContent = has
      ? "Your Instagram will be clickable in the gallery. You can turn this off any time."
      : "Add your Instagram username above to turn this on.";
    syncSwitches();
  }
  igInput.addEventListener("input", refreshCommon);

  root.querySelectorAll('input[type="checkbox"]').forEach((i) => i.addEventListener("change", syncSwitches));
  syncSwitches();
  refreshCommon();

  const stepEls = new Map(Array.from(root.querySelectorAll("[data-step]")).map((e) => [e.dataset.step, e]));
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      stepEls.forEach((e) => e.classList.remove("is-active"));
      stepEls.get(en.target.id)?.classList.add("is-active");
    });
  }, { rootMargin: "-25% 0px -60% 0px", threshold: 0 });
  SECTIONS.forEach((s) => { const el = root.querySelector(`#${s.id}`); if (el) io.observe(el); });
  stepEls.get("sec-you")?.classList.add("is-active");

  function clearErrors() {
    formError.textContent = "";
    root.querySelectorAll(".error-text").forEach((e) => { e.textContent = ""; });
    root.querySelectorAll(".field.has-error").forEach((e) => e.classList.remove("has-error"));
  }

  function fieldError(name, msg) {
    const t = root.querySelector(`[data-error="${name}"]`);
    if (t) t.textContent = msg;
    root.querySelector(`[data-field="${name}"]`)?.classList.add("has-error");
  }

  function payload() {
    const d = new FormData(form);
    const under = d.get("under_18") === "on";
    return {
      name: String(d.get("name") || "").trim(),
      participant_type: "Student",
      campus: String(d.get("campus") || ""),
      level: orNull(d.get("level")),
      stream: orNull(d.get("stream")),
      cohort: orNull(d.get("cohort")),
      phone: orNull(d.get("phone")),
      instagram: orNull(d.get("instagram")),
      consent_gallery: d.get("consent_gallery") === "on",
      consent_contact: d.get("consent_contact") === "on",
      consent_directory: d.get("consent_directory") === "on",
      consent_common_gallery: d.get("consent_common_gallery") === "on",
      under_18: under,
      guardian_name: under ? orNull(d.get("guardian_name")) : null,
      guardian_phone: under ? orNull(d.get("guardian_phone")) : null,
      guardian_consent: under ? d.get("guardian_consent") === "on" : false,
      website: String(d.get("website") || ""),
      form_seconds: Math.round((Date.now() - mountedAt) / 1000)
    };
  }

  function validate(p) {
    const e = [];
    if (!p.name) e.push(["name", "Please tell us your name."]);
    if (!CAMPUSES.includes(p.campus)) e.push(["campus", "Please choose your campus."]);
    const allowed = COHORTS[p.level]?.[p.stream] || [];
    if (!p.level) e.push(["level", "Choose Junior, Senior or Long Term."]);
    if (!p.stream) e.push(["stream", "Choose MPC or BiPC."]);
    if (!p.cohort || !allowed.includes(p.cohort)) e.push(["cohort", "Choose the batch that matches your category and stream."]);
    if (p.phone && !/^\+?[0-9\s\-()]{7,20}$/.test(p.phone)) e.push(["phone", "That phone number doesn't look right."]);
    if (p.instagram) {
      const h = p.instagram.replace(/^@/, "");
      if (!/^[A-Za-z0-9._]+$/.test(h)) e.push(["instagram", "Use only letters, numbers, dots and underscores."]);
    }
    if (p.consent_common_gallery && !p.instagram) e.push(["instagram", "The Common Gallery needs your Instagram username."]);
    if (p.under_18) {
      if (!p.guardian_name) e.push(["guardian_name", "We need a parent or guardian's name."]);
      if (!p.guardian_consent) e.push(["guardian_consent", "Please have your parent or guardian confirm."]);
      if (p.guardian_phone && !/^\+?[0-9\s\-()]{7,20}$/.test(p.guardian_phone)) e.push(["guardian_phone", "That guardian phone number doesn't look right."]);
    }
    return e;
  }

  function busy(b, label) {
    submitBtn.disabled = b || !configured;
    submitLabel.textContent = label || "Make this memory official";
    const spin = submitBtn.querySelector(".spinner");
    if (b && !spin) {
      const s = document.createElement("span");
      s.className = "spinner";
      submitBtn.prepend(s);
    } else if (!b && spin) spin.remove();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearErrors();

    if (!configured) {
      formError.textContent = "The server isn't connected yet, so nothing can be saved. Add your Supabase keys to .env and restart.";
      return;
    }

    const p = payload();
    const errors = validate(p);
    if (errors.length) {
      errors.forEach(([n, m]) => fieldError(n, m));
      formError.textContent = "A few things need fixing before we can seal this.";
      const first = root.querySelector(`[data-field="${errors[0][0]}"]`);
      first?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
      first?.querySelector("input, select")?.focus({ preventScroll: true });
      return;
    }

    busy(true, "Sealing your registration…");
    let result;
    try {
      result = await api.register(p);
    } catch (err) {
      busy(false);
      formError.textContent = err.message;
      toast(err.message, "error", 6000);
      return;
    }

    saveSession(result.participant_code, result.manage_token);

    const file = envelope.getFile();
    if (file) {
      envelope.setBusy(true);
      busy(true, "Slipping your photo in…");
      try {
        await api.uploadPortrait({ code: result.participant_code, token: result.manage_token, file });
      } catch (err) {
        toast(`Your registration is saved, but the photo didn't upload: ${err.message} Add it later from My Memories.`, "error", 8000);
      }
      envelope.setBusy(false);
    }

    envelope.destroy();
    io.disconnect();
    toast("You're in. Welcome to the club.", "success", 4000);
    navigate("/student/success");
  });

  initReveals(root);
  return () => { io.disconnect(); envelope.destroy(); };
}

/* ---------- PAGE: STUDENT SUCCESS ---------- */
function renderStudentSuccess(root) {
  const session = loadSession();

  if (!session) {
    root.innerHTML = `<div class="page"><div class="empty-state">
      <h2>No memory pass here yet</h2>
      <p>This page opens right after you register. Already joined? Open My Memories and enter your participant ID and secret token.</p>
      <a class="btn btn--primary" href="#/student">Join the club</a>
    </div></div>`;
    return;
  }

  root.innerHTML = `<div class="page"><div class="loading-state">
    <span class="spinner spinner--dark" aria-hidden="true"></span><p>Opening your memory pouch…</p>
  </div></div>`;

  let alive = true;

  (async () => {
    let data;
    try {
      data = await api.manage({ ...session, action: "lookup" });
    } catch (err) {
      if (!alive || !root.isConnected) return;
      root.innerHTML = `<div class="page"><div class="empty-state">
        <h2>We couldn't open your pouch</h2><p>${esc(err.message)}</p>
        <a class="btn btn--primary" href="#/memories">Enter my pass manually</a>
      </div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;

    const profile = data.profile;
    const portrait = data.portrait;

    const statusHTML = !portrait
      ? "<strong>No photo yet.</strong> Add one any time from My Memories with your participant ID and secret token."
      : portrait.moderation_status === "pending"
        ? "<strong>Your photo is in review.</strong> The team checks every photo before it appears anywhere. You'll show up automatically once it's approved."
        : portrait.moderation_status === "approved"
          ? (profile.consents?.common_gallery
            ? "<strong>Your photo is approved and live</strong> in the Common Gallery, with your Instagram link."
            : "<strong>Your photo is approved.</strong> You haven't opted into the Common Gallery, so it stays private to you.")
          : `<strong>Your photo wasn't approved.</strong> ${esc(portrait.rejection_reason || "Please try a different photo from My Memories.")}`;

    root.innerHTML = `
    <div class="page"><div class="success-body">
      <div class="page-head">
        <p class="eyebrow reveal">IT'S OFFICIAL</p>
        <h1 class="page-title reveal">Welcome to <em>the club.</em></h1>
        <p class="page-sub reveal">${esc(profile.name)}, the club just gave you a title. Watch it get tucked away — then keep your pass safe.</p>
      </div>

      <div class="card-stage" id="cardStage"></div>
      <div id="pouchSlot"></div>
      <div class="card-toggle"><button type="button" class="link-btn" id="cardToggle" hidden>Take the card out again</button></div>

      <section class="panel reveal">
        <h3>Your memory pass</h3>
        <p>Your participant ID is public — share it so friends can link you in group photos. The secret token is private: it's the only key to your photo, your permissions and your deletion request.</p>
        <div class="pass-row">
          <div><span class="pass-label">PARTICIPANT ID · SHAREABLE</span><span class="pass-value">${esc(profile.participant_code)}</span></div>
          <div class="pass-actions"><button type="button" class="link-btn" id="copyCode">Copy ID</button></div>
        </div>
        <div class="pass-row">
          <div style="min-width:0;flex:1"><span class="pass-label">SECRET TOKEN · PRIVATE</span>
          <span class="pass-value pass-value--token" id="tokenText" data-shown="false">••••••••••••••••••••••••••••</span></div>
          <div class="pass-actions">
            <button type="button" class="link-btn" id="revealToken">Reveal</button>
            <button type="button" class="link-btn" id="copyToken">Copy</button>
          </div>
        </div>
        <div class="pass-actions" style="margin-top:6px"><button type="button" class="btn btn--soft" id="downloadPass">Download my memory pass</button></div>
        <p class="pass-warning">Save the pass now. The secret token lives only in this browser tab and is never emailed to you. Close the tab without saving it and you'll need the fest team to restore access.</p>
      </section>

      <p class="status-note reveal">${statusHTML}</p>

      <div class="next-grid reveal">
        <a class="next-link" href="#/gallery"><strong>The Common Gallery</strong><span>See who else has joined across all four campuses.</span></a>
        <a class="next-link" href="#/memories"><strong>My Memories</strong><span>Your photo, permissions and deletion controls.</span></a>
        <a class="next-link" href="#/groups"><strong>Group photos</strong><span>Link friends by their SAWA IDs and approve your place.</span></a>
      </div>

      <div class="card-toggle" style="margin-top:30px"><button type="button" class="link-btn link-btn--danger" id="forget">Forget my pass on this device</button></div>
    </div></div>`;

    const card = createIdentityCard({
      title: profile.identity?.title,
      message: profile.identity?.message,
      name: profile.name,
      campus: profile.campus,
      batch: profile.batch,
      code: profile.participant_code,
      photoUrl: portrait?.photo_url || null
    });
    root.querySelector("#cardStage").appendChild(card);

    const pouch = createPouch();
    root.querySelector("#pouchSlot").appendChild(pouch.element);

    const toggle = root.querySelector("#cardToggle");
    let stowed = false;
    playPouch({ card, pouch, onDone: () => { if (root.isConnected) { stowed = true; toggle.hidden = false; } } });

    toggle.addEventListener("click", () => {
      stowed = !stowed;
      if (stowed) {
        card.classList.add("is-stowed"); pouch.close(); pouch.seal();
        toggle.textContent = "Take the card out again";
      } else {
        pouch.unseal(); pouch.open(); card.classList.remove("is-stowed");
        toggle.textContent = "Tuck the card back in";
      }
    });

    async function copy(text, label) {
      try { await navigator.clipboard.writeText(text); toast(`${label} copied.`, "success", 2200); }
      catch { toast("Couldn't copy automatically — please select and copy it manually.", "error", 4000); }
    }

    root.querySelector("#copyCode").addEventListener("click", () => copy(profile.participant_code, "Participant ID"));
    root.querySelector("#copyToken").addEventListener("click", () => copy(session.token, "Secret token"));

    const tokenText = root.querySelector("#tokenText");
    const revealBtn = root.querySelector("#revealToken");
    revealBtn.addEventListener("click", () => {
      const shown = tokenText.dataset.shown === "true";
      tokenText.dataset.shown = shown ? "false" : "true";
      tokenText.textContent = shown ? "••••••••••••••••••••••••••••" : session.token;
      revealBtn.textContent = shown ? "Reveal" : "Hide";
    });

    root.querySelector("#downloadPass").addEventListener("click", () => {
      const text = [
        "SAWA 2K26 — THE MEMORY CLUB", "Your memory pass", "================================",
        `Name:            ${profile.name}`,
        `Participant ID:  ${profile.participant_code}`,
        `Campus:          ${profile.campus}`,
        `Batch:           ${[profile.level, profile.stream, profile.batch].filter(Boolean).join(" · ")}`,
        `Identity:        ${profile.identity?.title || ""}`, "",
        `Secret token:    ${session.token}`, "",
        "Keep this file private. The participant ID is public and can be shared",
        "so friends can link you in group photos. The secret token is yours only —",
        "it unlocks your photo, your consent switches and your deletion request.", "",
        BRAND.years
      ].join("\n");
      const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `sawa-memory-pass-${profile.participant_code}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast("Memory pass downloaded. Keep it somewhere safe.", "success", 4000);
    });

    root.querySelector("#forget").addEventListener("click", () => {
      clearSession();
      toast("Pass cleared from this tab. Your registration is still safe on the server.", "info", 5000);
      setTimeout(() => navigate("/"), 900);
    });

    initReveals(root);
  })();

  return () => { alive = false; };
}

/* ---------- PAGE: COMMON GALLERY ---------- */
function renderGallery(root) {
  let campus = "";
  let offset = 0;
  let loading = false;
  let exhausted = false;
  let alive = true;

  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">THE COMMON GALLERY</p>
      <h1 class="page-title reveal">A thousand faces, <em>one wall.</em></h1>
      <p class="page-sub reveal">Everyone here chose to be found. Tap an Instagram handle to say hello — no phone numbers, no private details, ever.</p>
    </div>
    <div class="filter-bar" id="filters">
      <button class="chip is-active" data-campus="">All campuses</button>
      ${CAMPUSES.map((c) => `<button class="chip" data-campus="${esc(c)}">${esc(c)}</button>`).join("")}
    </div>
    <p class="gallery-count" id="count"></p>
    <div class="scrapbook" id="grid"></div>
    <div class="load-more"><button class="btn btn--primary" id="more" hidden>Load more memories</button></div>
    <div id="stateSlot"></div>
  </div>`;

  const grid = root.querySelector("#grid");
  const moreBtn = root.querySelector("#more");
  const stateSlot = root.querySelector("#stateSlot");
  const countEl = root.querySelector("#count");

  function skeletons(n) {
    grid.innerHTML = Array.from({ length: n }, (_, i) =>
      `<div class="skeleton" style="height:${[300, 360, 280, 340][i % 4]}px"></div>`).join("");
  }

  function tileHTML(item) {
    return `
      <figure class="tile">
        <span class="tile-tape" aria-hidden="true"></span>
        <div class="tile-photo"><img src="${esc(item.photo_url)}" alt="${esc(item.name)}" loading="lazy" decoding="async" /></div>
        <figcaption>
          <p class="tile-name">${esc(item.name)}</p>
          <p class="tile-meta">${esc(item.campus)}${item.batch ? ` · ${esc(item.batch)}` : ""}</p>
          <a class="tile-ig" href="${esc(item.instagram_url)}" target="_blank" rel="noopener noreferrer">${ART.ig}@${esc(item.instagram)}</a>
        </figcaption>
      </figure>`;
  }

  function wireImages(scope) {
    scope.querySelectorAll(".tile-photo img").forEach((img) => {
      const show = () => img.classList.add("is-loaded");
      if (img.complete && img.naturalWidth) show();
      else { img.addEventListener("load", show, { once: true }); img.addEventListener("error", show, { once: true }); }
    });
  }

  async function load(reset) {
    if (loading) return;
    loading = true;
    moreBtn.hidden = true;
    if (reset) { offset = 0; exhausted = false; stateSlot.innerHTML = ""; skeletons(6); }
    else moreBtn.textContent = "Loading…";

    try {
      const data = await api.gallery({ type: "common", campus: campus || undefined, limit: 24, offset });
      if (!alive || !root.isConnected) return;
      const items = data.items || [];
      if (reset) grid.innerHTML = "";

      if (items.length) {
        const wrap = document.createElement("div");
        wrap.innerHTML = items.map(tileHTML).join("");
        const nodes = Array.from(wrap.children);
        nodes.forEach((n) => grid.appendChild(n));
        wireImages(grid);
        offset += items.length;
      }

      exhausted = items.length < 24;
      countEl.textContent = offset > 0
        ? `${offset} ${offset === 1 ? "memory" : "memories"} on the wall${campus ? ` · ${campus}` : ""}`
        : "";

      if (offset === 0) {
        stateSlot.innerHTML = `<div class="empty-state">
          <h2>The wall is waiting</h2>
          <p>${campus ? `No one from ${esc(campus)} has opted in yet.` : "No one has opted into the Common Gallery yet."} Be the first — register, add a photo, and switch on “Show me in the Common Gallery”.</p>
          <a class="btn btn--primary" href="#/student">Join the club</a>
        </div>`;
      } else if (!exhausted) {
        moreBtn.hidden = false;
        moreBtn.textContent = "Load more memories";
      }
    } catch (err) {
      if (!alive || !root.isConnected) return;
      grid.innerHTML = "";
      stateSlot.innerHTML = `<div class="empty-state">
        <h2>The gallery couldn't open</h2><p>${esc(err.message)}</p>
        <button class="btn btn--primary" id="retry">Try again</button>
      </div>`;
      stateSlot.querySelector("#retry").addEventListener("click", () => load(true));
    } finally {
      loading = false;
    }
  }

  root.querySelector("#filters").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-campus]");
    if (!chip || loading) return;
    root.querySelectorAll(".chip").forEach((c) => c.classList.remove("is-active"));
    chip.classList.add("is-active");
    campus = chip.dataset.campus;
    load(true);
  });

  moreBtn.addEventListener("click", () => load(false));
  load(true);
  initReveals(root);
  return () => { alive = false; };
}

/* ---------- PAGE: MY MEMORIES ---------- */
function renderMemories(root) {
  const session = loadSession();
  if (!session) return renderGate(root);
  return renderDashboard(root, session);
}

function renderGate(root) {
  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">YOUR PRIVATE SHELF</p>
      <h1 class="page-title reveal">My <em>Memories.</em></h1>
      <p class="page-sub reveal">Enter the participant ID and secret token from your memory pass. Nothing here is stored beyond this browser tab.</p>
    </div>
    <form class="panel gate reveal" id="gate">
      <div class="field" data-field="code">
        <label class="field-label" for="g-code">Participant ID</label>
        <input class="input" id="g-code" name="code" placeholder="SAWA-7K29P" maxlength="12" autocapitalize="characters" />
        <p class="error-text" data-error="code"></p>
      </div>
      <div class="field" data-field="token">
        <label class="field-label" for="g-token">Secret token</label>
        <input class="input" id="g-token" name="token" placeholder="sawa_mt_…" autocomplete="off" />
        <p class="error-text" data-error="token"></p>
      </div>
      <p class="form-error" id="gateError" role="alert"></p>
      <button class="btn-submit" type="submit" id="gateBtn"><span id="gateLabel">Open my shelf</span></button>
      <p class="submit-note">Lost your pass? The fest team can verify you and restore access.</p>
    </form>
  </div>`;

  const form = root.querySelector("#gate");
  const btn = root.querySelector("#gateBtn");
  const label = root.querySelector("#gateLabel");
  const errEl = root.querySelector("#gateError");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.textContent = "";
    root.querySelectorAll(".error-text").forEach((x) => { x.textContent = ""; });
    root.querySelectorAll(".field.has-error").forEach((x) => x.classList.remove("has-error"));

    const code = root.querySelector("#g-code").value.trim().toUpperCase();
    const token = root.querySelector("#g-token").value.trim();
    let bad = false;
    if (!/^SAWA-[A-HJ-NP-Z2-9]{6}$/.test(code)) {
      root.querySelector('[data-error="code"]').textContent = "Format looks like SAWA-7K29P.";
      root.querySelector('[data-field="code"]').classList.add("has-error");
      bad = true;
    }
    if (!/^sawa_mt_[A-Za-z0-9_-]{32}$/.test(token)) {
      root.querySelector('[data-error="token"]').textContent = "Paste the full secret token from your pass.";
      root.querySelector('[data-field="token"]').classList.add("has-error");
      bad = true;
    }
    if (bad) return;

    btn.disabled = true;
    label.textContent = "Opening…";
    try {
      await api.manage({ code, token, action: "lookup" });
      saveSession(code, token);
      renderRoute();
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      label.textContent = "Open my shelf";
    }
  });

  initReveals(root);
}

function renderDashboard(root, session) {
  root.innerHTML = `<div class="page"><div class="loading-state">
    <span class="spinner spinner--dark" aria-hidden="true"></span><p>Opening your shelf…</p>
  </div></div>`;

  let alive = true;

  (async () => {
    let data;
    try {
      data = await api.manage({ ...session, action: "lookup" });
    } catch (err) {
      if (!alive || !root.isConnected) return;
      clearSession();
      root.innerHTML = `<div class="page"><div class="empty-state">
        <h2>We couldn't open your shelf</h2><p>${esc(err.message)}</p>
        <a class="btn btn--primary" href="#/memories">Try again</a>
      </div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;

    const p = data.profile;
    const portrait = data.portrait;
    const del = data.deletion_request;
    const pendingDelete = p.status === "deletion_requested";

    const badge = !portrait
      ? `<span class="badge badge--none">NO PHOTO</span>`
      : portrait.moderation_status === "approved"
        ? `<span class="badge badge--approved">APPROVED</span>`
        : portrait.moderation_status === "pending"
          ? `<span class="badge badge--pending">IN REVIEW</span>`
          : `<span class="badge badge--rejected">NOT APPROVED</span>`;

    const consentDefs = [
      ["gallery", "Use my photo in fest galleries", "Campus, batch and fest collections."],
      ["common_gallery", "Show me in the Common Gallery", p.instagram ? "Photo, name, campus, batch and your Instagram link." : "Add your Instagram below to enable this."],
      ["contact", "Contact me by phone", p.phone ? "Fest coordination only. Never published." : "Add a phone number below to enable this."],
      ["directory", "List me in the participant directory", "Name, campus and batch only."]
    ];

    root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <p class="eyebrow reveal">YOUR PRIVATE SHELF</p>
        <h1 class="page-title reveal">${esc(p.name.split(" ")[0])}'s <em>memories.</em></h1>
        <p class="page-sub reveal">${esc(p.identity?.title || "")} · ${esc(p.campus)}${p.batch ? ` · ${esc(p.batch)}` : ""}</p>
      </div>

      ${pendingDelete ? `<p class="banner"><strong>Deletion requested.</strong> You're already hidden from every public surface. The team will finish erasing your record shortly. Changed your mind? Cancel below.</p>` : ""}

      <div class="mem-grid">
        <div>
          <figure class="mem-portrait">
            <div class="mem-portrait-img">${portrait?.photo_url ? `<img src="${esc(portrait.photo_url)}" alt="Your portrait" />` : ART.star}</div>
            <strong>${esc(p.participant_code)}</strong>
            <span>Your shareable participant ID</span>
            ${badge}
          </figure>
          <div class="card-toggle"><button class="link-btn" id="copyId">Copy my ID</button></div>
        </div>

        <div>
          <section class="panel" style="margin-top:0">
            <h3>Your permissions</h3>
            <p>Changes apply immediately and everywhere. Turning something off removes you from that surface right away.</p>
            <div class="consent-list" id="consents">
              ${consentDefs.map(([key, title, copy]) => {
                const on = Boolean(p.consents?.[key]);
                const disabled = (key === "common_gallery" && !p.instagram) || (key === "contact" && !p.phone) || pendingDelete;
                return `<label class="consent-item ${on ? "is-on" : ""} ${disabled ? "is-disabled" : ""}">
                  <span class="switch"><input type="checkbox" data-consent="${key}" ${on ? "checked" : ""} ${disabled ? "disabled" : ""} /><span class="switch-track"></span></span>
                  <span class="consent-copy"><strong>${esc(title)}</strong><p>${esc(copy)}</p></span>
                </label>`;
              }).join("")}
            </div>
          </section>

          <section class="panel">
            <h3>Your contact details</h3>
            <p>Optional. Your phone number is never public. Instagram is only shown if the Common Gallery switch is on.</p>
            <div class="field-row">
              <div class="field"><label class="field-label" for="m-phone">Phone</label>
              <input class="input" id="m-phone" type="tel" maxlength="20" value="${esc(p.phone || "")}" placeholder="Optional" /></div>
              <div class="field"><label class="field-label" for="m-ig">Instagram</label>
              <input class="input" id="m-ig" maxlength="30" value="${esc(p.instagram || "")}" placeholder="@yourusername" /></div>
            </div>
            <p class="form-error" id="profileError" role="alert"></p>
            <button class="btn btn--soft" id="saveProfile">Save details</button>
          </section>

          <section class="panel">
            <h3>Your photo</h3>
            <p>${portrait ? (portrait.moderation_status === "rejected" ? esc(portrait.rejection_reason || "The team asked for a different photo.") : "Replacing your photo sends the new one back for review.") : "No photo on file yet."}</p>
            <div id="memEnvelope"></div>
            <div class="pass-actions" style="margin-top:14px">
              <button class="btn btn--soft" id="uploadBtn" ${pendingDelete ? "disabled" : ""}>Upload this photo</button>
              ${portrait ? `<button class="btn btn--danger" id="removePhoto">Remove my photo</button>` : ""}
            </div>
          </section>

          <div class="danger-zone">
            <h4>${pendingDelete ? "Deletion in progress" : "Delete everything"}</h4>
            <p>${pendingDelete
              ? "You are already invisible publicly. Cancelling restores your record — your permissions stay off until you switch them back on."
              : "Request full erasure: your details, your photo and every group-photo link. You're hidden from public surfaces immediately, and the team completes the erase."}</p>
            <div class="confirm-row" id="dangerRow">
              ${pendingDelete
                ? `<button class="btn btn--soft" id="cancelDelete">Cancel my deletion request</button>`
                : `<button class="btn btn--danger" id="askDelete">Request deletion</button>`}
            </div>
          </div>

          <div class="card-toggle" style="margin-top:24px">
            <button class="link-btn link-btn--danger" id="signOut">Close my shelf on this device</button>
          </div>
        </div>
      </div>
    </div>`;

    const env = createPhotoEnvelope();
    root.querySelector("#memEnvelope").appendChild(env.element);

    root.querySelector("#copyId").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(p.participant_code); toast("Participant ID copied.", "success", 2200); }
      catch { toast("Please copy it manually.", "error", 3000); }
    });

    root.querySelector("#consents").addEventListener("change", async (e) => {
      const input = e.target.closest("[data-consent]");
      if (!input) return;
      const key = input.dataset.consent;
      const previous = !input.checked;
      const values = {};
      root.querySelectorAll("[data-consent]").forEach((i) => { values[i.dataset.consent] = i.checked; });
      input.closest(".consent-item").classList.toggle("is-on", input.checked);
      try {
        await api.manage({ ...session, action: "update_consents", consents: values });
        p.consents = values;
        toast("Your permissions were updated.", "success", 2400);
      } catch (err) {
        input.checked = previous;
        input.closest(".consent-item").classList.toggle("is-on", previous);
        toast(err.message, "error", 5000);
      }
    });

    root.querySelector("#saveProfile").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const errEl = root.querySelector("#profileError");
      errEl.textContent = "";
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        await api.manage({
          ...session,
          action: "update_profile",
          phone: orNull(root.querySelector("#m-phone").value),
          instagram: orNull(root.querySelector("#m-ig").value)
        });
        toast("Details saved.", "success", 2600);
        renderRoute();
      } catch (err) {
        errEl.textContent = err.message;
        btn.disabled = false;
        btn.textContent = "Save details";
      }
    });

    root.querySelector("#uploadBtn").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const file = env.getFile();
      if (!file) { toast("Choose a photo first.", "error", 3000); return; }
      btn.disabled = true;
      btn.textContent = "Uploading…";
      env.setBusy(true);
      try {
        await api.uploadPortrait({ ...session, file });
        toast("Photo uploaded. It's now in review.", "success", 4000);
        env.destroy();
        renderRoute();
      } catch (err) {
        env.setBusy(false);
        btn.disabled = false;
        btn.textContent = "Upload this photo";
        toast(err.message, "error", 6000);
      }
    });

    root.querySelector("#removePhoto")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Removing…";
      try {
        await api.removePortrait(session);
        toast("Your photo was removed.", "success", 3000);
        env.destroy();
        renderRoute();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "Remove my photo";
        toast(err.message, "error", 5000);
      }
    });

    const dangerRow = root.querySelector("#dangerRow");
    dangerRow.addEventListener("click", async (e) => {
      const ask = e.target.closest("#askDelete");
      const confirm = e.target.closest("#confirmDelete");
      const back = e.target.closest("#backDelete");
      const cancel = e.target.closest("#cancelDelete");

      if (ask) {
        dangerRow.innerHTML = `
          <span style="font-size:12.5px;color:#7A5450">This erases everything. Are you sure?</span>
          <button class="btn btn--danger" id="confirmDelete">Yes, delete my record</button>
          <button class="btn" id="backDelete">Keep my memories</button>`;
        return;
      }
      if (back) {
        dangerRow.innerHTML = `<button class="btn btn--danger" id="askDelete">Request deletion</button>`;
        return;
      }
      if (confirm) {
        confirm.disabled = true;
        confirm.textContent = "Requesting…";
        try {
          await api.manage({ ...session, action: "request_deletion" });
          toast("Deletion requested. You're hidden from public surfaces now.", "success", 5000);
          env.destroy();
          renderRoute();
        } catch (err) {
          confirm.disabled = false;
          confirm.textContent = "Yes, delete my record";
          toast(err.message, "error", 5000);
        }
        return;
      }
      if (cancel) {
        cancel.disabled = true;
        cancel.textContent = "Cancelling…";
        try {
          await api.manage({ ...session, action: "cancel_deletion" });
          toast("Deletion cancelled. Welcome back.", "success", 4000);
          env.destroy();
          renderRoute();
        } catch (err) {
          cancel.disabled = false;
          cancel.textContent = "Cancel my deletion request";
          toast(err.message, "error", 5000);
        }
      }
    });

    root.querySelector("#signOut").addEventListener("click", () => {
      clearSession();
      env.destroy();
      toast("Shelf closed on this device.", "info", 3000);
      navigate("/");
    });

    initReveals(root);
    return () => env.destroy();
  })();

  return () => { alive = false; };
}

/* ---------- STAGE DOORS ---------- */
function stageDoor({ eyebrow, title, copy, batch }) {
  return (root) => {
    root.innerHTML = `
    <div class="page">
      <div class="stage-panel">
        <p class="eyebrow">${eyebrow}</p>
        <h1 class="stage-title">${title}</h1>
        <p class="stage-copy">${copy}</p>
        <p class="stage-badge">Arrives in ${batch} — its backend is already live.</p>
        <div class="pass-actions" style="justify-content:center">
          <a class="btn btn--primary" href="#/">Back to the beginning</a>
          <a class="btn" href="#/gallery">See the gallery</a>
        </div>
      </div>
    </div>`;
    initReveals(root);
  };
}

/* ---------- BOOT ---------- */
mountFluid();

const shell = document.getElementById("root");
const nav = buildNav();
const main = document.createElement("main");
main.id = "app";
shell.append(nav, main, buildFooter());
outlet = main;

route("/", renderWelcome, { title: "The Memory Club" });
route("/student", renderStudentRegister, { title: "Join the club" });
route("/student/success", renderStudentSuccess, { title: "You're in" });
route("/gallery", renderGallery, { title: "Common Gallery" });
route("/memories", renderMemories, { title: "My Memories" });

route("/faculty", stageDoor({
  eyebrow: "THE FACULTY DOOR",
  title: "A quieter door, built with respect.",
  copy: "The faculty and staff experience — registration, the appreciation wall and the staff gallery — arrives with its own visual identity.",
  batch: "Batch 5"
}), { title: "Faculty & Staff", theme: "faculty" });

route("/staff-wall", stageDoor({
  eyebrow: "THE APPRECIATION WALL",
  title: "For the people who made it possible.",
  copy: "Moderated notes of thanks for teachers and staff, in a space designed for them.",
  batch: "Batch 5"
}), { title: "Staff Wall", theme: "faculty" });

route("/groups", stageDoor({
  eyebrow: "GROUP MEMORIES",
  title: "One photo, many stories.",
  copy: "Link batchmates by their SAWA IDs, and let each person approve their place in the picture.",
  batch: "Batch 6"
}), { title: "Group Photos" });

route("/admin", stageDoor({
  eyebrow: "THE BACK OFFICE",
  title: "Where the club is kept safe.",
  copy: "Moderation, consents, deletions and statistics — behind real sign-in and role checks.",
  batch: "Batch 7"
}), { title: "Admin", theme: "faculty" });

fallbackHandler = renderWelcome;
addEventListener("hashchange", renderRoute);
renderRoute();
