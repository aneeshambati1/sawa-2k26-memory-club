/* ==========================================================================
   SAWA 2K26 — THE MEMORY CLUB
   Complete application. Files needed: this, src/admin.js, src/style.css.
   ========================================================================== */

import { createClient } from "@supabase/supabase-js";
import { createAdminPage } from "./admin.js";
import "./style.css";

/* ---------- CONFIG ---------- */
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// Auth session lives in sessionStorage (tab-scoped), never localStorage.
const browserStorage = typeof sessionStorage !== "undefined" ? sessionStorage : undefined;

const sb = configured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: browserStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false
      }
    })
  : null;

if (!configured) {
  console.warn("[SAWA] Supabase connection is missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Vercel for Preview/Production, or in a root .env file for local development.");
}

/* ---------- CONSTANTS ---------- */
const BRAND = { years: "2025 — 2027" };
const LOGO_PATH = "/assets/brand/unacademy-symbol.svg";
const CAMPUSES = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];
const STAFF_ROLES = ["Teaching Faculty", "Management", "Administration", "Support Staff", "Other"];
const COHORTS = {
  Junior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  Senior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  "Long Term": { MPC: ["MPC Long Term"], BiPC: ["Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"] }
};
const ALL_BATCHES = ["NRG", "Mains", "Advanced", "MPC Long Term", "Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"];
const CODE_RE = /^SAWA-(?:[A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
const TOKEN_RE = /^sawa_mt_[A-Za-z0-9_-]{32}$/;

const STUDENT_SECTIONS = [
  { id: "sec-you", label: "You" },
  { id: "sec-batch", label: "Your batch" },
  { id: "sec-contact", label: "Optional bits" },
  { id: "sec-photo", label: "Your photo" },
  { id: "sec-consent", label: "Permissions" },
  { id: "sec-review", label: "Review" }
];

const FACULTY_SECTIONS = [
  { id: "sec-details", label: "Your details" },
  { id: "sec-contact", label: "Optional profile" },
  { id: "sec-portrait", label: "Portrait" },
  { id: "sec-visibility", label: "Visibility" },
  { id: "sec-review", label: "Review" }
];

/* ---------- UTILITIES ---------- */
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function esc(v = "") {
  return String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
}
function orNull(raw) {
  const t = String(raw ?? "").trim();
  return t === "" ? null : t;
}
function opts(list, placeholder) {
  return `<option value="">${placeholder}</option>` + list.map((i) => `<option value="${esc(i)}">${esc(i)}</option>`).join("");
}
function fmtDate(iso) {
  try { return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); }
  catch { return ""; }
}
function downloadText(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function copyText(text, label) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      toast(label + " copied.", "success", 2200);
      return;
    }
    throw new Error("Clipboard unavailable");
  } catch {
    const field = document.createElement("textarea");
    field.value = String(text);
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    if (copied) toast(label + " copied.", "success", 2200);
    else toast("Select the text and copy it manually.", "error", 4000);
  }
}

/* ---------- SESSION ---------- */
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
function clearSession() { try { sessionStorage.removeItem(SESSION_KEY); } catch { /* unavailable */ } }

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
const OFFLINE_MSG = "The club is not connected to Supabase yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to Vercel (Preview/Production), or to .env for local development.";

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
    // Signed-in admins send their own JWT; everyone else sends the anon key.
    const headers = {};
    const { data: sess } = await sb.auth.getSession();
    if (sess?.session?.access_token) headers.Authorization = `Bearer ${sess.session.access_token}`;

    const { data, error } = await sb.functions.invoke(name, { body, headers, signal: ctrl.signal });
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

function galleryVisitorKey() {
  const keyName = "sawa-gallery-visitor-v1";
  try {
    let value = localStorage.getItem(keyName);
    if (!value) {
      value = crypto.randomUUID();
      localStorage.setItem(keyName, value);
    }
    return value;
  } catch {
    return crypto.randomUUID();
  }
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
  uploadSettings: () => invoke("upload-photo", { action: "settings" }),
  listMyUploads: ({ code, token }) => invoke("upload-photo", { action: "list_mine", participant_code: code, manage_token: token }),
  removeMyUpload: ({ code, token, mediaId }) => invoke("upload-photo", { action: "remove_media", participant_code: code, manage_token: token, media_id: mediaId }),
  uploadGallery: ({ code, token, files, caption }) => {
    const fd = new FormData();
    fd.append("participant_code", code);
    fd.append("manage_token", token);
    fd.append("action", "gallery");
    fd.append("caption", caption || "");
    files.forEach((file) => fd.append("files", file));
    return invokeForm("upload-photo", fd);
  },
  gallery: (params) => invoke("public-gallery", params),
  galleryAction: ({ action, mediaId, reason, details }) => invoke("public-gallery", {
    action,
    media_id: mediaId,
    reason,
    details,
    visitor_key: galleryVisitorKey()
  }),
  stats: async () => {
    if (!configured) return null;
    try { return (await invoke("public-gallery", { type: "stats" }))?.stats ?? null; } catch { return null; }
  },
  manage: ({ code, token, ...rest }) => invoke("manage-participant", { participant_code: code, manage_token: token, ...rest }),
  staffWall: (payload) => invoke("staff-wall", payload),
  createGroup: ({ code, token, file, caption, codes }) => {
    const fd = new FormData();
    fd.append("participant_code", code);
    fd.append("manage_token", token);
    fd.append("photo", file);
    fd.append("caption", caption || "");
    fd.append("codes", JSON.stringify(codes || []));
    return invokeForm("group-photos", fd);
  },
  group: ({ code, token, ...rest }) => invoke("group-photos", { participant_code: code, manage_token: token, ...rest })
};

/* ---------- MOTION ---------- */
let revealObserver = null;
function initReveals(root) {
  const els = root.querySelectorAll(".reveal");
  if (reduced()) { els.forEach((e) => e.classList.add("is-visible")); return; }
  if (revealObserver) revealObserver.disconnect();
  revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add("is-visible"); revealObserver.unobserve(en.target); }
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

function wireImages(scope) {
  scope.querySelectorAll(".tile-photo img, .memory-thumb img, .invite-thumb img").forEach((img) => {
    const show = () => img.classList.add("is-loaded");
    if (img.complete && img.naturalWidth) show();
    else { img.addEventListener("load", show, { once: true }); img.addEventListener("error", show, { once: true }); }
  });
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
  ig: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="2"/><circle cx="17.5" cy="6.5" r="1.3" fill="currentColor"/></svg>`,
  crest: `<svg viewBox="0 0 64 64" class="dossier-seal" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="none" stroke="#C9A46A" stroke-width="1.2"/><circle cx="32" cy="32" r="24" fill="none" stroke="#C9A46A" stroke-width=".7" opacity=".6"/><path d="M22 44 C14 34 16 22 26 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M42 44 C50 34 48 22 38 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M32 20 C33 27 36 30 43 31 C36 32 33 35 32 42 C31 35 28 32 21 31 C28 30 31 27 32 20 Z" fill="#C9A46A" opacity=".85"/></svg>`,
  crestSmall: `<svg viewBox="0 0 64 64" class="recognition-seal" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="none" stroke="#A9814F" stroke-width="1.2"/><path d="M22 44 C14 34 16 22 26 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M42 44 C50 34 48 22 38 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M32 20 C33 27 36 30 43 31 C36 32 33 35 32 42 C31 35 28 32 21 31 C28 30 31 27 32 20 Z" fill="#A9814F" opacity=".8"/></svg>`,
  portrait: `<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="6" width="48" height="52" rx="2" fill="#FAF7F0" stroke="rgba(169,129,79,.5)"/><rect x="14" y="12" width="36" height="34" fill="#DCE3D6"/><path d="M14 40 L26 30 L36 36 L46 26 L50 30 L50 46 L14 46 Z" fill="#B9C6B4"/><circle cx="27" cy="22" r="4" fill="#9DB29B"/></svg>`
};

/* ---------- FLUID BACKGROUND ---------- */
function mountFluid() {
  const stage = document.createElement("div");
  stage.className = "fluid-stage";
  stage.setAttribute("aria-hidden", "true");
  stage.innerHTML = `
    <svg class="fluid fluid--a" viewBox="0 0 600 600" focusable="false">
      <defs><radialGradient id="sawaA" cx="35%" cy="35%" r="78%"><stop class="stop-a1" offset="0%"/><stop class="stop-a2" offset="100%"/></radialGradient></defs>
      <path fill="url(#sawaA)" d="M300 52 C424 34 546 128 552 252 C558 376 470 476 348 514 C226 552 104 500 62 388 C20 276 84 136 196 84 C230 68 264 58 300 52 Z"/>
    </svg>
    <svg class="fluid fluid--b" viewBox="0 0 600 600" focusable="false">
      <defs><radialGradient id="sawaB" cx="62%" cy="38%" r="80%"><stop class="stop-b1" offset="0%"/><stop class="stop-b2" offset="100%"/></radialGradient></defs>
      <path fill="url(#sawaB)" d="M310 70 C430 96 540 190 528 316 C516 442 402 532 280 522 C158 512 60 420 66 296 C72 172 190 44 310 70 Z"/>
    </svg>
    <svg class="fluid-thread" viewBox="0 0 1200 800" preserveAspectRatio="none" focusable="false">
      <path d="M-40 560 C220 420 420 660 640 520 C860 380 1020 560 1260 420" fill="none"/>
    </svg>
    <div class="grain"></div>`;
  document.body.prepend(stage);
}

/* ---------- BRAND / FOOTER / NAV ---------- */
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
    <a href="#/gallery">Galleries</a>
    <a href="#/groups">Group Photos</a>
    <a href="#/staff-wall">Appreciation Wall</a>
    <a href="#/memories">My Memories</a>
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

const NAV_LINKS = [
  { path: "/", label: "Home" },
  { path: "/gallery", label: "Galleries" },
  { path: "/groups", label: "Groups" },
  { path: "/staff-wall", label: "Staff Wall" },
  { path: "/memories", label: "My Memories" }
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
  const base = path.startsWith("/student") ? "/student" : path.startsWith("/faculty") ? "/faculty" : path;
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("is-active", a.dataset.nav === base));
}

/* ---------- ROUTER ---------- */
const routes = new Map();
let outlet = null;
let fallbackHandler = null;
let pageCleanup = null;

function route(path, handler, meta = {}) { routes.set(path, { handler, meta }); }
function currentPath() { return location.hash.replace(/^#/, "") || "/"; }
function navigate(path) { if (currentPath() !== path) location.hash = path; else renderRoute(); }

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
      await outlet.animate([{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(10px)" }], { duration: 140, easing: "ease-in" }).finished;
    } catch { /* interrupted */ }
  }

  outlet.innerHTML = "";
  pageCleanup = r.handler(outlet) || null;
  window.scrollTo(0, 0);

  if (!reduced()) {
    try {
      outlet.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 320, easing: "cubic-bezier(.2,.7,.2,1)" });
    } catch { /* interrupted */ }
  }
}

/* ---------- PHOTO PICKER ---------- */
function createPhotoPicker({ variant = "student" } = {}) {
  const ACCEPT = ["image/jpeg", "image/png", "image/webp"];
  const MAX = 5 * 1024 * 1024;
  const formal = variant === "faculty";
  let file = null;
  let url = null;

  const root = document.createElement("div");
  root.className = "envelope" + (formal ? " envelope--formal" : "");
  root.dataset.state = "empty";
  root.innerHTML = `
    <div class="envelope-flap" aria-hidden="true"></div>
    <div class="envelope-body"><div class="envelope-inner">
      <div class="envelope-empty" data-p="empty">
        ${formal ? ART.portrait : ART.sleeve}
        <p class="envelope-title">${formal ? "Add a portrait for the staff gallery" : "Slip a photo into your memory sleeve"}</p>
        <p class="envelope-hint">JPG, PNG or WebP · up to 5 MB · optional</p>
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
            <button type="button" class="link-btn" data-act="retake">Replace</button>
            <button type="button" class="link-btn link-btn--danger" data-act="remove">Remove</button>
          </div>
        </div>
      </div>
      <div class="envelope-busy" data-p="busy" hidden>
        <span class="spinner spinner--dark" aria-hidden="true"></span><span>Sending your photo…</span>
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
    root.dispatchEvent(new Event("change", { bubbles: true }));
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
    clear: reset,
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

/* ---------- RECOGNITION CERTIFICATE ---------- */
function createRecognition({ name, role, department, campus, code, photoUrl }) {
  const el = document.createElement("article");
  el.className = "recognition";
  el.setAttribute("aria-label", "Certificate of recognition");
  el.innerHTML = `
    <div class="recognition-foil" aria-hidden="true"></div>
    ${ART.crestSmall}
    <div class="recognition-photo">${photoUrl ? `<img src="${esc(photoUrl)}" alt="" />` : ART.portrait}</div>
    <p class="recognition-eyebrow">IN RECOGNITION OF</p>
    <h2 class="recognition-name">${esc(name)}</h2>
    <p class="recognition-role">${esc([role, department].filter(Boolean).join(" · "))}</p>
    <div class="recognition-rule" aria-hidden="true"></div>
    <p class="recognition-copy">For the patience, the extra hours and the quiet belief in students that never appears on a timetable. SAWA 2K26 remembers the people who made it possible.</p>
    <footer class="recognition-foot">
      <span>${esc(campus)}</span>
      <span>${esc(code)}</span>
      <span>${BRAND.years}</span>
    </footer>`;
  return el;
}


function certificateSvg(cert) {
  const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
  })[char]);
  const isStaff = cert.participant_type === "Staff";
  const title = isStaff ? "CERTIFICATE OF APPRECIATION" : "CERTIFICATE OF MEMBERSHIP";
  const descriptor = isStaff
    ? "With gratitude for the role you played in the SAWA 2K26 community."
    : "This keepsake recognises your place in the SAWA 2K26 Memory Club.";
  const category = cert.category || (isStaff ? "Faculty / Staff" : "The Memory Club");
  const date = fmtDate(cert.registered_on) || "SAWA 2K26";
  const primary = isStaff ? "#52634F" : "#A66F78";
  const paperA = isStaff ? "#F5F7F0" : "#FFF9F4";
  const paperB = isStaff ? "#E5EBDD" : "#F2E4E1";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="850" viewBox="0 0 1200 850" role="img" aria-label="' + title + '">',
    '<defs><linearGradient id="paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + paperA + '"/><stop offset="1" stop-color="' + paperB + '"/></linearGradient><linearGradient id="foil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + primary + '"/><stop offset="1" stop-color="#B99A67"/></linearGradient></defs>',
    '<rect width="1200" height="850" fill="#F4EFE5"/>',
    '<rect x="34" y="34" width="1132" height="782" rx="8" fill="url(#paper)" stroke="url(#foil)" stroke-width="4"/>',
    '<rect x="55" y="55" width="1090" height="740" rx="4" fill="none" stroke="' + primary + '" stroke-opacity=".45" stroke-width="1.5"/>',
    '<circle cx="600" cy="155" r="48" fill="none" stroke="url(#foil)" stroke-width="3"/>',
    '<path d="M600 118 C605 142 614 151 638 155 C614 159 605 168 600 192 C595 168 586 159 562 155 C586 151 595 142 600 118Z" fill="url(#foil)"/>',
    '<text x="600" y="245" text-anchor="middle" font-family="Georgia,serif" font-size="25" letter-spacing="8" fill="#77766A">SAWA 2K26 · THE MEMORY CLUB</text>',
    '<text x="600" y="315" text-anchor="middle" font-family="Georgia,serif" font-size="39" letter-spacing="5" fill="' + primary + '">' + title + '</text>',
    '<text x="600" y="378" text-anchor="middle" font-family="Georgia,serif" font-size="22" fill="#706D62">Presented to</text>',
    '<text x="600" y="455" text-anchor="middle" font-family="Georgia,serif" font-size="58" fill="#2F3831">' + safe(cert.name) + '</text>',
    '<path d="M270 485 H930" stroke="url(#foil)" stroke-width="2"/>',
    '<text x="600" y="535" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" fill="#5E6258">' + safe(descriptor) + '</text>',
    '<text x="600" y="592" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" fill="#5E6258">' + safe(category) + '</text>',
    '<text x="600" y="635" text-anchor="middle" font-family="Arial,sans-serif" font-size="19" fill="#77766A">' + safe(cert.campus) + ' · ' + safe(date) + '</text>',
    '<text x="600" y="700" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" font-weight="700" letter-spacing="2" fill="' + primary + '">' + safe(cert.registration_id) + '</text>',
    '<text x="600" y="755" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" letter-spacing="3" fill="#878477">' + safe(cert.years || BRAND.years) + ' · A MEMORY CLUB KEEPSAKE — NOT AN ACADEMIC QUALIFICATION</text>',
    '</svg>'
  ].join("");
}

function saveDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function createCertificatePanel(cert) {
  const isStaff = cert.participant_type === "Staff";
  const wrapper = document.createElement("section");
  wrapper.className = "certificate-panel";
  const card = document.createElement("article");
  card.className = "membership-certificate " + (isStaff ? "membership-certificate--faculty" : "membership-certificate--student");
  card.setAttribute("aria-label", isStaff ? "Certificate of appreciation" : "Certificate of membership");
  const label = isStaff ? "CERTIFICATE OF APPRECIATION" : "CERTIFICATE OF MEMBERSHIP";
  const description = isStaff
    ? "A keepsake recognising your place in the people behind SAWA 2K26."
    : "A little proof that your story has a place in The Memory Club.";
  const category = cert.category || (isStaff ? "Faculty / Staff" : "The Memory Club member");
  card.innerHTML = [
    '<span class="certificate-ornament" aria-hidden="true">✦</span>',
    '<p class="certificate-brand">SAWA 2K26 · THE MEMORY CLUB</p>',
    '<p class="certificate-kicker">' + label + '</p>',
    '<p class="certificate-presented">Presented to</p>',
    '<h2 class="certificate-recipient">' + esc(cert.name) + '</h2>',
    '<p class="certificate-description">' + esc(description) + '</p>',
    '<p class="certificate-category">' + esc(category) + '</p>',
    '<p class="certificate-campus">' + esc(cert.campus) + ' · ' + esc(fmtDate(cert.registered_on)) + '</p>',
    '<div class="certificate-rule"></div>',
    '<p class="certificate-id">' + esc(cert.registration_id) + '</p>',
    '<p class="certificate-years">' + esc(cert.years || BRAND.years) + ' · A KEEPSAKE, NOT AN ACADEMIC QUALIFICATION</p>'
  ].join("");
  wrapper.appendChild(card);

  const actions = document.createElement("div");
  actions.className = "certificate-actions";
  const baseName = "sawa-" + String(cert.registration_id || "memory").toLowerCase() + "-certificate";
  const downloadSvg = document.createElement("button");
  downloadSvg.type = "button";
  downloadSvg.className = "btn btn--soft";
  downloadSvg.textContent = "Download SVG";
  downloadSvg.addEventListener("click", () => {
    const blob = new Blob([certificateSvg(cert)], { type: "image/svg+xml;charset=utf-8" });
    saveDownload(blob, baseName + ".svg");
    toast("Your certificate has been downloaded.", "success", 3000);
  });
  actions.appendChild(downloadSvg);

  const downloadPng = document.createElement("button");
  downloadPng.type = "button";
  downloadPng.className = "btn btn--soft";
  downloadPng.textContent = "Download PNG";
  downloadPng.addEventListener("click", async () => {
    downloadPng.disabled = true;
    downloadPng.textContent = "Preparing PNG…";
    try {
      const svgBlob = new Blob([certificateSvg(cert)], { type: "image/svg+xml;charset=utf-8" });
      const svgUrl = URL.createObjectURL(svgBlob);
      try {
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () => reject(new Error("The certificate image could not be rendered."));
          image.src = svgUrl;
        });
        const canvas = document.createElement("canvas");
        canvas.width = 1200;
        canvas.height = 850;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable.");
        context.fillStyle = "#F4EFE5";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!pngBlob) throw new Error("PNG export is unavailable.");
        saveDownload(pngBlob, baseName + ".png");
        toast("Your certificate PNG is ready.", "success", 3000);
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    } catch {
      const fallback = new Blob([certificateSvg(cert)], { type: "image/svg+xml;charset=utf-8" });
      saveDownload(fallback, baseName + ".svg");
      toast("PNG export wasn't supported here, so we downloaded the crisp SVG certificate instead.", "info", 5000);
    } finally {
      downloadPng.disabled = false;
      downloadPng.textContent = "Download PNG";
    }
  });
  actions.appendChild(downloadPng);
  const note = document.createElement("span");
  note.textContent = "Created from your confirmed registration.";
  actions.appendChild(note);
  wrapper.appendChild(actions);
  return wrapper;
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

/* ---------- SHARED: PASS PANEL ---------- */
function passPanelHTML({ code, heading, blurb }) {
  return `
  <section class="panel reveal">
    <h3>${esc(heading)}</h3>
    <p>${esc(blurb)}</p>
    <div class="pass-row">
      <div><span class="pass-label">PARTICIPANT ID · SHAREABLE</span><span class="pass-value">${esc(code)}</span></div>
      <div class="pass-actions"><button type="button" class="link-btn" data-copy="code">Copy ID</button></div>
    </div>
    <div class="pass-row">
      <div style="min-width:0;flex:1"><span class="pass-label">SECRET TOKEN · PRIVATE</span>
      <span class="pass-value pass-value--token" data-token-text data-shown="false">••••••••••••••••••••••••••••</span></div>
      <div class="pass-actions">
        <button type="button" class="link-btn" data-reveal-token>Reveal</button>
        <button type="button" class="link-btn" data-copy="token">Copy</button>
      </div>
    </div>
    <div class="pass-actions" style="margin-top:6px"><button type="button" class="btn btn--soft" data-download-pass>Download my pass</button></div>
    <p class="pass-warning">Save or download this pass now. The secret token is shown only after registration and is never emailed. If you lose it, the fest team can verify your identity and issue a replacement; your previous token will then stop working.</p>
  </section>`;
}

function wirePassPanel(root, { code, token, profileLines, filename }) {
  root.querySelector('[data-copy="code"]')?.addEventListener("click", () => copyText(code, "Participant ID"));
  root.querySelector('[data-copy="token"]')?.addEventListener("click", () => copyText(token, "Secret token"));
  const text = root.querySelector("[data-token-text]");
  const btn = root.querySelector("[data-reveal-token]");
  btn?.addEventListener("click", () => {
    const shown = text.dataset.shown === "true";
    text.dataset.shown = shown ? "false" : "true";
    text.textContent = shown ? "••••••••••••••••••••••••••••" : token;
    btn.textContent = shown ? "Reveal" : "Hide";
  });
  root.querySelector("[data-download-pass]")?.addEventListener("click", () => {
    downloadText(filename, [
      "SAWA 2K26 — THE MEMORY CLUB", "Your memory pass", "================================",
      ...profileLines, "",
      `Secret token:    ${token}`, "",
      "Keep this file private. The participant ID is public and can be shared",
      "so friends can link you in group photos. The secret token is yours only —",
      "it unlocks your photo, your permissions and your deletion request.", "",
      BRAND.years
    ].join("\n"));
    toast("Pass downloaded. Keep it somewhere safe.", "success", 4000);
  });
}

/* ---------- SHARED: GATE ---------- */
function renderGate(root, returnPath) {
  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">YOUR PRIVATE KEY</p>
      <h1 class="page-title reveal">Open your <em>shelf.</em></h1>
      <p class="page-sub reveal">Enter the participant ID and secret token from your memory pass. Nothing here is stored beyond this browser tab.</p>
    </div>
    <form class="panel gate reveal" id="gate">
      <div class="field" data-field="code">
        <label class="field-label" for="g-code">Participant ID</label>
        <input class="input" id="g-code" name="code" placeholder="SAWA-260001" maxlength="12" autocapitalize="characters" />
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
    if (!CODE_RE.test(code)) {
      root.querySelector('[data-error="code"]').textContent = "Use an ID such as SAWA-260001 or SAWA-7K29P.";
      root.querySelector('[data-field="code"]').classList.add("has-error");
      bad = true;
    }
    if (!TOKEN_RE.test(token)) {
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
      navigate(returnPath);
    } catch (err) {
      errEl.textContent = err.message;
      btn.disabled = false;
      label.textContent = "Open my shelf";
    }
  });

  initReveals(root);
}

/* ---------- SHARED: FORM HELPERS ---------- */
function wireCampusCards(root) {
  const inputs = root.querySelectorAll('.campus-choice-card input[name="campus"]');
  const sync = () => {
    root.querySelectorAll(".campus-choice-card").forEach((card) => {
      card.classList.toggle("is-selected", Boolean(card.querySelector('input[name="campus"]')?.checked));
    });
  };
  inputs.forEach((input) => input.addEventListener("change", sync));
  sync();
}

function formHelpers(root) {
  const formError = root.querySelector("#formError");
  function clearErrors() {
    if (formError) formError.textContent = "";
    root.querySelectorAll(".error-text").forEach((e) => { e.textContent = ""; });
    root.querySelectorAll(".field.has-error").forEach((e) => e.classList.remove("has-error"));
  }
  function fieldError(name, msg) {
    const t = root.querySelector(`[data-error="${name}"]`);
    if (t) t.textContent = msg;
    root.querySelector(`[data-field="${name}"]`)?.classList.add("has-error");
  }
  function focusFirst(name) {
    const f = root.querySelector(`[data-field="${name}"]`);
    f?.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center" });
    f?.querySelector("input, select, textarea")?.focus({ preventScroll: true });
  }
  function syncSwitches() {
    root.querySelectorAll(".consent-item").forEach((item) => {
      const input = item.querySelector('input[type="checkbox"]');
      if (!input) return;
      item.classList.toggle("is-on", input.checked);
      item.classList.toggle("is-disabled", input.disabled);
    });
  }
  function busy(btn, labelEl, b, text, idle) {
    btn.disabled = b || !configured;
    labelEl.textContent = b ? text : idle;
    const spin = btn.querySelector(".spinner");
    if (b && !spin) {
      const s = document.createElement("span");
      s.className = "spinner";
      btn.prepend(s);
    } else if (!b && spin) spin.remove();
  }
  root.querySelectorAll('input[type="checkbox"]').forEach((i) => i.addEventListener("change", syncSwitches));
  syncSwitches();
  return { formError, clearErrors, fieldError, focusFirst, syncSwitches, busy };
}

function railObserver(root, sections, validateSection, helpers) {
  const rail = root.querySelector(".step-rail");
  if (!rail) return { disconnect() {} };

  const stepEls = new Map(Array.from(rail.querySelectorAll("[data-step]")).map((el) => [el.dataset.step, el]));
  const sectionEls = sections.map((step) => root.querySelector("#" + step.id)).filter(Boolean);
  const reducedMotion = reduced();
  let progressIndex = 0;
  let inFlight = false;
  let path = null;
  let trail = null;
  let plane = null;
  let anchorLengths = [];
  let totalLength = 0;
  let frame = 0;
  let destroyed = false;

  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.classList.add("step-flight-layer");
  svg.setAttribute("aria-hidden", "true");
  const track = document.createElementNS(ns, "path");
  track.classList.add("step-flight-track");
  trail = document.createElementNS(ns, "path");
  trail.classList.add("step-flight-trail");
  plane = document.createElementNS(ns, "g");
  plane.classList.add("step-flight-plane");
  const planeShape = document.createElementNS(ns, "path");
  planeShape.setAttribute("d", "M-11 -5 L13 0 L-11 5 L-5 0 Z");
  plane.appendChild(planeShape);
  svg.append(track, trail, plane);
  rail.appendChild(svg);

  function pathForPoints(points, horizontal) {
    let d = "";
    anchorLengths = [0];
    let cumulative = 0;
    points.forEach((point, index) => {
      if (index === 0) {
        d = "M " + point.x + " " + point.y;
        return;
      }
      const previous = points[index - 1];
      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      let c1x, c1y, c2x, c2y;
      if (horizontal) {
        const bend = index % 2 === 0 ? -1 : 1;
        c1x = previous.x + dx * .34;
        c1y = previous.y + bend * 10;
        c2x = point.x - dx * .34;
        c2y = point.y - bend * 10;
      } else {
        const bend = index % 2 === 0 ? -1 : 1;
        c1x = previous.x + bend * 11;
        c1y = previous.y + dy * .34;
        c2x = point.x - bend * 11;
        c2y = point.y - dy * .34;
      }
      const segment = document.createElementNS(ns, "path");
      segment.setAttribute("d", `M ${previous.x} ${previous.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${point.x} ${point.y}`);
      const length = segment.getTotalLength();
      cumulative += length;
      anchorLengths.push(cumulative);
      d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${point.x} ${point.y}`;
    });
    return { d, total: cumulative };
  }

  function drawAt(distance) {
    if (!path || totalLength <= 0) return;
    const clamped = Math.max(0, Math.min(totalLength, distance));
    const point = path.getPointAtLength(clamped);
    const ahead = path.getPointAtLength(Math.min(totalLength, clamped + 1.5));
    const behind = path.getPointAtLength(Math.max(0, clamped - 1.5));
    const angle = Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180 / Math.PI;
    plane.setAttribute("transform", `translate(${point.x} ${point.y}) rotate(${angle})`);
    trail.setAttribute("stroke-dasharray", `${Math.max(.01, clamped)} ${totalLength}`);
    trail.setAttribute("stroke-dashoffset", "0");
  }

  function layout() {
    if (destroyed) return;
    const firstStep = stepEls.get(sections[0]?.id)?.getBoundingClientRect();
    const secondStep = stepEls.get(sections[1]?.id)?.getBoundingClientRect();
    const horizontal = rail.classList.contains("step-rail--faculty") ||
      Boolean(firstStep && secondStep &&
        Math.abs(secondStep.left - firstStep.left) > Math.abs(secondStep.top - firstStep.top));
    const width = Math.max(rail.clientWidth, rail.scrollWidth);
    const height = rail.clientHeight;
    const railRect = rail.getBoundingClientRect();
    const points = sections.map((step, index) => {
      const el = stepEls.get(step.id);
      if (!el) return { x: 0, y: 0 };
      const rect = el.getBoundingClientRect();
      const centerX = rect.left - railRect.left + rail.scrollLeft + rect.width / 2;
      const centerY = rect.top - railRect.top + rect.height / 2;
      return horizontal
        ? { x: centerX, y: centerY }
        : { x: 18, y: centerY };
    });
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.style.width = width + "px";
    svg.style.height = height + "px";
    const built = pathForPoints(points, horizontal);
    track.setAttribute("d", built.d);
    trail.setAttribute("d", built.d);
    path = track;
    totalLength = built.total;
    drawAt(anchorLengths[Math.min(progressIndex, anchorLengths.length - 1)] || 0);
  }

  const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(layout) : null;
  if (resizeObserver) resizeObserver.observe(rail);
  window.addEventListener("resize", layout, { passive: true });
  rail.addEventListener("scroll", layout, { passive: true });
  requestAnimationFrame(layout);

  function animateTo(nextIndex) {
    if (!path || !anchorLengths.length) { layout(); }
    const from = anchorLengths[Math.min(progressIndex, anchorLengths.length - 1)] || 0;
    const to = anchorLengths[Math.min(nextIndex, anchorLengths.length - 1)] || totalLength;
    if (reducedMotion || to <= from) {
      progressIndex = nextIndex;
      drawAt(to);
      return Promise.resolve();
    }
    cancelAnimationFrame(frame);
    const start = performance.now();
    const duration = 760 + Math.max(0, nextIndex - progressIndex - 1) * 320;
    return new Promise((resolve) => {
      const tick = (now) => {
        if (destroyed) { resolve(); return; }
        const t = Math.min(1, (now - start) / duration);
        const eased = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        drawAt(from + (to - from) * eased);
        if (t < 1) frame = requestAnimationFrame(tick);
        else {
          progressIndex = nextIndex;
          drawAt(to);
          resolve();
        }
      };
      frame = requestAnimationFrame(tick);
    });
  }

  function showErrors(errors) {
    if (!errors || !errors.length) return false;
    helpers.clearErrors();
    errors.forEach(([name, message]) => helpers.fieldError(name, message));
    helpers.formError.textContent = "Please complete this section before moving on.";
    helpers.focusFirst(errors[0][0]);
    return true;
  }

  function addContinueButtons() {
    sections.slice(0, -1).forEach((step, index) => {
      const section = root.querySelector("#" + step.id);
      if (!section) return;
      const wrap = document.createElement("div");
      wrap.className = "step-continue-row";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "step-continue";
      button.textContent = "Continue to " + sections[index + 1].label;
      button.setAttribute("aria-label", "Complete " + step.label + " and continue to " + sections[index + 1].label);
      button.addEventListener("click", async () => {
        if (destroyed || inFlight) return;
        const targetIndex = index + 1;
        if (targetIndex <= progressIndex) {
          root.querySelector("#" + sections[targetIndex].id)?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
          return;
        }
        helpers.clearErrors();
        for (let current = progressIndex; current <= index; current += 1) {
          const errors = validateSection(current);
          if (showErrors(errors)) {
            const invalidSection = root.querySelector("#" + sections[current].id);
            invalidSection?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
            return;
          }
        }
        helpers.formError.textContent = "";
        inFlight = true;
        button.disabled = true;
        button.classList.add("is-flying");
        await animateTo(targetIndex);
        inFlight = false;
        button.disabled = false;
        button.classList.remove("is-flying");
        root.querySelector("#" + sections[targetIndex].id)?.scrollIntoView({
          behavior: reducedMotion ? "auto" : "smooth",
          block: "start"
        });
      });
      wrap.appendChild(button);
      section.appendChild(wrap);
    });
  }
  addContinueButtons();

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      stepEls.forEach((el) => el.classList.remove("is-active"));
      const current = stepEls.get(entry.target.id);
      current?.classList.add("is-active");
    });
  }, { rootMargin: "-25% 0px -60% 0px", threshold: 0 });
  sectionEls.forEach((el) => io.observe(el));
  stepEls.get(sections[0]?.id)?.classList.add("is-active");

  return {
    disconnect() {
      destroyed = true;
      io.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", layout);
      rail.removeEventListener("scroll", layout);
      cancelAnimationFrame(frame);
      svg.remove();
      root.querySelectorAll(".step-continue-row").forEach((el) => el.remove());
    }
  };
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
      <div class="next-grid reveal" style="margin-top:40px">
        <a class="next-link" href="#/gallery"><strong>Galleries</strong><span>Students, staff, campuses, batches and fest days.</span></a>
        <a class="next-link" href="#/groups"><strong>Group photos</strong><span>One photo, many stories — everyone approves their place.</span></a>
        <a class="next-link" href="#/staff-wall"><strong>Appreciation wall</strong><span>Notes of thanks for the people who made it possible.</span></a>
      </div>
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
    } else if (s) el.textContent = "The album is open — be the first memory.";
    else el.textContent = "The album opens soon.";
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
    ${configured ? "" : `<p class="banner"><strong>Server not connected.</strong> This preview needs <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in the Vercel Preview environment. For local development, put them in the root <code>.env</code> file. Never add the service-role key here.</p>`}
    <div class="form-layout">
      <aside class="step-rail" aria-label="Form sections">
        <span class="step-rail-title">YOUR PROGRESS</span>
        ${STUDENT_SECTIONS.map((s, i) => `<span class="step-item" data-step="${s.id}"><b>0${i + 1}</b>${s.label}</span>`).join("")}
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
<div class="field campus-field" data-field="campus">
              <span class="field-label">Choose your campus</span>
              <div class="campus-choice-grid" role="radiogroup" aria-label="Choose your campus">
                <label class="campus-choice-card campus-choice-card--1">
                  <input class="campus-choice-input" type="radio" name="campus" value="Benz Circle" />
                  <span class="campus-card-index">01 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">B</span>
                  <span class="campus-card-name">Benz Circle</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
                <label class="campus-choice-card campus-choice-card--2">
                  <input class="campus-choice-input" type="radio" name="campus" value="HT Line" />
                  <span class="campus-card-index">02 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">H</span>
                  <span class="campus-card-name">HT Line</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
                <label class="campus-choice-card campus-choice-card--3">
                  <input class="campus-choice-input" type="radio" name="campus" value="Novotel" />
                  <span class="campus-card-index">03 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">N</span>
                  <span class="campus-card-name">Novotel</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
                <label class="campus-choice-card campus-choice-card--4">
                  <input class="campus-choice-input" type="radio" name="campus" value="Edupugallu" />
                  <span class="campus-card-index">04 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">E</span>
                  <span class="campus-card-name">Edupugallu</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
              </div>
              <p class="error-text" data-error="campus"></p>
            </div>
          <div class="field" data-field="under_18">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="under_18" id="f-under18" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>I'm under 18</strong>
              <p>We don't need a parent's name or contact details. We'll ask you to confirm that any permission required for your participation has been obtained.</p></span>
            </label>
          </div>
          <div class="guardian-box" id="guardianBox" hidden>
            <h4>Permission confirmation</h4>
            <div class="field" data-field="minor_permission_confirmed">
              <label class="consent-item">
                <span class="switch"><input type="checkbox" name="minor_permission_confirmed" id="f-minor-permission" /><span class="switch-track"></span></span>
                <span class="consent-copy"><strong>Permission has been arranged</strong>
                <p>I confirm that any parent or guardian permission required for me to participate has been obtained.</p></span>
              </label>
              <p class="error-text" data-error="minor_permission_confirmed"></p>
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
          <div class="section-head"><span class="section-num">03</span><h2 class="section-title">The optional bit</h2></div>
          <p class="section-hint">Your Instagram is optional. It is only shown publicly when you separately allow social-media attribution.</p>
          <div class="field" data-field="instagram">
            <label class="field-label" for="f-instagram">Instagram <span>(optional)</span></label>
            <input class="input" id="f-instagram" name="instagram" maxlength="30" placeholder="@yourusername" />
            <p class="error-text" data-error="instagram"></p>
          </div>
        </section>
        <section class="form-section" id="sec-photo">
          <div class="section-head"><span class="section-num">04</span><h2 class="section-title">Your photo</h2></div>
          <p class="section-hint">Optional, but it's the part people remember. Photos stay private until the team reviews them.</p>
          <div id="pickerSlot"></div>
        </section>
        <section class="form-section" id="sec-consent">
          <div class="section-head"><span class="section-num">05</span><h2 class="section-title">Your permissions</h2></div>
          <p class="section-hint">Every choice is optional and off by default. You can change these later from My Memories.</p>
          <div class="consent-list">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_gallery" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Use my approved photo in fest galleries</strong><p>The team may include an approved photo in campus, batch and fest collections.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_common_gallery" id="f-common" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Show me in the Common Gallery</strong>
              <p>After photo approval, my photo, name, campus and batch may appear in the Common Gallery. Instagram is a separate choice below.</p>
              <p class="consent-note" id="commonNote">This is separate from social-media attribution.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_group" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Allow me to be linked in group photos</strong><p>Other participants may invite my participant ID to a group photo. It is shown to me for approval before it becomes part of my memories.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_social" id="f-social" disabled /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Allow Instagram attribution</strong>
              <p>The team may include my Instagram username when sharing approved fest photos publicly.</p>
              <p class="consent-note" id="socialNote">Add an Instagram username to enable this separate choice.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_directory" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>List me in the opt-in participant directory</strong><p>Name, campus and batch only — so batchmates can look you up.</p></span>
            </label>
          </div>
          <p class="privacy-strip">We do not collect participant contact numbers or guardian identity details. Private IDs and secret tokens are never displayed publicly.</p>
        </section>
        <section class="form-section" id="sec-review">
          <div class="section-head"><span class="section-num">06</span><h2 class="section-title">Review your details</h2></div>
          <p class="section-hint">Take one last look. Nothing is published just because you register.</p>
          <div id="reviewSummary" class="review-summary"></div>
          <div class="review-issued-note">
            <strong>Your official SAWA ID is issued after this review.</strong>
            <p>Once the server confirms your registration, the confirmation screen reveals your copyable participant ID, digital identity card and downloadable Memory Club certificate. No ID is invented or issued before your registration is saved.</p>
          </div>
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
  const h = formHelpers(root);
  wireCampusCards(root);
  const submitBtn = root.querySelector("#submitBtn");
  const submitLabel = root.querySelector("#submitLabel");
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
  const socialSwitch = root.querySelector("#f-social");
  const socialNote = root.querySelector("#socialNote");

  const picker = createPhotoPicker();
  root.querySelector("#pickerSlot").appendChild(picker.element);

  levelSel.addEventListener("change", () => {
    streamSel.value = "";
    cohortSel.innerHTML = `<option value="">Choose</option>`;
    cohortField.hidden = true;
    streamField.hidden = !levelSel.value;
  });
  streamSel.addEventListener("change", () => {
    const list = COHORTS[levelSel.value]?.[streamSel.value] || [];
    cohortSel.innerHTML = `<option value="">Choose your batch</option>` + list.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    cohortField.hidden = list.length === 0;
    if (!list.length) cohortSel.value = "";
  });
  under18.addEventListener("change", () => { guardianBox.hidden = !under18.checked; h.syncSwitches(); });

  function refreshConsents() {
    const has = igInput.value.trim().replace(/^@/, "").length > 0;
    commonSwitch.disabled = false;
    commonNote.textContent = "Common Gallery visibility does not require an Instagram link.";
    socialSwitch.disabled = !has;
    if (!has) socialSwitch.checked = false;
    socialNote.textContent = has
      ? "Your Instagram may be included with approved fest photos if you keep this enabled."
      : "Add an Instagram username to enable this separate choice.";
    h.syncSwitches();
  }
  igInput.addEventListener("input", refreshConsents);
  refreshConsents();

  function buildReview() {
    const d = new FormData(form);
    const category = [d.get("level"), d.get("stream"), d.get("cohort")].filter(Boolean).join(" · ");
    const rows = [
      ["Name", d.get("name") || "Not entered"],
      ["Campus", d.get("campus") || "Not selected"],
      ["Category / batch", category || "Not selected"],
      ["Instagram", d.get("instagram") ? "@" + String(d.get("instagram")).replace(/^@/, "") : "Not provided"],
      ["Photo", picker.getFile() ? "Selected — will be reviewed privately" : "Not added"],
      ["Fest gallery", d.get("consent_gallery") === "on" ? "Allowed" : "Off"],
      ["Common Gallery", d.get("consent_common_gallery") === "on" ? "Opted in (photo approval still required)" : "Off"],
      ["Group photos", d.get("consent_group") === "on" ? "Allowed" : "Off"],
      ["Instagram attribution", d.get("consent_social") === "on" ? "Allowed" : "Off"],
      ["Participant directory", d.get("consent_directory") === "on" ? "Opted in" : "Off"],
      ...(d.get("under_18") === "on" ? [["Under 18 permission", d.get("minor_permission_confirmed") === "on" ? "Confirmed" : "Not confirmed"]] : [])
    ];
    root.querySelector("#reviewSummary").innerHTML = rows.map(([label, value]) =>
      '<div class="review-summary-row"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>'
    ).join("");
  }
  form.addEventListener("input", buildReview);
  form.addEventListener("change", buildReview);
  buildReview();

  const io = railObserver(root, STUDENT_SECTIONS, (index) => {
    const d = new FormData(form);
    const errors = [];
    if (index === 0) {
      if (!String(d.get("name") || "").trim()) errors.push(["name", "Please tell us your name."]);
      if (!CAMPUSES.includes(String(d.get("campus") || ""))) errors.push(["campus", "Please choose your campus."]);
      if (d.get("under_18") === "on" && d.get("minor_permission_confirmed") !== "on") {
        errors.push(["minor_permission_confirmed", "Confirm that any permission required has been obtained."]);
      }
    } else if (index === 1) {
      const level = String(d.get("level") || "");
      const stream = String(d.get("stream") || "");
      const cohort = String(d.get("cohort") || "");
      const allowed = COHORTS[level]?.[stream] || [];
      if (!level) errors.push(["level", "Choose Junior, Senior or Long Term."]);
      if (!stream) errors.push(["stream", "Choose MPC or BiPC."]);
      if (!cohort || !allowed.includes(cohort)) errors.push(["cohort", "Choose the batch that matches your category and stream."]);
    } else if (index === 2) {
      const instagram = String(d.get("instagram") || "").replace(/^@/, "");
      if (instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) errors.push(["instagram", "Use only letters, numbers, dots and underscores."]);
    } else if (index === 4 && d.get("consent_social") === "on" && !String(d.get("instagram") || "").trim()) {
      errors.push(["instagram", "Add an Instagram username or turn off social-media attribution."]);
    }
    return errors;
  }, h);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    h.clearErrors();
    if (!configured) { h.formError.textContent = OFFLINE_MSG; return; }

    const d = new FormData(form);
    const under = d.get("under_18") === "on";
    const p = {
      name: String(d.get("name") || "").trim(),
      participant_type: "Student",
      campus: String(d.get("campus") || ""),
      level: orNull(d.get("level")),
      stream: orNull(d.get("stream")),
      cohort: orNull(d.get("cohort")),
      instagram: orNull(d.get("instagram")),
      consent_gallery: d.get("consent_gallery") === "on",
      consent_directory: d.get("consent_directory") === "on",
      consent_common_gallery: d.get("consent_common_gallery") === "on",
      consent_group: d.get("consent_group") === "on",
      consent_social: d.get("consent_social") === "on",
      under_18: under,
      minor_permission_confirmed: under ? d.get("minor_permission_confirmed") === "on" : false,
      website: String(d.get("website") || ""),
      form_seconds: Math.round((Date.now() - mountedAt) / 1000)
    };

    const errors = [];
    if (!p.name) errors.push(["name", "Please tell us your name."]);
    if (!CAMPUSES.includes(p.campus)) errors.push(["campus", "Please choose your campus."]);
    const allowed = COHORTS[p.level]?.[p.stream] || [];
    if (!p.level) errors.push(["level", "Choose Junior, Senior or Long Term."]);
    if (!p.stream) errors.push(["stream", "Choose MPC or BiPC."]);
    if (!p.cohort || !allowed.includes(p.cohort)) errors.push(["cohort", "Choose the batch that matches your category and stream."]);
    if (p.instagram && !/^[A-Za-z0-9._]+$/.test(p.instagram.replace(/^@/, ""))) errors.push(["instagram", "Use only letters, numbers, dots and underscores."]);
    if (p.consent_social && !p.instagram) errors.push(["instagram", "Add an Instagram username or turn off social-media attribution."]);
    if (under && !p.minor_permission_confirmed) errors.push(["minor_permission_confirmed", "Confirm that any required permission has been obtained."]);
    if (errors.length) {
      errors.forEach(([n, m]) => h.fieldError(n, m));
      h.formError.textContent = "A few things need fixing before we can seal this.";
      h.focusFirst(errors[0][0]);
      return;
    }

    buildReview();
    h.busy(submitBtn, submitLabel, true, "Saving your registration…", "Make this memory official");
    let result;
    try { result = await api.register(p); }
    catch (err) {
      h.busy(submitBtn, submitLabel, false, "", "Make this memory official");
      h.formError.textContent = err.message;
      toast(err.message, "error", 6000);
      return;
    }

    if (!result || result.success !== true || !CODE_RE.test(String(result.participant_code || "")) || !TOKEN_RE.test(String(result.manage_token || ""))) {
      h.busy(submitBtn, submitLabel, false, "", "Make this memory official");
      h.formError.textContent = "The server did not confirm a saved registration. Your participant ID has not been issued; please try again.";
      return;
    }
    saveSession(result.participant_code, result.manage_token);
    const file = picker.getFile();
    if (file) {
      picker.setBusy(true);
      h.busy(submitBtn, submitLabel, true, "Slipping your photo in…", "Make this memory official");
      try { await api.uploadPortrait({ code: result.participant_code, token: result.manage_token, file }); }
      catch (err) { toast(`Your registration is saved, but the photo didn't upload: ${err.message} Add it later from My Memories.`, "error", 8000); }
      picker.setBusy(false);
    }
    picker.destroy();
    io.disconnect();
    toast("You're in. Welcome to the club.", "success", 4000);
    navigate("/student/success");
  });

  initReveals(root);
  return () => { io.disconnect(); picker.destroy(); };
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

  root.innerHTML = `<div class="page"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Opening your memory pouch…</p></div></div>`;
  let alive = true;

  (async () => {
    let data;
    try { data = await api.manage({ ...session, action: "lookup" }); }
    catch (err) {
      if (!alive || !root.isConnected) return;
      root.innerHTML = `<div class="page"><div class="empty-state"><h2>We couldn't open your pouch</h2><p>${esc(err.message)}</p><a class="btn btn--primary" href="#/memories">Enter my pass manually</a></div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;

    const profile = data.profile;
    const portrait = data.portrait;
    let certificateData = null;
    try {
      const certificateResult = await api.manage({ ...session, action: "certificate" });
      certificateData = certificateResult?.certificate || null;
    } catch (certificateError) {
      console.warn("Certificate data is unavailable:", certificateError.message);
    }
    if (!alive || !root.isConnected) return;
    const statusHTML = !portrait
      ? "<strong>No photo yet.</strong> Add one any time from My Memories."
      : portrait.moderation_status === "pending"
        ? "<strong>Your photo is in review.</strong> The team checks every photo before it appears anywhere. You'll show up automatically once it's approved."
        : portrait.moderation_status === "approved"
          ? (profile.consents?.common_gallery
            ? "<strong>Your photo is approved and live</strong> in the Common Gallery. Instagram appears only if you separately allowed attribution."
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
      ${passPanelHTML({ code: profile.participant_code, heading: "Your memory pass", blurb: "Your participant ID is public — share it so friends can link you in group photos. The secret token is private: it's the only key to your photo, your permissions and your deletion request." })}
      <div id="certificateSlot"></div>
      <p class="status-note reveal">${statusHTML}</p>
      <div class="next-grid reveal">
        <a class="next-link" href="#/gallery"><strong>The Common Gallery</strong><span>See who else has joined across all four campuses.</span></a>
        <a class="next-link" href="#/groups"><strong>Group photos</strong><span>Link friends by their SAWA IDs and approve your place.</span></a>
        <a class="next-link" href="#/memories"><strong>My Memories</strong><span>Your photo, permissions and deletion controls.</span></a>
      </div>
      <div class="card-toggle" style="margin-top:30px"><button type="button" class="link-btn link-btn--danger" id="forget">Forget my pass on this device</button></div>
    </div></div>`;

    const certificateSlot = root.querySelector("#certificateSlot");
    if (certificateData) certificateSlot.appendChild(createCertificatePanel(certificateData));
    else certificateSlot.innerHTML = '<p class="status-note">Your registration is saved. Certificate details could not be loaded right now; open My Memories and try again later.</p>';

    const card = createIdentityCard({
      title: profile.identity?.title, message: profile.identity?.message,
      name: profile.name, campus: profile.campus, batch: profile.batch,
      code: profile.participant_code, photoUrl: portrait?.photo_url || null
    });
    root.querySelector("#cardStage").appendChild(card);
    const pouch = createPouch();
    root.querySelector("#pouchSlot").appendChild(pouch.element);

    const toggle = root.querySelector("#cardToggle");
    let stowed = false;
    playPouch({ card, pouch, onDone: () => { if (root.isConnected) { stowed = true; toggle.hidden = false; } } });
    toggle.addEventListener("click", () => {
      stowed = !stowed;
      if (stowed) { card.classList.add("is-stowed"); pouch.close(); pouch.seal(); toggle.textContent = "Take the card out again"; }
      else { pouch.unseal(); pouch.open(); card.classList.remove("is-stowed"); toggle.textContent = "Tuck the card back in"; }
    });

    wirePassPanel(root, {
      code: profile.participant_code, token: session.token,
      filename: `sawa-memory-pass-${profile.participant_code}.txt`,
      profileLines: [
        `Name:            ${profile.name}`,
        `Participant ID:  ${profile.participant_code}`,
        `Campus:          ${profile.campus}`,
        `Batch:           ${[profile.level, profile.stream, profile.batch].filter(Boolean).join(" · ")}`,
        `Identity:        ${profile.identity?.title || ""}`
      ]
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

/* ---------- PAGE: FACULTY REGISTER ---------- */
function renderFacultyRegister(root) {
  const mountedAt = Date.now();
  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">FACULTY &amp; STAFF</p>
      <h1 class="page-title tracking-in">The people behind the pages.</h1>
      <p class="page-sub reveal">A quieter register, kept with care. Your details are recorded so students can thank you — nothing more is asked of you than you wish to give.</p>
    </div>
    ${configured ? "" : `<p class="banner"><strong>Server not connected.</strong> This preview needs <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in the Vercel Preview environment. For local development, put them in the root <code>.env</code> file. Never add the service-role key here.</p>`}
    <div class="dossier">
      <aside class="dossier-aside reveal">
        ${ART.crest}
        <p class="eyebrow">SAWA 2K26</p>
        <h2 class="dossier-title">In recognition of the people who made it possible.</h2>
        <p>The Memory Club is built from student memories, but every one of them happened inside a place you kept running.</p>
        <ul class="dossier-list">
          <li>Your name, role and campus join the staff record.</li>
          <li>Students may write you a note of thanks — each one is reviewed before it appears.</li>
          <li>A portrait is optional, and published only with your permission.</li>
          <li>You may withdraw any permission, or ask for your record to be erased, at any time.</li>
        </ul>
        <p class="dossier-years">${BRAND.years}</p>
      </aside>

      <form class="dossier-form" id="form" novalidate>
        <input class="honeypot" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />
        <nav class="step-rail step-rail--faculty" aria-label="Faculty registration sections">
          <span class="step-rail-title">YOUR PROGRESS</span>
          ${FACULTY_SECTIONS.map((step, index) => `<span class="step-item" data-step="${step.id}"><b>0${index + 1}</b>${step.label}</span>`).join("")}
        </nav>

        <section class="form-section" id="sec-details">
          <div class="section-head"><span class="section-num">I</span><h2 class="section-title">Your details</h2></div>
          <p class="section-hint">Name, campus and role are required. Everything else is at your discretion.</p>
          <div class="field" data-field="name">
            <label class="field-label" for="s-name">Full name</label>
            <input class="input" id="s-name" name="name" maxlength="80" autocomplete="name" placeholder="As you would like it recorded" />
            <p class="error-text" data-error="name"></p>
          </div>
          <div class="field-row">
<div class="field campus-field" data-field="campus">
              <span class="field-label">Choose your campus</span>
              <div class="campus-choice-grid" role="radiogroup" aria-label="Choose your campus">
                <label class="campus-choice-card campus-choice-card--1">
                  <input class="campus-choice-input" type="radio" name="campus" value="Benz Circle" />
                  <span class="campus-card-index">01 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">B</span>
                  <span class="campus-card-name">Benz Circle</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
                <label class="campus-choice-card campus-choice-card--2">
                  <input class="campus-choice-input" type="radio" name="campus" value="HT Line" />
                  <span class="campus-card-index">02 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">H</span>
                  <span class="campus-card-name">HT Line</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
                <label class="campus-choice-card campus-choice-card--3">
                  <input class="campus-choice-input" type="radio" name="campus" value="Novotel" />
                  <span class="campus-card-index">03 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">N</span>
                  <span class="campus-card-name">Novotel</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
                <label class="campus-choice-card campus-choice-card--4">
                  <input class="campus-choice-input" type="radio" name="campus" value="Edupugallu" />
                  <span class="campus-card-index">04 / CAMPUS</span><span class="campus-card-symbol" aria-hidden="true">E</span>
                  <span class="campus-card-name">Edupugallu</span><span class="campus-card-note">Your chapter starts here</span><span class="campus-card-check" aria-hidden="true">✓</span>
                </label>
              </div>
              <p class="error-text" data-error="campus"></p>
            </div>
            <div class="field" data-field="role">
              <label class="field-label" for="s-role">Role</label>
              <select class="select" id="s-role" name="role">${opts(STAFF_ROLES, "Select role")}</select>
              <p class="error-text" data-error="role"></p>
            </div>
          </div>
          <div class="field" data-field="department">
            <label class="field-label" for="s-dept">Department or subject <span>(optional)</span></label>
            <input class="input" id="s-dept" name="department" maxlength="80" placeholder="e.g. Physics, Examination Cell, Front Office" />
            <p class="error-text" data-error="department"></p>
          </div>
        </section>

        <section class="form-section" id="sec-contact">
          <div class="section-head"><span class="section-num">II</span><h2 class="section-title">Optional profile</h2></div>
          <p class="section-hint">Instagram is optional and only displayed where you separately permit attribution.</p>
          <div class="field" data-field="instagram">
            <label class="field-label" for="s-ig">Instagram <span>(optional)</span></label>
            <input class="input" id="s-ig" name="instagram" maxlength="30" placeholder="@yourusername" />
            <p class="error-text" data-error="instagram"></p>
          </div>
        </section>

        <section class="form-section" id="sec-portrait">
          <div class="section-head"><span class="section-num">III</span><h2 class="section-title">Portrait</h2></div>
          <p class="section-hint">Optional. Reviewed by the team before it appears in the staff gallery.</p>
          <div id="pickerSlot"></div>
        </section>

        <section class="form-section" id="sec-visibility">
          <div class="section-head"><span class="section-num">V</span><h2 class="section-title">Visibility</h2></div>
          <p class="section-hint">All choices are off by default. You may change them later from My Memories.</p>
          <div class="consent-list">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_directory" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Allow students to find me on the appreciation wall</strong><p>Shows your name, role and campus. Notes are moderated before publication.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_gallery" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Use my approved photograph in staff and team galleries</strong><p>Approved photographs may appear in staff team collections and campus galleries.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_common_gallery" id="s-common" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Include me in the public staff gallery</strong><p>After photo approval, my photo, name, role and campus may appear in the staff gallery. Instagram is separate.</p><p class="consent-note" id="commonNote">This is separate from social-media attribution.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_group" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Allow me to be linked in group photographs</strong><p>Other participants may invite your participant ID to a group photo, which you can approve or decline.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_social" id="s-social" disabled /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Allow Instagram attribution</strong><p>The team may include your Instagram username with approved fest photographs.</p><p class="consent-note" id="socialNote">Add an Instagram username to enable this separate choice.</p></span>
            </label>
          </div>
          <p class="privacy-strip">We do not collect staff contact numbers. Private IDs and secret tokens are never displayed publicly.</p>
        </section>
        <section class="form-section" id="sec-review">
          <div class="section-head"><span class="section-num">VI</span><h2 class="section-title">Review your details</h2></div>
          <p class="section-hint">Please check your record before sending it to the club.</p>
          <div id="reviewSummary" class="review-summary"></div>
          <div class="review-issued-note">
            <strong>Your official SAWA ID and appreciation certificate follow this review.</strong>
            <p>Once the server confirms your staff record, the confirmation screen reveals your copyable participant ID and downloadable certificate. Your ID is issued only after the record is saved.</p>
          </div>
        </section>
        <div class="submit-bar">
          <p class="form-error" id="formError" role="alert"></p>
          <button class="btn-submit" type="submit" id="submitBtn" ${configured ? "" : "disabled"}><span id="submitLabel">Record my place in the club</span></button>
          <p class="submit-note">Thank you for the part you played in all of this.</p>
        </div>
      </form>
    </div>
  </div>`;

  const form = root.querySelector("#form");
  const h = formHelpers(root);
  wireCampusCards(root);
  const submitBtn = root.querySelector("#submitBtn");
  const submitLabel = root.querySelector("#submitLabel");
  const igInput = root.querySelector("#s-ig");
  const commonSwitch = root.querySelector("#s-common");
  const commonNote = root.querySelector("#commonNote");
  const socialSwitch = root.querySelector("#s-social");
  const socialNote = root.querySelector("#socialNote");

  const journey = railObserver(root, FACULTY_SECTIONS, (index) => {
    const d = new FormData(form);
    const errors = [];
    if (index === 0) {
      if (!String(d.get("name") || "").trim()) errors.push(["name", "Please enter your name."]);
      if (!CAMPUSES.includes(String(d.get("campus") || ""))) errors.push(["campus", "Please choose your campus."]);
      if (!STAFF_ROLES.includes(String(d.get("role") || ""))) errors.push(["role", "Please choose your role."]);
    } else if (index === 1) {
      const instagram = String(d.get("instagram") || "").replace(/^@/, "");
      if (instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) errors.push(["instagram", "Use only letters, numbers, dots and underscores."]);
    } else if (index === 3 && d.get("consent_social") === "on" && !String(d.get("instagram") || "").trim()) {
      errors.push(["instagram", "Add an Instagram username or turn off Instagram attribution."]);
    }
    return errors;
  }, h);

  const picker = createPhotoPicker({ variant: "faculty" });
  root.querySelector("#pickerSlot").appendChild(picker.element);

  function refreshConsents() {
    const has = igInput.value.trim().replace(/^@/, "").length > 0;
    commonSwitch.disabled = false;
    commonNote.textContent = "Staff gallery visibility does not require an Instagram link.";
    socialSwitch.disabled = !has;
    if (!has) socialSwitch.checked = false;
    socialNote.textContent = has
      ? "Your Instagram may be included with approved staff photographs if you keep this enabled."
      : "Add an Instagram username to enable this separate choice.";
    h.syncSwitches();
  }
  igInput.addEventListener("input", refreshConsents);
  refreshConsents();

  function buildReview() {
    const d = new FormData(form);
    const rows = [
      ["Name", d.get("name") || "Not entered"],
      ["Campus", d.get("campus") || "Not selected"],
      ["Role", d.get("role") || "Not selected"],
      ["Department", d.get("department") || "Not provided"],
      ["Instagram", d.get("instagram") ? "@" + String(d.get("instagram")).replace(/^@/, "") : "Not provided"],
      ["Portrait", picker.getFile() ? "Selected — will be reviewed privately" : "Not added"],
      ["Appreciation wall", d.get("consent_directory") === "on" ? "Opted in" : "Off"],
      ["Staff galleries", d.get("consent_gallery") === "on" ? "Allowed" : "Off"],
      ["Public staff gallery", d.get("consent_common_gallery") === "on" ? "Opted in (photo approval still required)" : "Off"],
      ["Group photographs", d.get("consent_group") === "on" ? "Allowed" : "Off"],
      ["Instagram attribution", d.get("consent_social") === "on" ? "Allowed" : "Off"]
    ];
    root.querySelector("#reviewSummary").innerHTML = rows.map(([label, value]) =>
      '<div class="review-summary-row"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>'
    ).join("");
  }
  form.addEventListener("input", buildReview);
  form.addEventListener("change", buildReview);
  buildReview();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    h.clearErrors();
    if (!configured) { h.formError.textContent = OFFLINE_MSG; return; }

    const d = new FormData(form);
    const p = {
      name: String(d.get("name") || "").trim(),
      participant_type: "Staff",
      campus: String(d.get("campus") || ""),
      role: orNull(d.get("role")),
      department: orNull(d.get("department")),
      instagram: orNull(d.get("instagram")),
      consent_gallery: d.get("consent_gallery") === "on",
      consent_directory: d.get("consent_directory") === "on",
      consent_common_gallery: d.get("consent_common_gallery") === "on",
      consent_group: d.get("consent_group") === "on",
      consent_social: d.get("consent_social") === "on",
      website: String(d.get("website") || ""),
      form_seconds: Math.round((Date.now() - mountedAt) / 1000)
    };

    const errors = [];
    if (!p.name) errors.push(["name", "Please enter your name."]);
    if (!CAMPUSES.includes(p.campus)) errors.push(["campus", "Please select your campus."]);
    if (!p.role || !STAFF_ROLES.includes(p.role)) errors.push(["role", "Please select a valid staff role."]);
    if (p.instagram && !/^[A-Za-z0-9._]+$/.test(p.instagram.replace(/^@/, ""))) errors.push(["instagram", "Use only letters, numbers, dots and underscores."]);
    if (p.consent_social && !p.instagram) errors.push(["instagram", "Add an Instagram username or turn off social-media attribution."]);
    if (errors.length) {
      errors.forEach(([n, m]) => h.fieldError(n, m));
      h.formError.textContent = "Please review the highlighted fields.";
      h.focusFirst(errors[0][0]);
      return;
    }

    buildReview();
    h.busy(submitBtn, submitLabel, true, "Saving your record…", "Record my place in the club");
    let result;
    try { result = await api.register(p); }
    catch (err) {
      h.busy(submitBtn, submitLabel, false, "", "Record my place in the club");
      h.formError.textContent = err.message;
      toast(err.message, "error", 6000);
      return;
    }

    if (!result || result.success !== true || !CODE_RE.test(String(result.participant_code || "")) || !TOKEN_RE.test(String(result.manage_token || ""))) {
      h.busy(submitBtn, submitLabel, false, "", "Record my place in the club");
      h.formError.textContent = "The server did not confirm a saved record. Your participant ID has not been issued; please try again.";
      return;
    }
    saveSession(result.participant_code, result.manage_token);
    const file = picker.getFile();
    if (file) {
      picker.setBusy(true);
      h.busy(submitBtn, submitLabel, true, "Sending your portrait…", "Record my place in the club");
      try { await api.uploadPortrait({ code: result.participant_code, token: result.manage_token, file }); }
      catch (err) { toast(`Your record is saved, but the portrait didn't upload: ${err.message}`, "error", 8000); }
      picker.setBusy(false);
    }
    picker.destroy();
    toast("Thank you. Your place in the club is recorded.", "success", 4500);
    navigate("/faculty/success");
  });

  initReveals(root);
  return () => { journey.disconnect(); picker.destroy(); };
}

/* ---------- PAGE: FACULTY SUCCESS ---------- */
function renderFacultySuccess(root) {
  const session = loadSession();
  if (!session) {
    root.innerHTML = `<div class="page"><div class="empty-state"><h2>Nothing recorded in this tab</h2><p>This page opens right after staff registration.</p><a class="btn btn--primary" href="#/faculty">Faculty &amp; staff registration</a></div></div>`;
    return;
  }
  root.innerHTML = `<div class="page"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Preparing your recognition…</p></div></div>`;
  let alive = true;

  (async () => {
    let data;
    try { data = await api.manage({ ...session, action: "lookup" }); }
    catch (err) {
      if (!alive || !root.isConnected) return;
      root.innerHTML = `<div class="page"><div class="empty-state"><h2>We couldn't load your record</h2><p>${esc(err.message)}</p><a class="btn btn--primary" href="#/memories">Enter my pass manually</a></div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;
    const p = data.profile;
    const portrait = data.portrait;
    let certificateData = null;
    try {
      const certificateResult = await api.manage({ ...session, action: "certificate" });
      certificateData = certificateResult?.certificate || null;
    } catch (certificateError) {
      console.warn("Certificate data is unavailable:", certificateError.message);
    }
    if (!alive || !root.isConnected) return;

    root.innerHTML = `
    <div class="page"><div class="success-body">
      <div class="page-head">
        <p class="eyebrow reveal">RECORDED WITH THANKS</p>
        <h1 class="page-title reveal">Your place is kept.</h1>
        <p class="page-sub reveal">Students may now address notes of thanks to you on the appreciation wall. Every note is reviewed before it appears.</p>
      </div>
      <div id="certSlot"></div>
      ${passPanelHTML({ code: p.participant_code, heading: "Your record credentials", blurb: "The participant ID identifies your record. The secret token is private — it is the only way to change your permissions, replace your portrait, or request erasure." })}
      <p class="status-note reveal">${portrait
        ? portrait.moderation_status === "approved"
          ? "<strong>Your portrait is approved.</strong> It appears in the staff gallery only where you have given permission."
          : portrait.moderation_status === "pending"
            ? "<strong>Your portrait is awaiting review.</strong> Nothing is published until the team approves it."
            : `<strong>Your portrait wasn't approved.</strong> ${esc(portrait.rejection_reason || "You may submit a different photograph from My Memories.")}`
        : "<strong>No portrait on file.</strong> You can add one at any time from My Memories."}</p>
      <div class="next-grid reveal">
        <a class="next-link" href="#/staff-wall"><strong>Appreciation wall</strong><span>See the notes students have left for colleagues.</span></a>
        <a class="next-link" href="#/gallery"><strong>Staff gallery</strong><span>Portraits and team photographs.</span></a>
        <a class="next-link" href="#/memories"><strong>My record</strong><span>Permissions, portrait and erasure controls.</span></a>
      </div>
      <div class="card-toggle" style="margin-top:30px"><button type="button" class="link-btn link-btn--danger" id="forget">Forget my credentials on this device</button></div>
    </div></div>`;

    const certSlot = root.querySelector("#certSlot");
    if (certificateData) certSlot.appendChild(createCertificatePanel(certificateData));
    else certSlot.innerHTML = '<p class="status-note">Your staff record is saved. Certificate details could not be loaded right now; open My Memories and try again later.</p>';

    wirePassPanel(root, {
      code: p.participant_code, token: session.token,
      filename: `sawa-staff-pass-${p.participant_code}.txt`,
      profileLines: [
        `Name:            ${p.name}`,
        `Participant ID:  ${p.participant_code}`,
        `Role:            ${p.role || ""}`,
        `Department:      ${p.department || ""}`,
        `Campus:          ${p.campus}`
      ]
    });

    root.querySelector("#forget").addEventListener("click", () => {
      clearSession();
      toast("Credentials cleared from this tab.", "info", 4000);
      setTimeout(() => navigate("/"), 900);
    });
    initReveals(root);
  })();

  return () => { alive = false; };
}

/* ---------- PAGE: GALLERIES ---------- */
const GALLERY_TABS = [
  { key: "common", label: "Students" },
  { key: "staff", label: "Faculty & Staff" },
  { key: "campus", label: "Campus" },
  { key: "batch", label: "Batch" },
  { key: "fest_photos", label: "Fest Photos" },
  { key: "fest_videos", label: "Fest Videos" },
  { key: "staff_team", label: "Staff Teams" }
];

function renderGallery(root) {
  let tab = "common";
  let campus = "";
  let batch = "";
  let offset = 0;
  let shownCount = 0;
  let loading = false;
  let alive = true;

  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">THE GALLERIES</p>
      <h1 class="page-title reveal">A thousand faces, <em>one wall.</em></h1>
      <p class="page-sub reveal">Everyone here chose to be seen. Only approved photographs and explicit permissions appear — no phone numbers, no private details, ever.</p>
    </div>
    <div class="tab-bar" id="tabs">
      ${GALLERY_TABS.map((t) => `<button class="chip${t.key === "common" ? " is-active" : ""}" data-tab="${t.key}">${t.label}</button>`).join("")}
    </div>
    <div class="filter-bar" id="filters"></div>
    <p class="gallery-count" id="count"></p>
    <div id="grid"></div>
    <div class="load-more"><button class="btn btn--primary" id="more" hidden>Load more</button></div>
    <div id="stateSlot"></div>
  </div>`;

  const grid = root.querySelector("#grid");
  const filters = root.querySelector("#filters");
  const moreBtn = root.querySelector("#more");
  const stateSlot = root.querySelector("#stateSlot");
  const countEl = root.querySelector("#count");

  const isPeople = () => tab === "common" || tab === "staff";

  function renderFilters() {
    const needsCampus = tab === "campus";
    const needsBatch = tab === "batch";
    filters.innerHTML = `
      ${needsBatch ? "" : `<select class="select" id="campusSel">${opts(CAMPUSES, needsCampus ? "Choose a campus" : "All campuses")}</select>`}
      ${needsBatch ? `<select class="select" id="batchSel">${opts(ALL_BATCHES, "Choose a batch")}</select>` : ""}`;
    const cs = filters.querySelector("#campusSel");
    if (cs) {
      cs.value = campus;
      cs.addEventListener("change", () => { campus = cs.value; load(true); });
    }
    const bs = filters.querySelector("#batchSel");
    if (bs) {
      bs.value = batch;
      bs.addEventListener("change", () => { batch = bs.value; load(true); });
    }
  }

  function personTile(item) {
    const meta = [item.campus, item.batch || item.role].filter(Boolean).map(esc).join(" · ");
    return `
      <figure class="tile" data-gallery-item="${esc(item.media_id)}">
        <span class="tile-tape" aria-hidden="true"></span>
        <div class="tile-photo"><img src="${esc(item.photo_url)}" alt="${esc(item.name)}" loading="lazy" decoding="async" /></div>
        <figcaption>
          <p class="tile-name">${esc(item.name)}</p>
          <p class="tile-meta">${meta}</p>
${item.instagram && item.instagram_url ? `<a class="tile-ig" href="${esc(item.instagram_url)}" target="_blank" rel="noopener noreferrer">${ART.ig}@${esc(item.instagram)}</a>` : ""}
          <div class="gallery-actions"><button class="link-btn" type="button" data-gallery-report-toggle>Report</button></div>
          <div class="gallery-report-form" data-gallery-report-form hidden>
            <label class="field-label" for="report-${esc(item.media_id)}">Why are you reporting this?</label>
            <select class="select" id="report-${esc(item.media_id)}" data-gallery-report-reason>
              <option value="">Choose a reason</option>
              <option value="inappropriate">Inappropriate content</option>
              <option value="not_me">I am shown and did not agree</option>
              <option value="no_consent">It appears without permission</option>
              <option value="spam">Spam</option>
              <option value="other">Something else</option>
            </select>
            <textarea class="textarea" data-gallery-report-details maxlength="500" rows="2" placeholder="Optional details"></textarea>
            <div class="pass-actions">
              <button class="btn btn--danger btn--sm" type="button" data-gallery-report-send>Send report</button>
              <button class="btn btn--sm" type="button" data-gallery-report-cancel>Cancel</button>
            </div>
          </div>
        </figcaption>
      </figure>`;
  }

  function mediaTile(item) {
    const meta = [item.campus, item.batch, fmtDate(item.created_at)].filter(Boolean).map(esc).join(" · ");
    const frame = item.media_type === "video"
      ? `<video src="${esc(item.media_url)}" controls preload="metadata" playsinline></video>`
      : `<img src="${esc(item.media_url)}" alt="${esc(item.caption || "Fest photograph")}" loading="lazy" decoding="async" />`;
    return `
      <figure class="media-tile" data-gallery-item="${esc(item.media_id)}">
        <div class="media-frame">${frame}</div>
        <figcaption class="media-cap">
          ${item.caption ? `<p>${esc(item.caption)}</p>` : ""}
          <span>${meta}</span>
          <div class="gallery-actions">
            <button class="btn btn--sm gallery-like${item.liked ? " is-liked" : ""}" type="button" data-gallery-like aria-pressed="${item.liked ? "true" : "false"}">${item.liked ? "♥ Liked" : "♡ Like"} · ${Number(item.like_count || 0)}</button>
            <button class="link-btn" type="button" data-gallery-report-toggle>Report</button>
          </div>
          <div class="gallery-report-form" data-gallery-report-form hidden>
            <label class="field-label" for="report-${esc(item.media_id)}">Why are you reporting this?</label>
            <select class="select" id="report-${esc(item.media_id)}" data-gallery-report-reason>
              <option value="">Choose a reason</option>
              <option value="inappropriate">Inappropriate content</option>
              <option value="not_me">I am shown and did not agree</option>
              <option value="no_consent">It appears without permission</option>
              <option value="spam">Spam</option>
              <option value="other">Something else</option>
            </select>
            <textarea class="textarea" data-gallery-report-details maxlength="500" rows="2" placeholder="Optional details"></textarea>
            <div class="pass-actions">
              <button class="btn btn--danger btn--sm" type="button" data-gallery-report-send>Send report</button>
              <button class="btn btn--sm" type="button" data-gallery-report-cancel>Cancel</button>
            </div>
          </div>
        </figcaption>
      </figure>`;
  }

  async function load(reset) {
    if (loading) return;
    if (tab === "campus" && !campus) {
      grid.innerHTML = ""; grid.className = ""; countEl.textContent = ""; moreBtn.hidden = true;
      stateSlot.innerHTML = `<div class="empty-state empty-state--inline"><h2>Choose a campus</h2><p>Pick one of the four campuses above to open its gallery.</p></div>`;
      return;
    }
    if (tab === "batch" && !batch) {
      grid.innerHTML = ""; grid.className = ""; countEl.textContent = ""; moreBtn.hidden = true;
      stateSlot.innerHTML = `<div class="empty-state empty-state--inline"><h2>Choose a batch</h2><p>Select a batch above to see photographs tagged to it.</p></div>`;
      return;
    }

    loading = true;
    moreBtn.hidden = true;
    stateSlot.innerHTML = "";
    if (reset) {
      offset = 0;
      shownCount = 0;
      grid.className = isPeople() ? "scrapbook" : "media-grid";
      grid.innerHTML = Array.from({ length: 6 }, (_, i) =>
        isPeople()
          ? `<div class="skeleton" style="height:${[300, 360, 280, 340][i % 4]}px"></div>`
          : `<div class="skeleton" style="height:260px;margin:0"></div>`).join("");
    } else moreBtn.textContent = "Loading…";

    try {
      const params = { type: tab, limit: 24, offset };
      if (campus && tab !== "batch") params.campus = campus;
      if (tab === "batch") params.cohort = batch;
      const data = await api.gallery(params);
      if (!alive || !root.isConnected) return;
      const items = data.items || [];
      if (reset) grid.innerHTML = "";

      if (items.length) {
        const wrap = document.createElement("div");
        wrap.innerHTML = items.map(isPeople() ? personTile : mediaTile).join("");
        Array.from(wrap.children).forEach((n) => grid.appendChild(n));
        wireImages(grid);
        shownCount += items.length;
      }

      const nextOffset = Number(data.next_offset);
      offset = Number.isFinite(nextOffset) && nextOffset >= 0
        ? nextOffset
        : offset + items.length;
      const exhausted = typeof data.has_more === "boolean"
        ? !data.has_more
        : items.length < 24;
      countEl.textContent = shownCount > 0
        ? `${shownCount} ${shownCount === 1 ? "entry" : "entries"} shown`
        : "";

      if (shownCount === 0 && exhausted) {
        const label = GALLERY_TABS.find((t) => t.key === tab)?.label || "gallery";
        grid.innerHTML = "";
        stateSlot.innerHTML = `<div class="empty-state empty-state--inline">
          <h2>Nothing here yet</h2>
          <p>${esc(label)} fills up as people register, opt in and have their photographs approved. Check back soon.</p>
          <a class="btn btn--primary" href="#/student">Join the club</a>
        </div>`;
      } else if (!exhausted) {
        if (shownCount === 0) {
          stateSlot.innerHTML = '<p class="field-help">Checking further approved uploads. Some private submissions are hidden until their owners opt in.</p>';
        }
        moreBtn.hidden = false;
        moreBtn.textContent = shownCount === 0 ? "Check more" : "Load more";
      }
    } catch (err) {
      if (!alive || !root.isConnected) return;
      grid.innerHTML = "";
      stateSlot.innerHTML = `<div class="empty-state empty-state--inline"><h2>This gallery couldn't open</h2><p>${esc(err.message)}</p><button class="btn btn--primary" id="retry">Try again</button></div>`;
      stateSlot.querySelector("#retry")?.addEventListener("click", () => load(true));
    } finally { loading = false; }
  }

  root.querySelector("#tabs").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-tab]");
    if (!chip || loading) return;
    root.querySelectorAll("[data-tab]").forEach((c) => c.classList.remove("is-active"));
    chip.classList.add("is-active");
    tab = chip.dataset.tab;
    renderFilters();
    load(true);
  });

  grid.addEventListener("click", async (event) => {
    const card = event.target.closest("[data-gallery-item]");
    if (!card) return;
    const mediaId = card.dataset.galleryItem;
    const likeButton = event.target.closest("[data-gallery-like]");
    const reportToggle = event.target.closest("[data-gallery-report-toggle]");
    const reportCancel = event.target.closest("[data-gallery-report-cancel]");
    const reportSend = event.target.closest("[data-gallery-report-send]");

    if (likeButton) {
      const wasLiked = likeButton.getAttribute("aria-pressed") === "true";
      likeButton.disabled = true;
      try {
        const result = await api.galleryAction({ action: wasLiked ? "unlike" : "like", mediaId });
        likeButton.setAttribute("aria-pressed", result.liked ? "true" : "false");
        likeButton.classList.toggle("is-liked", Boolean(result.liked));
        likeButton.textContent = `${result.liked ? "♥ Liked" : "♡ Like"} · ${Number(result.like_count || 0)}`;
      } catch (err) {
        toast(err.message, "error", 4500);
      } finally {
        likeButton.disabled = false;
      }
      return;
    }

    const reportForm = card.querySelector("[data-gallery-report-form]");
    if (reportToggle) {
      reportForm.hidden = !reportForm.hidden;
      return;
    }
    if (reportCancel) {
      reportForm.hidden = true;
      reportForm.querySelector("[data-gallery-report-reason]").value = "";
      reportForm.querySelector("[data-gallery-report-details]").value = "";
      return;
    }
    if (reportSend) {
      const reason = reportForm.querySelector("[data-gallery-report-reason]").value;
      const details = reportForm.querySelector("[data-gallery-report-details]").value.trim();
      if (!reason) {
        toast("Choose a reason before sending your report.", "error", 3500);
        return;
      }
      reportSend.disabled = true;
      reportSend.textContent = "Sending…";
      try {
        await api.galleryAction({ action: "report", mediaId, reason, details });
        reportForm.hidden = true;
        reportForm.innerHTML = '<p class="field-help" role="status">Thank you. The team will review this report.</p>';
        toast("Your report was sent to the moderation team.", "success", 3500);
      } catch (err) {
        reportSend.disabled = false;
        reportSend.textContent = "Send report";
        toast(err.message, "error", 5000);
      }
    }
  });

  moreBtn.addEventListener("click", () => load(false));
  renderFilters();
  load(true);
  initReveals(root);
  return () => { alive = false; };
}

/* ---------- PAGE: STAFF WALL ---------- */
function renderStaffWall(root) {
  let alive = true;
  let directory = [];
  let filterId = "";

  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">THE APPRECIATION WALL</p>
      <h1 class="page-title tracking-in">For the people who made it possible.</h1>
      <p class="page-sub reveal">Notes of thanks from students to teachers and staff. Every note is read by the team before it appears here.</p>
    </div>

    <section class="panel reveal" style="margin-top:0">
      <h3>Write a note</h3>
      <p>Keep it kind and specific — the small things are the ones people remember. Your name is shown with the note.</p>
      <form id="noteForm" novalidate>
        <div class="field-row">
          <div class="field" data-field="author_name">
            <label class="field-label" for="n-author">Your name</label>
            <input class="input" id="n-author" name="author_name" maxlength="80" placeholder="Who is this from?" />
            <p class="error-text" data-error="author_name"></p>
          </div>
          <div class="field" data-field="staff_directory_id">
            <label class="field-label" for="n-staff">For</label>
            <select class="select" id="n-staff" name="staff_directory_id"><option value="">Loading staff…</option></select>
            <p class="error-text" data-error="staff_directory_id"></p>
          </div>
        </div>
        <div class="field" data-field="message">
          <label class="field-label" for="n-msg">Your note</label>
          <textarea class="textarea" id="n-msg" name="message" maxlength="500" placeholder="Thank you for…"></textarea>
          <p class="field-help"><span id="charCount">0</span> / 500</p>
          <p class="error-text" data-error="message"></p>
        </div>
        <p class="form-error" id="noteError" role="alert"></p>
        <button class="btn btn--soft" type="submit" id="noteBtn">Send for review</button>
      </form>
    </section>

    <section id="directorySection">
      <div class="section-head" style="margin-top:44px"><span class="section-num">I</span><h2 class="section-title">The people</h2></div>
      <p class="section-hint">Staff who chose to be findable here. Select a name to read only their notes.</p>
      <div class="filter-bar" style="justify-content:flex-start">
        <button class="chip is-active" data-filter="">All notes</button>
        <span id="filterName" style="font-size:12.5px;color:var(--ink-soft)"></span>
      </div>
      <div id="plates"><div class="loading-state" style="margin:20px auto"><span class="spinner spinner--dark"></span><p>Loading the staff directory…</p></div></div>
    </section>

    <section id="notesSection">
      <div class="section-head" style="margin-top:44px"><span class="section-num">II</span><h2 class="section-title">The wall</h2></div>
      <p class="section-hint">Approved notes, newest first.</p>
      <div id="notes"></div>
    </section>

    <section id="staffGallerySection">
      <div class="section-head" style="margin-top:44px"><span class="section-num">III</span><h2 class="section-title">Staff gallery</h2></div>
      <p class="section-hint">Portraits and team photographs, published with permission.</p>
      <div id="staffGallery"></div>
    </section>
  </div>`;

  const plates = root.querySelector("#plates");
  const notes = root.querySelector("#notes");
  const staffGallery = root.querySelector("#staffGallery");
  const staffSel = root.querySelector("#n-staff");
  const noteForm = root.querySelector("#noteForm");
  const noteBtn = root.querySelector("#noteBtn");
  const noteError = root.querySelector("#noteError");
  const msgInput = root.querySelector("#n-msg");
  const charCount = root.querySelector("#charCount");
  const filterName = root.querySelector("#filterName");

  msgInput.addEventListener("input", () => { charCount.textContent = String(msgInput.value.length); });

  async function loadDirectory() {
    try {
      const data = await api.staffWall({ action: "staff_directory" });
      if (!alive || !root.isConnected) return;
      directory = data.items || [];
      staffSel.innerHTML = `<option value="">Choose a staff member</option>` +
        directory.map((s) => `<option value="${esc(s.directory_id)}">${esc(s.name)} — ${esc(s.role)} · ${esc(s.campus)}</option>`).join("");
      if (!directory.length) {
        plates.innerHTML = `<div class="empty-state empty-state--inline"><h2>No one listed yet</h2><p>Staff appear here once they register and switch on “Allow students to find me on the appreciation wall”.</p><a class="btn btn--primary" href="#/faculty">Faculty &amp; staff registration</a></div>`;
        staffSel.innerHTML = `<option value="">No staff available yet</option>`;
        noteBtn.disabled = true;
        return;
      }
      plates.innerHTML = `<div class="plate-grid">${directory.map((s) => `
        <article class="plate">
          <strong>${esc(s.name)}</strong>
          <span>${esc(s.role)}</span>
          <span>${esc(s.campus)}</span>
          <button class="btn btn--sm" data-plate="${esc(s.directory_id)}">Read their notes</button>
        </article>`).join("")}</div>`;
    } catch (err) {
      if (!alive || !root.isConnected) return;
      plates.innerHTML = `<div class="empty-state empty-state--inline"><h2>Directory unavailable</h2><p>${esc(err.message)}</p></div>`;
      noteBtn.disabled = true;
    }
  }

  async function loadNotes() {
    notes.innerHTML = `<div class="loading-state" style="margin:20px auto"><span class="spinner spinner--dark"></span><p>Reading the wall…</p></div>`;
    try {
      const data = await api.staffWall({ action: "list", staff_directory_id: filterId || undefined, limit: 40 });
      if (!alive || !root.isConnected) return;
      const items = data.items || [];
      if (!items.length) {
        notes.innerHTML = `<div class="empty-state empty-state--inline"><h2>The wall is waiting</h2><p>${filterId ? "No approved notes for this person yet." : "No approved notes yet."} Be the first to write one above.</p></div>`;
        return;
      }
      notes.innerHTML = `<div class="note-grid">${items.map((n) => `
        <article class="note-card">
          <p class="note-quote">“${esc(n.message)}”</p>
          <p class="note-by">— <strong>${esc(n.author_name)}</strong> · ${esc(fmtDate(n.created_at))}</p>
          <p class="note-to">For ${esc(n.staff_name)} · ${esc(n.staff_role)} · ${esc(n.staff_campus)}</p>
        </article>`).join("")}</div>`;
    } catch (err) {
      if (!alive || !root.isConnected) return;
      notes.innerHTML = `<div class="empty-state empty-state--inline"><h2>The wall couldn't open</h2><p>${esc(err.message)}</p></div>`;
    }
  }

  async function loadStaffGallery() {
    staffGallery.innerHTML = `<div class="loading-state" style="margin:20px auto"><span class="spinner spinner--dark"></span><p>Opening the staff gallery…</p></div>`;
    try {
      const [people, teams] = await Promise.all([
        api.gallery({ type: "staff", limit: 12 }),
        api.gallery({ type: "staff_team", limit: 12 })
      ]);
      if (!alive || !root.isConnected) return;
      const p = people.items || [];
      const t = teams.items || [];
      if (!p.length && !t.length) {
        staffGallery.innerHTML = `<div class="empty-state empty-state--inline"><h2>Nothing published yet</h2><p>Staff portraits and team photographs appear here once they are approved and permitted.</p></div>`;
        return;
      }
      staffGallery.innerHTML = `
        ${p.length ? `<div class="scrapbook">${p.map((i) => `
          <figure class="tile">
            <div class="tile-photo"><img src="${esc(i.photo_url)}" alt="${esc(i.name)}" loading="lazy" /></div>
            <figcaption>
              <p class="tile-name">${esc(i.name)}</p>
              <p class="tile-meta">${esc([i.campus, i.role].filter(Boolean).join(" · "))}</p>
              ${i.instagram && i.instagram_url ? `<a class="tile-ig" href="${esc(i.instagram_url)}" target="_blank" rel="noopener noreferrer">${ART.ig}@${esc(i.instagram)}</a>` : ""}
            </figcaption>
          </figure>`).join("")}</div>` : ""}
        ${t.length ? `<div class="media-grid" style="margin-top:24px">${t.map((i) => `
          <figure class="media-tile">
            <div class="media-frame"><img src="${esc(i.media_url)}" alt="${esc(i.caption || "Staff team photograph")}" loading="lazy" /></div>
            <figcaption class="media-cap">${i.caption ? `<p>${esc(i.caption)}</p>` : ""}<span>${esc([i.campus, fmtDate(i.created_at)].filter(Boolean).join(" · "))}</span></figcaption>
          </figure>`).join("")}</div>` : ""}`;
      wireImages(staffGallery);
    } catch (err) {
      if (!alive || !root.isConnected) return;
      staffGallery.innerHTML = `<div class="empty-state empty-state--inline"><h2>Gallery unavailable</h2><p>${esc(err.message)}</p></div>`;
    }
  }

  plates.addEventListener("click", (e) => {
    const b = e.target.closest("[data-plate]");
    if (!b) return;
    filterId = b.dataset.plate;
    const person = directory.find((s) => s.directory_id === filterId);
    filterName.textContent = person ? `Showing notes for ${person.name} — click “All notes” to clear.` : "";
    root.querySelector("[data-filter]").classList.remove("is-active");
    staffSel.value = filterId;
    loadNotes();
    root.querySelector("#notesSection").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
  });

  root.querySelector("[data-filter]").addEventListener("click", (e) => {
    filterId = "";
    filterName.textContent = "";
    e.currentTarget.classList.add("is-active");
    loadNotes();
  });

  noteForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    noteError.textContent = "";
    root.querySelectorAll("#noteForm .error-text").forEach((x) => { x.textContent = ""; });
    root.querySelectorAll("#noteForm .field.has-error").forEach((x) => x.classList.remove("has-error"));

    const author = root.querySelector("#n-author").value.trim();
    const message = msgInput.value.trim();
    const code = staffSel.value;
    let bad = false;
    const fail = (name, msg) => {
      root.querySelector(`#noteForm [data-error="${name}"]`).textContent = msg;
      root.querySelector(`#noteForm [data-field="${name}"]`).classList.add("has-error");
      bad = true;
    };
    if (!author) fail("author_name", "Please add your name.");
    if (!code) fail("staff_directory_id", "Please choose who this is for.");
    if (message.length < 5) fail("message", "Please write at least a few words.");
    if (bad) return;

    noteBtn.disabled = true;
    noteBtn.textContent = "Sending…";
    try {
      await api.staffWall({ action: "submit", author_name: author, message, staff_directory_id: code });
      noteForm.reset();
      charCount.textContent = "0";
      toast("Thank you. Your note will appear once the team reviews it.", "success", 5000);
    } catch (err) {
      noteError.textContent = err.message;
    } finally {
      noteBtn.disabled = false;
      noteBtn.textContent = "Send for review";
    }
  });

  loadDirectory();
  loadNotes();
  loadStaffGallery();
  initReveals(root);
  return () => { alive = false; };
}

/* ---------- PAGE: GROUP PHOTOS ---------- */
function renderGroups(root) {
  const session = loadSession();
  if (!session) return renderGate(root, "/groups");

  let alive = true;
  let codes = [];
  let openDetail = null;

  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">GROUP MEMORIES</p>
      <h1 class="page-title reveal">One photo, <em>many stories.</em></h1>
      <p class="page-sub reveal">Link the people in a photograph by their SAWA IDs. Each person approves their own place before it enters their collection.</p>
    </div>

    <div class="mem-grid" style="grid-template-columns:1fr;max-width:820px">
      <section class="panel reveal" style="margin-top:0">
        <h3>Add a group photograph</h3>
        <p>You are automatically part of any photo you upload. Everyone else is asked to approve. There is no limit on how many people you can link.</p>
        <div id="groupPicker"></div>
        <div class="field" style="margin-top:18px" data-field="caption">
          <label class="field-label" for="g-cap">Caption <span>(optional)</span></label>
          <input class="input" id="g-cap" maxlength="200" placeholder="Where was this? Who remembers it?" />
        </div>
        <div class="field">
          <label class="field-label" for="g-code">Link people by participant ID</label>
          <div class="chips" id="chips"></div>
          <input class="input" id="g-code" placeholder="SAWA-260001 — press Enter to add" autocapitalize="characters" />
          <p class="field-help">Ask your friends for their SAWA ID. You can also add more people later.</p>
          <p class="error-text" id="codeError"></p>
        </div>
        <p class="form-error" id="groupError" role="alert"></p>
        <button class="btn-submit" id="createBtn"><span id="createLabel">Save this group memory</span></button>
      </section>

      <section id="invitesSection">
        <div class="section-head" style="margin-top:40px"><span class="section-num">I</span><h2 class="section-title">Waiting for you</h2></div>
        <p class="section-hint">Photographs someone linked you to. Approve to keep it in your collection, or decline to be removed from it.</p>
        <div id="invites"></div>
      </section>

      <section id="memoriesSection">
        <div class="section-head" style="margin-top:40px"><span class="section-num">II</span><h2 class="section-title">Your group memories</h2></div>
        <p class="section-hint">Approved by you. Open one to see who else is in it and what they've decided.</p>
        <div id="memories"></div>
      </section>

      <div id="detailSlot"></div>
    </div>
  </div>`;

  const picker = createPhotoPicker();
  root.querySelector("#groupPicker").appendChild(picker.element);

  const chipsEl = root.querySelector("#chips");
  const codeInput = root.querySelector("#g-code");
  const codeError = root.querySelector("#codeError");
  const groupError = root.querySelector("#groupError");
  const createBtn = root.querySelector("#createBtn");
  const createLabel = root.querySelector("#createLabel");
  const invitesEl = root.querySelector("#invites");
  const memoriesEl = root.querySelector("#memories");
  const detailSlot = root.querySelector("#detailSlot");

  function renderChips() {
    chipsEl.innerHTML = codes.map((c) => `<span class="code-chip">${esc(c)}<button type="button" data-remove="${esc(c)}" aria-label="Remove ${esc(c)}">×</button></span>`).join("");
  }
  chipsEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-remove]");
    if (!b) return;
    codes = codes.filter((c) => c !== b.dataset.remove);
    renderChips();
  });

  function addCode(raw) {
    const c = String(raw || "").trim().toUpperCase();
    codeError.textContent = "";
    if (!c) return;
    if (!CODE_RE.test(c)) { codeError.textContent = "IDs look like SAWA-260001 or SAWA-7K29P."; return; }
    if (c === session.code) { codeError.textContent = "That's your own ID — you're already in the photo."; return; }
    if (codes.includes(c)) { codeError.textContent = "That ID is already added."; return; }
    codes.push(c);
    renderChips();
  }

  codeInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "," || e.key === " ") {
      e.preventDefault();
      addCode(codeInput.value);
      codeInput.value = "";
    } else if (e.key === "Backspace" && codeInput.value === "" && codes.length) {
      codes.pop();
      renderChips();
    }
  });
  codeInput.addEventListener("blur", () => { if (codeInput.value.trim()) { addCode(codeInput.value); codeInput.value = ""; } });

  async function loadLists() {
    invitesEl.innerHTML = `<div class="loading-state" style="margin:16px auto"><span class="spinner spinner--dark"></span><p>Checking for invitations…</p></div>`;
    memoriesEl.innerHTML = "";
    try {
      const data = await api.group({ ...session, action: "list" });
      if (!alive || !root.isConnected) return;
      const invites = data.invites || [];
      const memories = data.memories || [];

      invitesEl.innerHTML = invites.length
        ? `<div class="invite-list">${invites.map((i) => `
            <article class="invite-card">
              <div class="invite-thumb">${i.photo_url ? `<img src="${esc(i.photo_url)}" alt="Group photograph invitation" loading="lazy" />` : ""}</div>
              <div class="invite-body">
                <p>${esc(i.caption || "A group photograph")}</p>
                <span>Linked by ${esc(i.uploaded_by)} · ${esc(fmtDate(i.created_at))}</span>
                <div class="pass-actions">
                  <button class="btn btn--soft btn--sm" data-respond="approve" data-id="${esc(i.media_id)}">Approve</button>
                  <button class="btn btn--danger btn--sm" data-respond="reject" data-id="${esc(i.media_id)}">Decline</button>
                </div>
              </div>
            </article>`).join("")}</div>`
        : `<div class="empty-state empty-state--inline"><h2>Nothing waiting</h2><p>When someone links you in a photograph, it appears here for your approval.</p></div>`;

      memoriesEl.innerHTML = memories.length
        ? `<div class="memory-grid">${memories.map((m) => `
            <button class="memory-card" data-open="${esc(m.media_id)}">
              <div class="memory-thumb">${m.photo_url ? `<img src="${esc(m.photo_url)}" alt="${esc(m.caption || "Group photograph")}" loading="lazy" />` : ""}</div>
              <div class="memory-info">
                <p>${esc(m.caption || "Group photograph")}</p>
                <span>${m.is_owner ? "Uploaded by you" : `By ${esc(m.uploaded_by)}`} · ${esc(fmtDate(m.created_at))}</span>
              </div>
            </button>`).join("")}</div>`
        : `<div class="empty-state empty-state--inline"><h2>No group memories yet</h2><p>Upload a photograph above and link the people in it. Once they approve, it lives here.</p></div>`;

      wireImages(root);
    } catch (err) {
      if (!alive || !root.isConnected) return;
      invitesEl.innerHTML = `<div class="empty-state empty-state--inline"><h2>Couldn't load</h2><p>${esc(err.message)}</p><button class="btn btn--primary" id="retryGroups">Try again</button></div>`;
      memoriesEl.innerHTML = "";
      invitesEl.querySelector("#retryGroups")?.addEventListener("click", loadLists);
    }
  }

  invitesEl.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-respond]");
    if (!b) return;
    b.disabled = true;
    b.textContent = "Saving…";
    try {
      await api.group({ ...session, action: "respond", media_id: b.dataset.id, decision: b.dataset.respond });
      toast(b.dataset.respond === "approve" ? "Added to your group memories." : "You were removed from that photograph.", "success", 3500);
      detailSlot.innerHTML = "";
      loadLists();
    } catch (err) {
      b.disabled = false;
      b.textContent = b.dataset.respond === "approve" ? "Approve" : "Decline";
      toast(err.message, "error", 5000);
    }
  });

  async function showDetail(mediaId) {
    openDetail = mediaId;
    detailSlot.innerHTML = `<div class="loading-state" style="margin:20px auto"><span class="spinner spinner--dark"></span><p>Opening this memory…</p></div>`;
    detailSlot.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
    try {
      const data = await api.group({ ...session, action: "get", media_id: mediaId });
      if (!alive || !root.isConnected || openDetail !== mediaId) return;
      const photo = data.photo;
      const members = data.members || [];
      detailSlot.innerHTML = `
      <section class="detail-panel">
        <div class="detail-head">
          <div>
            <h3>${esc(photo.caption || "Group photograph")}</h3>
            <p style="margin:4px 0 0;font-size:12px;color:var(--ink-soft)">${esc(fmtDate(photo.created_at))} · ${members.length} ${members.length === 1 ? "person" : "people"} linked</p>
          </div>
          <button class="link-btn" id="closeDetail">Close</button>
        </div>
        <div class="detail-layout">
          <div class="detail-photo">${photo.photo_url ? `<img src="${esc(photo.photo_url)}" alt="${esc(photo.caption || "Group photograph")}" />` : ""}</div>
          <div>
            <span class="pass-label">EVERYONE IN THIS PHOTO</span>
            <div class="member-list">
              ${members.map((m) => `
                <div class="member-row">
                  <span>${esc(m.name || "Participant")} · ${esc(m.participant_code || "")}</span>
                  <span class="dot dot--${esc(m.approval_status)}" title="${esc(m.approval_status)}"></span>
                </div>`).join("")}
            </div>
            ${photo.is_owner ? `
              <div class="field" style="margin-top:16px">
                <label class="field-label" for="inviteCode">Invite someone else</label>
                <input class="input" id="inviteCode" placeholder="SAWA-260001" autocapitalize="characters" />
                <p class="error-text" id="inviteError"></p>
              </div>
              <button class="btn btn--soft btn--sm" id="inviteBtn">Send invitation</button>
              <div class="danger-zone" style="margin-top:18px">
                <h4>Delete this photograph</h4>
                <p>Removes the photo for everyone linked to it. This cannot be undone.</p>
                <button class="btn btn--danger btn--sm" id="deletePhoto">Delete for everyone</button>
              </div>` : `
              <div class="danger-zone" style="margin-top:18px">
                <h4>Remove yourself</h4>
                <p>You'll be unlinked from this photograph. The uploader keeps it for everyone else who approved.</p>
                <button class="btn btn--danger btn--sm" id="removeMe">Remove me from this photo</button>
              </div>`}
          </div>
        </div>
      </section>`;

      detailSlot.querySelector("#closeDetail").addEventListener("click", () => { openDetail = null; detailSlot.innerHTML = ""; });

      detailSlot.querySelector("#inviteBtn")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        const input = detailSlot.querySelector("#inviteCode");
        const errEl = detailSlot.querySelector("#inviteError");
        const value = input.value.trim().toUpperCase();
        errEl.textContent = "";
        if (!CODE_RE.test(value)) { errEl.textContent = "IDs look like SAWA-260001 or SAWA-7K29P."; return; }
        btn.disabled = true;
        btn.textContent = "Sending…";
        try {
          const res = await api.group({ ...session, action: "invite", media_id: mediaId, codes: [value] });
          toast(res.invited ? "Invitation sent." : "That person is already linked.", "success", 3500);
          showDetail(mediaId);
        } catch (err) {
          errEl.textContent = err.message;
          btn.disabled = false;
          btn.textContent = "Send invitation";
        }
      });

      detailSlot.querySelector("#deletePhoto")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        if (btn.dataset.confirm !== "yes") {
          btn.dataset.confirm = "yes";
          btn.textContent = "Tap again to delete permanently";
          setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ""; btn.textContent = "Delete for everyone"; } }, 4000);
          return;
        }
        btn.disabled = true;
        btn.textContent = "Deleting…";
        try {
          await api.group({ ...session, action: "delete_photo", media_id: mediaId });
          toast("Photograph deleted.", "success", 3500);
          openDetail = null;
          detailSlot.innerHTML = "";
          loadLists();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Delete for everyone";
          toast(err.message, "error", 5000);
        }
      });

      detailSlot.querySelector("#removeMe")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = "Removing…";
        try {
          await api.group({ ...session, action: "remove_me", media_id: mediaId });
          toast("You were removed from this photograph.", "success", 3500);
          openDetail = null;
          detailSlot.innerHTML = "";
          loadLists();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "Remove me from this photo";
          toast(err.message, "error", 5000);
        }
      });
    } catch (err) {
      if (!alive || !root.isConnected) return;
      detailSlot.innerHTML = `<div class="empty-state empty-state--inline"><h2>Couldn't open this memory</h2><p>${esc(err.message)}</p></div>`;
    }
  }

  memoriesEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-open]");
    if (b) showDetail(b.dataset.open);
  });

  createBtn.addEventListener("click", async () => {
    groupError.textContent = "";
    const file = picker.getFile();
    if (!file) { groupError.textContent = "Choose a photograph first."; return; }
    if (codeInput.value.trim()) { addCode(codeInput.value); codeInput.value = ""; }

    createBtn.disabled = true;
    createLabel.textContent = "Saving your group memory…";
    const spin = document.createElement("span");
    spin.className = "spinner";
    createBtn.prepend(spin);
    picker.setBusy(true);

    try {
      const res = await api.createGroup({
        ...session,
        file,
        caption: root.querySelector("#g-cap").value.trim(),
        codes
      });
      toast(`Group memory saved. ${res.invited || 0} ${res.invited === 1 ? "person" : "people"} invited to approve.`, "success", 5000);
      codes = [];
      renderChips();
      picker.clear();
      root.querySelector("#g-cap").value = "";
      loadLists();
    } catch (err) {
      groupError.textContent = err.message;
      toast(err.message, "error", 6000);
    } finally {
      picker.setBusy(false);
      spin.remove();
      createBtn.disabled = false;
      createLabel.textContent = "Save this group memory";
    }
  });

  renderChips();
  loadLists();
  initReveals(root);
  return () => { alive = false; picker.destroy(); };
}

/* ---------- PAGE: MY MEMORIES ---------- */
function renderMemories(root) {
  const session = loadSession();
  if (!session) return renderGate(root, "/memories");

  root.innerHTML = `<div class="page"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Opening your shelf…</p></div></div>`;
  let alive = true;
  let pickerRef = null;

  (async () => {
    let data;
    try { data = await api.manage({ ...session, action: "lookup" }); }
    catch (err) {
      if (!alive || !root.isConnected) return;
      clearSession();
      root.innerHTML = `<div class="page"><div class="empty-state"><h2>We couldn't open your shelf</h2><p>${esc(err.message)}</p><a class="btn btn--primary" href="#/memories">Try again</a></div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;

    const p = data.profile;
    const portrait = data.portrait;
    const isStaff = p.participant_type === "Staff";
    const pendingDelete = p.status === "deletion_requested";
    if (isStaff) document.documentElement.dataset.theme = "faculty";

    const badge = !portrait ? `<span class="badge badge--none">NO PHOTO</span>`
      : portrait.moderation_status === "approved" ? `<span class="badge badge--approved">APPROVED</span>`
      : portrait.moderation_status === "pending" ? `<span class="badge badge--pending">IN REVIEW</span>`
      : `<span class="badge badge--rejected">NOT APPROVED</span>`;

    const consentDefs = [
      ["gallery", isStaff ? "Staff and team galleries" : "Fest galleries", "Approved photos may appear in the galleries covered by this permission."],
      ["common_gallery", isStaff ? "Public staff gallery" : "Common Gallery", "Your approved portrait and public profile details may appear in the relevant gallery. Instagram is a separate choice."],
      ["group", "Group-photo participation", "Other participants may link your ID to group photos; you can approve or decline each invitation."],
      ["social", "Instagram attribution", p.instagram ? "Your Instagram may be shown with approved fest photos." : "Add an Instagram username below to enable this."],
      ["directory", isStaff ? "Findable on the appreciation wall" : "Opt-in participant directory", isStaff ? "Name, role and campus so students can address a note to you." : "Name, campus and batch only — so batchmates can look you up."]
    ];

    root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <p class="eyebrow reveal">YOUR PRIVATE SHELF</p>
        <h1 class="page-title reveal">${esc(p.name.split(" ")[0])}'s <em>record.</em></h1>
        <p class="page-sub reveal">${esc(isStaff ? [p.role, p.department].filter(Boolean).join(" · ") : p.identity?.title || "")} · ${esc(p.campus)}${p.batch ? ` · ${esc(p.batch)}` : ""}</p>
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
          <div class="card-toggle"><a class="link-btn" href="#/groups">My group photos →</a></div>
        </div>
        <div>
          <section class="panel" style="margin-top:0">
            <h3>Your permissions</h3>
            <p>Changes apply immediately and everywhere. Turning something off removes you from that surface right away.</p>
            <div class="consent-list" id="consents">
              ${consentDefs.map(([key, title, copy]) => {
                const on = Boolean(p.consents?.[key]);
                const disabled = (key === "social" && !p.instagram) || pendingDelete;
                return `<label class="consent-item ${on ? "is-on" : ""} ${disabled ? "is-disabled" : ""}">
                  <span class="switch"><input type="checkbox" data-consent="${key}" ${on ? "checked" : ""} ${disabled ? "disabled" : ""} /><span class="switch-track"></span></span>
                  <span class="consent-copy"><strong>${esc(title)}</strong><p>${esc(copy)}</p></span>
                </label>`;
              }).join("")}
            </div>
          </section>

          <section class="panel">
            <h3>Your social profile</h3>
            <p>Instagram is optional and only shown where you have separately allowed attribution. No participant contact number is collected.</p>
            <div class="field"><label class="field-label" for="m-ig">Instagram</label>
            <input class="input" id="m-ig" maxlength="30" value="${esc(p.instagram || "")}" placeholder="@yourusername" /></div>
            <p class="form-error" id="profileError" role="alert"></p>
            <button class="btn btn--soft" id="saveProfile">Save details</button>
          </section>

          <section class="panel">
            <h3>Your photo</h3>
            <p>${portrait ? (portrait.moderation_status === "rejected" ? esc(portrait.rejection_reason || "The team asked for a different photo.") : "Replacing your photo sends the new one back for review.") : "No photo on file yet."}</p>
            <div id="memPicker"></div>
            <div class="pass-actions" style="margin-top:14px">
              <button class="btn btn--soft" id="uploadBtn" ${pendingDelete ? "disabled" : ""}>Upload this photo</button>
              ${portrait ? `<button class="btn btn--danger" id="removePhoto">Remove my photo</button>` : ""}
            </div>
          </section>

          <section class="panel" id="memoryCertificatePanel">
            <h3>Your keepsake certificate</h3>
            <p>Your SAWA memory certificate is saved with your registration. You can return here any time to view or download it again.</p>
            <div id="memoryCertificateSlot"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Preparing your certificate…</p></div></div>
          </section>

          <section class="panel private-gallery-panel">
            <h3>Your private gallery</h3>
            <p>Upload a small batch of your own photographs or videos. They stay private while the team reviews them. After approval, they appear publicly only when you've separately opted in to the relevant gallery permission.</p>
            <div class="field">
              <label class="field-label" for="privateGalleryFiles">Choose photos or videos</label>
              <input class="input" id="privateGalleryFiles" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" multiple ${pendingDelete ? "disabled" : ""} />
              <p class="field-help" id="privateGalleryLimits">Checking upload limits…</p>
            </div>
            <div class="field">
              <label class="field-label" for="privateGalleryCaption">Caption <span>(optional)</span></label>
              <input class="input" id="privateGalleryCaption" maxlength="200" placeholder="A little note about these moments" ${pendingDelete ? "disabled" : ""} />
            </div>
            <p class="form-error" id="privateGalleryError" role="alert"></p>
            <button class="btn btn--soft" id="privateGalleryUpload" type="button" ${pendingDelete ? "disabled" : ""}>Add to my private gallery</button>
            <div id="privateGalleryUsage" class="field-help" role="status"></div>
            <div id="privateGalleryItems" class="private-gallery-items"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Opening your uploads…</p></div></div>
          </section>

          <div class="danger-zone">
            <h4>${pendingDelete ? "Deletion in progress" : "Delete everything"}</h4>
            <p>${pendingDelete
              ? "You are already invisible publicly. Cancelling restores your record — your permissions stay off until you switch them back on."
              : "Request full erasure: your details, your photo and every group-photo link. You're hidden from public surfaces immediately, and the team completes the erase."}</p>
            <div class="confirm-row" id="dangerRow">
              ${pendingDelete ? `<button class="btn btn--soft" id="cancelDelete">Cancel my deletion request</button>` : `<button class="btn btn--danger" id="askDelete">Request deletion</button>`}
            </div>
          </div>

          <div class="card-toggle" style="margin-top:24px"><button class="link-btn link-btn--danger" id="signOut">Close my shelf on this device</button></div>
        </div>
      </div>
    </div>`;

    const picker = createPhotoPicker({ variant: isStaff ? "faculty" : "student" });
    pickerRef = picker;
    root.querySelector("#memPicker").appendChild(picker.element);

    root.querySelector("#copyId").addEventListener("click", () => copyText(p.participant_code, "Participant ID"));

    const memoryCertificateSlot = root.querySelector("#memoryCertificateSlot");
    async function loadMemoryCertificate() {
      memoryCertificateSlot.innerHTML = '<div class="loading-state"><span class="spinner spinner--dark"></span><p>Preparing your certificate…</p></div>';
      try {
        const result = await api.manage({ ...session, action: "certificate" });
        if (!alive || !root.isConnected) return;
        if (!result?.certificate) throw new Error("The certificate isn't available yet.");
        memoryCertificateSlot.replaceChildren(createCertificatePanel(result.certificate));
      } catch (err) {
        if (!alive || !root.isConnected) return;
        memoryCertificateSlot.innerHTML = `<p class="field-help" role="alert">${esc(err.message)}</p><button class="btn btn--soft btn--sm" id="retryMemoryCertificate" type="button">Try again</button>`;
        memoryCertificateSlot.querySelector("#retryMemoryCertificate")?.addEventListener("click", loadMemoryCertificate);
      }
    }
    loadMemoryCertificate();

    root.querySelector("#consents").addEventListener("change", async (e) => {
      const input = e.target.closest("[data-consent]");
      if (!input) return;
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
          ...session, action: "update_profile",
          instagram: orNull(root.querySelector("#m-ig").value)
        });
        toast("Details saved.", "success", 2600);
        picker.destroy();
        renderRoute();
      } catch (err) {
        errEl.textContent = err.message;
        btn.disabled = false;
        btn.textContent = "Save details";
      }
    });

    root.querySelector("#uploadBtn").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const file = picker.getFile();
      if (!file) { toast("Choose a photo first.", "error", 3000); return; }
      btn.disabled = true;
      btn.textContent = "Uploading…";
      picker.setBusy(true);
      try {
        await api.uploadPortrait({ ...session, file });
        toast("Photo uploaded. It's now in review.", "success", 4000);
        picker.destroy();
        renderRoute();
      } catch (err) {
        picker.setBusy(false);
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
        picker.destroy();
        renderRoute();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "Remove my photo";
        toast(err.message, "error", 5000);
      }
    });

    const galleryFilesInput = root.querySelector("#privateGalleryFiles");
    const galleryCaptionInput = root.querySelector("#privateGalleryCaption");
    const galleryUploadButton = root.querySelector("#privateGalleryUpload");
    const galleryLimits = root.querySelector("#privateGalleryLimits");
    const galleryError = root.querySelector("#privateGalleryError");
    const galleryUsage = root.querySelector("#privateGalleryUsage");
    const galleryItems = root.querySelector("#privateGalleryItems");
    let privateGallerySettings = null;
    let privateGalleryBusy = false;

    function formatStorageBytes(value) {
      const bytes = Math.max(0, Number(value) || 0);
      if (bytes < 1024) return bytes + " B";
      const units = ["KB", "MB", "GB", "TB"];
      let amount = bytes / 1024;
      let unit = 0;
      while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
      return amount.toFixed(amount >= 10 ? 1 : 2) + " " + units[unit];
    }

    function renderPrivateGalleryItems(items) {
      if (!items.length) {
        galleryItems.innerHTML = '<div class="empty-state empty-state--inline"><h2>Your gallery is waiting</h2><p>Uploads you add here will appear only on your private shelf until the team reviews them.</p></div>';
        return;
      }
      galleryItems.innerHTML = `<div class="private-gallery-grid">${items.map((item) => {
        const status = item.moderation_status === "approved" ? "approved" : item.moderation_status === "pending" ? "pending" : "rejected";
        const media = item.media_url
          ? (item.media_type === "video"
            ? `<video controls playsinline preload="metadata" src="${esc(item.media_url)}"></video>`
            : `<img src="${esc(item.media_url)}" alt="${esc(item.caption || "Your private gallery upload")}" loading="lazy" />`)
          : '<div class="private-gallery-unavailable">Preview is temporarily unavailable</div>';
        return `<article class="private-gallery-item" data-private-media="${esc(item.media_id)}">
          <div class="private-gallery-preview">${media}</div>
          <div class="private-gallery-meta">
            <span class="badge badge--${status}">${status === "pending" ? "IN REVIEW" : status === "approved" ? "APPROVED" : "NOT APPROVED"}</span>
            <span>${esc(item.media_type === "video" ? "Video" : "Photograph")} · ${esc(fmtDate(item.created_at))}</span>
            ${item.caption ? `<p>${esc(item.caption)}</p>` : ""}
            ${item.rejection_reason ? `<p class="error-text">${esc(item.rejection_reason)}</p>` : ""}
            <span class="field-help">${formatStorageBytes(item.size_bytes)}</span>
            <button class="btn btn--danger btn--sm" type="button" data-private-remove>Remove upload</button>
          </div>
        </article>`;
      }).join("")}</div>`;
    }

    async function loadPrivateGallery() {
      galleryItems.innerHTML = '<div class="loading-state"><span class="spinner spinner--dark"></span><p>Opening your uploads…</p></div>';
      try {
        const [settingsData, uploadsData] = await Promise.all([
          api.uploadSettings(),
          api.listMyUploads(session)
        ]);
        if (!alive || !root.isConnected) return;
        privateGallerySettings = settingsData.settings || null;
        if (!privateGallerySettings) throw new Error("Upload settings are unavailable.");
        const photoTypes = privateGallerySettings.allowed_photo_types || [];
        const videoTypes = privateGallerySettings.allowed_video_types || [];
        const accept = [...photoTypes, ...videoTypes].join(",");
        galleryFilesInput.accept = accept;
        const maxPhoto = formatStorageBytes(privateGallerySettings.max_photo_bytes);
        const maxVideo = formatStorageBytes(privateGallerySettings.max_video_bytes);
        galleryLimits.textContent = pendingDelete
          ? "Uploads are paused while your deletion request is in progress."
          : `Up to ${Number(privateGallerySettings.max_files_per_batch)} files per batch · Photos up to ${maxPhoto} · Videos up to ${maxVideo}.`;
        const usage = uploadsData.usage || {};
        galleryUsage.dataset.bytesUsed = String(Number(usage.bytes_used || 0));
        galleryUsage.textContent = `${Number(usage.file_count || 0)} total files on your account · ${formatStorageBytes(usage.bytes_used)} of ${formatStorageBytes(usage.quota_bytes)} used.`;
        renderPrivateGalleryItems(uploadsData.items || []);
      } catch (err) {
        if (!alive || !root.isConnected) return;
        galleryLimits.textContent = "Upload limits could not be loaded.";
        galleryItems.innerHTML = `<div class="empty-state empty-state--inline"><h2>Your uploads couldn't open</h2><p>${esc(err.message)}</p><button class="btn btn--sm" id="retryPrivateGallery">Try again</button></div>`;
        galleryItems.querySelector("#retryPrivateGallery")?.addEventListener("click", loadPrivateGallery);
      }
    }

    galleryFilesInput.addEventListener("change", () => {
      if (!privateGallerySettings) return;
      const files = Array.from(galleryFilesInput.files || []);
      if (files.length > Number(privateGallerySettings.max_files_per_batch)) {
        galleryError.textContent = `Choose no more than ${privateGallerySettings.max_files_per_batch} files at a time.`;
      } else {
        galleryError.textContent = "";
      }
    });

    galleryUploadButton.addEventListener("click", async () => {
      galleryError.textContent = "";
      if (pendingDelete || privateGalleryBusy) return;
      if (!privateGallerySettings) {
        galleryError.textContent = "Upload limits are not available yet. Please retry the gallery.";
        return;
      }
      const files = Array.from(galleryFilesInput.files || []);
      if (!files.length) { galleryError.textContent = "Choose at least one photo or video."; return; }
      if (files.length > Number(privateGallerySettings.max_files_per_batch)) {
        galleryError.textContent = `You can add up to ${privateGallerySettings.max_files_per_batch} files at a time.`;
        return;
      }
      const allowedPhotos = privateGallerySettings.allowed_photo_types || [];
      const allowedVideos = privateGallerySettings.allowed_video_types || [];
      let totalBytes = 0;
      for (const file of files) {
        const isPhoto = allowedPhotos.includes(file.type);
        const isVideo = allowedVideos.includes(file.type);
        if (!isPhoto && !isVideo) {
          galleryError.textContent = `${file.name}: this file type isn't allowed.`;
          return;
        }
        if (!file.size) {
          galleryError.textContent = `${file.name}: this file is empty.`;
          return;
        }
        const maxBytes = isVideo ? Number(privateGallerySettings.max_video_bytes) : Number(privateGallerySettings.max_photo_bytes);
        if (file.size > maxBytes) {
          galleryError.textContent = `${file.name}: the file is larger than the current ${isVideo ? "video" : "photo"} limit of ${formatStorageBytes(maxBytes)}.`;
          return;
        }
        totalBytes += file.size;
      }
      const currentUsage = Number(galleryUsage.dataset.bytesUsed || 0);
      const quota = Number(privateGallerySettings.participant_quota_bytes);
      if (currentUsage + totalBytes > quota) {
        galleryError.textContent = `This batch would exceed your storage allowance of ${formatStorageBytes(quota)}.`;
        return;
      }
      privateGalleryBusy = true;
      galleryUploadButton.disabled = true;
      galleryUploadButton.textContent = "Sending to the review queue…";
      try {
        const result = await api.uploadGallery({
          ...session,
          files,
          caption: galleryCaptionInput.value.trim()
        });
        if (!result?.success || !Number(result.accepted)) throw new Error("The server did not save any of those files.");
        const failed = (result.results || []).filter((item) => !item.ok);
        toast(`${result.accepted} ${result.accepted === 1 ? "file was" : "files were"} saved privately for review.`, "success", 4500);
        if (failed.length) {
          galleryError.textContent = failed.map((item) => `${item.name}: ${item.error}`).join(" ");
        }
        galleryFilesInput.value = "";
        galleryCaptionInput.value = "";
        await loadPrivateGallery();
      } catch (err) {
        galleryError.textContent = err.message;
        toast(err.message, "error", 5000);
      } finally {
        privateGalleryBusy = false;
        galleryUploadButton.disabled = pendingDelete;
        galleryUploadButton.textContent = "Add to my private gallery";
      }
    });

    galleryItems.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-private-remove]");
      if (!button) return;
      const card = button.closest("[data-private-media]");
      if (!card) return;
      if (button.dataset.confirm !== "yes") {
        button.dataset.confirm = "yes";
        button.textContent = "Tap again to remove";
        return;
      }
      button.disabled = true;
      button.textContent = "Removing…";
      try {
        await api.removeMyUpload({ ...session, mediaId: card.dataset.privateMedia });
        toast("Your upload was removed.", "success", 3000);
        await loadPrivateGallery();
      } catch (err) {
        button.disabled = false;
        button.dataset.confirm = "";
        button.textContent = "Remove upload";
        toast(err.message, "error", 5000);
      }
    });

    loadPrivateGallery();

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
      if (back) { dangerRow.innerHTML = `<button class="btn btn--danger" id="askDelete">Request deletion</button>`; return; }
      if (confirm) {
        confirm.disabled = true;
        confirm.textContent = "Requesting…";
        try {
          await api.manage({ ...session, action: "request_deletion" });
          toast("Deletion requested. You're hidden from public surfaces now.", "success", 5000);
          picker.destroy();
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
          picker.destroy();
          renderRoute();
        } catch (err) {
          cancel.disabled = false;
          cancel.textContent = "Cancel my deletion request";
          toast(err.message, 5000);
        }
      }
    });

    root.querySelector("#signOut").addEventListener("click", () => {
      clearSession();
      picker.destroy();
      toast("Shelf closed on this device.", "info", 3000);
      navigate("/");
    });

    initReveals(root);
  })();

  return () => { alive = false; if (pickerRef) pickerRef.destroy(); };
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
route("/faculty", renderFacultyRegister, { title: "Faculty & Staff", theme: "faculty" });
route("/faculty/success", renderFacultySuccess, { title: "Recorded with thanks", theme: "faculty" });
route("/gallery", renderGallery, { title: "Galleries" });
route("/staff-wall", renderStaffWall, { title: "Appreciation Wall", theme: "faculty" });
route("/groups", renderGroups, { title: "Group Photos" });
route("/memories", renderMemories, { title: "My Memories" });

route("/admin", createAdminPage({
  sb, configured, invoke, toast, esc, initReveals, reduced,
  CAMPUSES, ALL_BATCHES, fmtDate, SUPABASE_URL, SUPABASE_ANON_KEY
}), { title: "Back office", theme: "faculty" });

fallbackHandler = renderWelcome;
addEventListener("hashchange", renderRoute);
renderRoute();
