/* ==========================================================================
   UNVI 2K26 — THE MEMORY CLUB
   Complete application. Files needed: this, src/admin.js, src/style.css.
   ========================================================================== */

import { createClient } from "@neon/neon-js/supabase";
import { createAdminPage } from "./admin.js";
import "./style.css";
import "./style-fixes.css";
import "./redesign.css";

/* ---------- CONFIG ---------- */
const NEON_URL = import.meta.env.VITE_NEON_URL || "";
const API_BASE = "/api";
// Private Neon storage was verified with a live signed upload on this Preview branch.
const MEDIA_UPLOADS_PAUSED = false;
const configured = Boolean(NEON_URL);
const sb = configured ? createClient(NEON_URL) : null;

if (!configured) {
  console.warn("[UNVI] Neon is not configured. Set VITE_NEON_URL in the deployment environment.");
}

/* ---------- CONSTANTS ---------- */
const BRAND = { years: "2025 — 2027" };
const LOGO_PATH = import.meta.env.VITE_LOGO_PATH || "";
const CAMPUSES = ["Benz Circle", "HT Line", "Novotel", "Edupugallu"];
const STAFF_ROLES = ["Teaching Faculty", "Management", "Administration", "Support Staff", "Other"];
const COHORTS = {
  Junior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  Senior: { MPC: ["NRG", "Mains", "Advanced"], BiPC: ["NRG", "Mains", "Advanced"] },
  "Long Term": { MPC: ["MPC Long Term"], BiPC: ["Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"] }
};
const ALL_BATCHES = ["NRG", "Mains", "Advanced", "MPC Long Term", "Bio Long Term", "Bio First Year Mains", "Bio Second Year Mains"];
const CODE_RE = /^(?:UNVI|SAWA)-([A-HJ-NP-Z2-9]{6}|[0-9]{6,})$/;
const TOKEN_RE = /^(?:unvi|sawa)_mt_[A-Za-z0-9_-]{32}$/;
const STUDENT_SECTIONS = [
  { id: "sec-you", label: "Your details" },
  { id: "sec-batch", label: "Your campus & batch" },
  { id: "sec-social", label: "Optional details" },
  { id: "sec-photo", label: "Your photo or video" },
  { id: "sec-consent", label: "Permissions" },
  { id: "sec-security", label: "4-digit PIN" },
  { id: "sec-review", label: "Review" }
];
const FACULTY_SECTIONS = [
  { id: "sec-campus", label: "Your campus" },
  { id: "sec-details", label: "Your details" },
  { id: "sec-details-social", label: "Optional details" },
  { id: "sec-portrait", label: "Your photo or video" },
  { id: "sec-visibility", label: "Visibility" },
  { id: "sec-security", label: "4-digit PIN" },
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
function optionCards(name, values, label = "") {
  return `<div class="option-card-grid" role="group" aria-label="${esc(label || name)}">
    ${values.map((value) => `<label class="option-card">
      <input type="radio" name="${esc(name)}" value="${esc(value)}" />
      <span>${esc(value)}</span>
      <span class="option-card-check" aria-hidden="true">✓</span>
    </label>`).join("")}
  </div>`;
}
function campusChoices(id) {
  const details = [
    ["Benz Circle", "The city pulse", "campus-art--benz", "M6 22h36M14 22V12h20v10M19 12V6h10v6M20 17h2m5 0h2m5 0h2"],
    ["HT Line", "The familiar route", "campus-art--ht", "M7 25h34M12 25V12h24v13M17 12V7h14v5M18 18h3m5 0h3m5 0h2"],
    ["Novotel", "The gathering place", "campus-art--novotel", "M8 25h32M12 25V10h24v15M17 10V6h14v4M18 17h3m5 0h3m5 0h2"],
    ["Edupugallu", "Room to grow", "campus-art--edu", "M6 25h36M11 25V14l13-8 13 8v11M18 25v-7h12v7M24 7V3"]
  ];
  return `<fieldset class="field campus-field" data-field="campus" aria-labelledby="${id}-legend">
    <legend class="field-label" id="${id}-legend">Choose your campus</legend>
    <div class="campus-grid">
      ${details.map(([name, mood, style, path], index) => `
        <label class="campus-choice ${style}">
          <input class="campus-radio" type="radio" name="campus" value="${esc(name)}" aria-label="${esc(name)}" />
          <span class="campus-choice-art" aria-hidden="true">
            <svg viewBox="0 0 48 32" fill="none"><path d="${path}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${[38, 9, 38, 8][index]}" cy="${[7, 7, 6, 8][index]}" r="2" fill="currentColor"/></svg>
          </span>
          <span class="campus-choice-name">${esc(name)}</span>
          <span class="campus-choice-mood">${esc(mood)}</span>
          <span class="campus-choice-check" aria-hidden="true">✓</span>
        </label>`).join("")}
    </div>
    <span class="error-text" data-error="campus" role="alert"></span>
  </fieldset>`;
}
function journeyRail(sections) {
  return `<nav class="step-rail step-rail--cards" data-journey aria-label="Registration progress">
    <div class="journey-flight-orbit" aria-hidden="true">
      <span class="journey-flight-rocket" data-journey-flight>
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 11.4 21 3l-7.7 18-2.2-7.2L3 11.4Z" fill="currentColor" fill-opacity=".16" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="m11.1 13.8 4.2-4.2M8.2 15.1l-2.5 2.5M9 18.1l-1.1 2.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
        </svg>
      </span>
    </div>
    <div class="journey-steps" role="list" aria-label="Registration steps">
      ${sections.map((section, index) => `
        <div class="step-item${index === 0 ? " is-active" : ""}" data-step="${section.id}" role="listitem" aria-current="${index === 0 ? "step" : "false"}">
          <b>0${index + 1}</b><span>${esc(section.label)}</span>
        </div>`).join("")}
    </div>
    <div class="journey-progress" aria-hidden="true"><span data-journey-progress-bar></span></div>
    <p class="journey-hint" data-journey-hint aria-live="polite">START HERE · ${esc(sections[0]?.label || "Your details")}</p>
  </nav>`;
}

function updateJourneyRail(root, step) {
  const rail = root.querySelector("[data-journey]");
  if (!rail) return;
  const items = [...rail.querySelectorAll(".step-item")];
  if (!items.length) return;
  const activeStep = Math.max(0, Math.min(Number(step) || 0, items.length - 1));
  items.forEach((item, index) => {
    item.classList.toggle("is-active", index === activeStep);
    item.classList.toggle("is-complete", index < activeStep);
    if (index === activeStep) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  const progress = rail.querySelector("[data-journey-progress-bar]");
  if (progress) progress.style.width = (items.length > 1 ? activeStep / (items.length - 1) : 1) * 100 + "%";
  const hint = rail.querySelector("[data-journey-hint]");
  if (hint) {
    const next = items[activeStep + 1]?.querySelector("span")?.textContent;
    hint.textContent = next ? "NEXT UP · " + next : "READY · REVIEW YOUR DETAILS";
  }
  rail.setAttribute("aria-label", "Step " + (activeStep + 1) + " of " + items.length);
}

async function animateJourneyStep(root, sections, from, to, commit) {
  const rail = root.querySelector("[data-journey]");
  const outgoing = root.querySelector("#" + sections[from]);
  const incoming = root.querySelector("#" + sections[to]);
  if (reduced() || !rail || !outgoing || !incoming) {
    commit();
    updateJourneyRail(root, to);
    return;
  }
  rail.classList.add("is-flying");
  const flight = rail.querySelector("[data-journey-flight]");
  const flightAnimation = flight?.animate([
    { transform: "translate(0,0) rotate(-35deg) scale(.9)", opacity: .5 },
    { transform: "translate(-23px,16px) rotate(35deg) scale(1.08)", opacity: 1, offset: .46 },
    { transform: "translate(13px,-12px) rotate(8deg) scale(1)", opacity: .7 }
  ], { duration: 430, easing: "cubic-bezier(.2,.75,.25,1)" });
  outgoing.animate(
    [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(-7px)" }],
    { duration: 150, easing: "ease-in", fill: "forwards" }
  );
  await new Promise((resolve) => setTimeout(resolve, 150));
  commit();
  incoming.animate(
    [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "translateY(0)" }],
    { duration: 250, easing: "cubic-bezier(.2,.7,.2,1)" }
  );
  if (flightAnimation) { try { await flightAnimation.finished; } catch { /* interrupted */ } }
  await new Promise((resolve) => setTimeout(resolve, 90));
  rail.classList.remove("is-flying");
  updateJourneyRail(root, to);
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
function makeDemoCode() {
  return `DEMO-UNVI-${Math.floor(100000 + Math.random() * 900000)}`;
}

function registrationCertificateSvg({ participantType, name, campus, detail, code, demo }) {
  const isStaff = participantType === "Staff";
  const title = isStaff ? "CERTIFICATE OF APPRECIATION" : "CERTIFICATE OF PARTICIPATION";
  const message = isStaff
    ? "For the kindness, patience and care you brought to our UNVI story."
    : "For showing up, making memories and being part of the UNVI 2K26 story.";
  const stamp = demo
    ? `<g transform="rotate(-14 600 430)" opacity=".18"><text x="600" y="450" text-anchor="middle" font-family="Arial,sans-serif" font-size="84" font-weight="800" letter-spacing="5" fill="#A34A45">DEMO PREVIEW</text></g>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="840" viewBox="0 0 1200 840" role="img" aria-labelledby="title desc">
  <title id="title">${title} — UNVI 2K26</title>
  <desc id="desc">A cheerful UNVI Memory Club keepsake for ${esc(name)}.</desc>
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffaf4"/><stop offset="1" stop-color="#fbe8e8"/></linearGradient>
    <linearGradient id="pink" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d88d9d"/><stop offset="1" stop-color="#a95d73"/></linearGradient>
  </defs>
  <rect width="1200" height="840" fill="#f1e4d8"/>
  <rect x="24" y="24" width="1152" height="792" rx="38" fill="url(#paper)" stroke="#e7c7c8" stroke-width="4"/>
  <rect x="48" y="48" width="1104" height="744" rx="28" fill="none" stroke="#e7b6be" stroke-width="2" stroke-dasharray="8 11"/>
  <g opacity=".8">
    <path d="M120 155l12 27 27 12-27 12-12 27-12-27-27-12 27-12z" fill="#e8b75e"/>
    <path d="M1070 145l10 22 22 10-22 10-10 22-10-22-22-10 22-10z" fill="#d98c9b"/>
    <circle cx="190" cy="305" r="8" fill="#d98c9b"/><circle cx="1010" cy="300" r="8" fill="#e8b75e"/>
    <path d="M1060 650l9 20 20 9-20 9-9 20-9-20-20-9 20-9z" fill="#e8b75e"/>
    <circle cx="150" cy="650" r="7" fill="#d98c9b"/><circle cx="1030" cy="500" r="5" fill="#d98c9b"/>
  </g>
  <rect x="90" y="90" width="1020" height="660" rx="30" fill="#fffdf9" opacity=".82"/>
  <text x="600" y="158" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="800" letter-spacing="5" fill="#9a6570">UNVI 2K26 · THE MEMORY CLUB</text>
  <rect x="415" y="188" width="370" height="7" rx="4" fill="url(#pink)"/>
  <text x="600" y="270" text-anchor="middle" font-family="Arial,sans-serif" font-size="37" font-weight="850" letter-spacing="1.5" fill="#49363b">${title}</text>
  <text x="600" y="330" text-anchor="middle" font-family="Arial,sans-serif" font-size="23" fill="#806a6a">A little keepsake for</text>
  <text x="600" y="420" text-anchor="middle" font-family="Arial,sans-serif" font-size="68" font-weight="850" fill="#b65f78">${esc(name)}</text>
  <text x="600" y="485" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" fill="#5b4b4c">${esc(message)}</text>
  <text x="600" y="555" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#8b6970">${esc([detail, campus].filter(Boolean).join("  ·  "))}</text>
  <rect x="340" y="595" width="520" height="55" rx="18" fill="#f9e8e9"/>
  <text x="600" y="630" text-anchor="middle" font-family="Arial,sans-serif" font-size="18" font-weight="700" letter-spacing="1" fill="#93636e">MEMORY CLUB ID · ${esc(code)}</text>
  <text x="600" y="708" text-anchor="middle" font-family="Arial,sans-serif" font-size="17" font-weight="700" letter-spacing="3" fill="#9a6570">MADE OF MEMORIES, LAUGHS &amp; LOVELY PEOPLE</text>
  ${stamp}
</svg>`;
}

function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function showRegistrationResult(root, registration) {
  const slot = root.querySelector("#registrationResult");
  if (!slot) return;
  const { participantType, name, campus, detail, code, demo, note } = registration;
  const svg = registrationCertificateSvg(registration);
  const image = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const successLine = demo
    ? "This is a local preview only. No registration has been saved and this code cannot open My Memories."
    : "Your registration has been accepted. Keep your participant ID somewhere safe.";
  const nextPath = participantType === "Staff" ? "#/faculty/success" : "#/student/success";
  const nextLabel = participantType === "Staff" ? "Open my record" : "Open my memory card";
  slot.innerHTML = `
    <section class="registration-result ${demo ? "is-demo" : "is-official"}" aria-live="polite">
      <div class="registration-result-head">
        <div>
          <p class="registration-result-kicker">${demo ? "LOCAL PREVIEW" : "REGISTRATION CONFIRMED"}</p>
          <h3>${demo ? "Your preview is ready." : "You're officially in."}</h3>
          <p>${esc(successLine)}</p>
        </div>
        <span class="registration-result-mark" aria-hidden="true">${demo ? "DEMO" : "✓"}</span>
      </div>
      <div class="registration-code-panel">
        <div><span class="pass-label">YOUR PARTICIPANT ID</span><strong class="registration-code">${esc(code)}</strong></div>
        <button type="button" class="btn btn--soft" data-copy-registration-code>Copy ID</button>
      </div>
      <div class="registration-certificate-preview">
        <img src="${image}" alt="${demo ? "Demo preview " : ""}${esc(participantType === "Staff" ? "certificate of appreciation" : "certificate of participation")} for ${esc(name)}" />
      </div>
      <div class="registration-result-actions">
        <button type="button" class="btn btn--soft" data-download-registration-certificate>Download certificate</button>
        <a class="btn btn--ghost" href="${nextPath}">${nextLabel} →</a>
      </div>
      ${note ? `<p class="registration-result-note">${esc(note)}</p>` : ""}
      ${demo ? '<p class="registration-demo-warning">DEMO ONLY · This sample ID is not registered, cannot be used to log in and will not appear in the live directory.</p>' : ""}
    </section>`;
  slot.hidden = false;
  syncNav(currentPath());
  slot.querySelector("[data-copy-registration-code]")?.addEventListener("click", () => copyText(code, demo ? "Demo participant ID" : "Participant ID"));
  slot.querySelector("[data-download-registration-certificate]")?.addEventListener("click", () => {
    const safeCode = String(code).replace(/[^A-Za-z0-9-]/g, "");
    downloadFile(`unvi-certificate-${safeCode}.svg`, svg, "image/svg+xml;charset=utf-8");
    toast("Certificate downloaded.", "success", 3500);
  });
  slot.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "nearest" });
}

async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); toast(`${label} copied.`, "success", 2200); }
  catch { toast("Couldn't copy automatically — please select and copy it manually.", "error", 4000); }
}

/* ---------- SESSION ---------- */
const SESSION_KEY = "sawa.session";
function saveSession(code, token) {
  const value = JSON.stringify({ code, token });
  // Keep the memory pass on this device so My Memories opens directly next time.
  // The visible Sign out action clears both stores on shared devices.
  try { localStorage.setItem(SESSION_KEY, value); } catch { /* storage unavailable */ }
  try { sessionStorage.setItem(SESSION_KEY, value); } catch { /* storage unavailable */ }
}
function loadSession() {
  try {
    const persistent = localStorage.getItem(SESSION_KEY);
    const raw = persistent || sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || typeof p.code !== "string" || typeof p.token !== "string") return null;
    // Migrate existing tab-only sessions to persistent same-device access.
    if (!persistent) {
      try { localStorage.setItem(SESSION_KEY, raw); } catch { /* storage unavailable */ }
    }
    return p;
  } catch { return null; }
}
function clearSession() {
  try { localStorage.removeItem(SESSION_KEY); } catch { /* unavailable */ }
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* unavailable */ }
}

const GALLERY_VISITOR_KEY = "unvi.gallery.visitor.v1";
function getGalleryVisitorKey() {
  try {
    let key = localStorage.getItem(GALLERY_VISITOR_KEY);
    if (!key || !/^[A-Za-z0-9_-]{20,64}$/.test(key)) {
      key = `unvi_v_${crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)}`;
      localStorage.setItem(GALLERY_VISITOR_KEY, key);
    }
    return key;
  } catch {
    try {
      let key = sessionStorage.getItem(GALLERY_VISITOR_KEY);
      if (!key) {
        key = `unvi_v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
        sessionStorage.setItem(GALLERY_VISITOR_KEY, key);
      }
      return key;
    } catch {
      return `unvi_v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    }
  }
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
const OFFLINE_MSG = "The club isn't connected to its Neon backend yet. Please try again later.";

async function currentAccessToken() {
  if (!sb) return "";
  try {
    const { data } = await sb.auth.getSession();
    return data?.session?.access_token || "";
  } catch {
    return "";
  }
}

async function readApiResponse(res, fallback) {
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON response */ }
  if (!res.ok) {
    const error = new Error(data.error || fallback || "Something went wrong. Please try again.");
    error.status = res.status;
    throw error;
  }
  return data;
}

async function invoke(name, body, timeout = 20000) {
  if (!configured) throw new Error(OFFLINE_MSG);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const token = await currentAccessToken();
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}/${name}`, {
      method: "POST", headers, body: JSON.stringify(body || {}), signal: ctrl.signal
    });
    return await readApiResponse(res, "The server request failed.");
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("The server took too long. Please try again.");
    throw err;
  } finally { clearTimeout(timer); }
}

async function invokeForm(name, formData, timeout = 60000) {
  if (!configured) throw new Error(OFFLINE_MSG);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const token = await currentAccessToken();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}/${name}`, {
      method: "POST", headers, body: formData, signal: ctrl.signal
    });
    return await readApiResponse(res, "Upload failed. Please try again.");
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("The upload took too long. Please try again.");
    throw err;
  } finally { clearTimeout(timer); }
}

async function optimizePhotoFile(file) {
  if (!file || !file.type?.startsWith("image/") || file.size < 1200000 ||
      typeof createImageBitmap !== "function") return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const maxEdge = 2560;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    if (scale === 1 && file.size < 2400000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    const optimized = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", .86));
    if (!optimized || optimized.size >= file.size) return file;
    const name = String(file.name || "memory").replace(/\.[^.]+$/, "") + ".webp";
    return new File([optimized], name, { type: "image/webp", lastModified: file.lastModified || Date.now() });
  } catch {
    return file;
  } finally {
    bitmap?.close?.();
  }
}

async function presignAndUpload(uploadKind, files, metadata = {}) {
  if (!configured) throw new Error(OFFLINE_MSG);
  if (!Array.isArray(files) || !files.length) throw new Error("Choose a file first.");
  const uploadFiles = await Promise.all(files.map(optimizePhotoFile));
  const token = await currentAccessToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const requestBody = {
    upload_kind: uploadKind,
    files: uploadFiles.map((file) => ({ name: file.name, type: file.type, size: file.size })),
    ...metadata
  };
  const signed = await fetch(`${API_BASE}/presign-upload`, {
    method: "POST", headers, body: JSON.stringify(requestBody)
  });
  const prepared = await readApiResponse(signed, "Couldn't prepare the upload.");
  const uploads = prepared.uploads || [];
  if (uploads.length !== files.length) throw new Error("The upload service returned an incomplete batch.");
  const results = await Promise.all(uploads.map(async (upload, index) => {
    const file = uploadFiles[index];
    let put;
    try {
      put = await fetch(upload.upload_url, {
        method: upload.method || "PUT",
        headers: upload.headers || { "Content-Type": file.type },
        body: file,
        mode: "cors",
        credentials: "omit"
      });
    } catch (error) {
      const reason = error?.name === "TypeError"
        ? "The browser could not complete the direct-storage request. Check your connection and try again."
        : (error?.message || "The storage request was interrupted.");
      throw new Error(`${file.name || "File"} could not reach private storage. ${reason}`);
    }
    if (!put.ok) {
      let detail = "";
      try { detail = await put.text(); } catch { /* empty */ }
      throw new Error(`${file.name || "File"} couldn't be uploaded to private storage (${put.status}). ${detail.slice(0, 180)}`);
    }
    return upload;
  }));
  return { ...prepared, uploads: results };
}

const api = {
  register: (payload) => invoke("register-participant", payload),
  uploadPortrait: async ({ code, token, file }) => {
    const prepared = await presignAndUpload("portrait", [file], { participant_code: code, manage_token: token });
    return invoke("upload-photo", {
      action: "confirm_uploads", participant_code: code, manage_token: token,
      intent_ids: prepared.uploads.map((item) => item.intent_id)
    });
  },
  removePortrait: ({ code, token }) => invoke("upload-photo", { action: "remove", participant_code: code, manage_token: token }),
  gallery: (params) => invoke("public-gallery", params),

  manage: ({ code, token, ...rest }) => invoke("manage-participant", { participant_code: code, manage_token: token, ...rest }),
  staffWall: (payload) => invoke("staff-wall", payload),
  createGroup: async ({ code, token, files, codes }) => {
    // One presign request plus parallel signed-storage PUTs removes the slow
    // per-file preparation cycle. Keep confirmations sequential because the
    // current quota ledger is updated by read/modify/write inside that route.
    const prepared = await presignAndUpload("group", files, {
      participant_code: code, manage_token: token, codes: codes || []
    });
    const saved = [];
    const failures = [];
    for (let index = 0; index < prepared.uploads.length; index += 1) {
      try {
        const result = await invoke("group-photos", {
          action: "confirm_create", participant_code: code, manage_token: token,
          intent_id: prepared.uploads[index].intent_id
        });
        saved.push({ name: files[index].name, ...result });
      } catch (error) {
        failures.push({ name: files[index].name, message: error?.message || "Upload failed." });
      }
    }
    if (!saved.length) throw new Error(failures[0]?.message || "Couldn't save the group photos.");
    return {
      success: true,
      saved: saved.length,
      total: files.length,
      invited: Math.max(0, ...saved.map((item) => Number(item.invited || 0))),
      failures
    };
  },
  group: ({ code, token, ...rest }) => invoke("group-photos", { participant_code: code, manage_token: token, ...rest }),
  like: (media_id, visitor_key) => invoke("public-gallery", { action: "like", media_id, visitor_key }),
  unlike: (media_id, visitor_key) => invoke("public-gallery", { action: "unlike", media_id, visitor_key }),
  report: ({ media_id, reason, details, visitor_key }) => invoke("public-gallery", { action: "report", media_id, reason, details, visitor_key }),
  communityUpload: async ({ files, caption, name, consentToPublish }) => {
    const prepared = await invoke("community-upload", {
      action: "prepare", name: name || "", caption: caption || "",
      consent_to_publish: consentToPublish === true,
      files: files.map((file) => ({ name: file.name, type: file.type, size: file.size }))
    });
    const uploads = prepared.uploads || [];
    if (uploads.length !== files.length) throw new Error("The upload service returned an incomplete batch.");
    await Promise.all(uploads.map(async (upload, index) => {
      const file = files[index];
      let result;
      try {
        result = await fetch(upload.upload_url, {
          method: upload.method || "PUT",
          headers: upload.headers || { "Content-Type": file.type },
          body: file, mode: "cors", credentials: "omit"
        });
      } catch {
        throw new Error(file.name + " couldn't reach private storage. Check your connection and try again.");
      }
      if (!result.ok) throw new Error(file.name + " couldn't be uploaded (" + result.status + ").");
    }));
    return invoke("community-upload", { action: "confirm", intent_ids: uploads.map((upload) => upload.intent_id) });
  },
  uploadGalleryBatch: async ({ code, token, files, caption }) => {
    const prepared = await presignAndUpload("gallery", files, {
      participant_code: code, manage_token: token, caption: caption || ""
    });
    return invoke("upload-photo", {
      action: "confirm_uploads", participant_code: code, manage_token: token,
      intent_ids: prepared.uploads.map((item) => item.intent_id)
    });
  },
  listMyUploads: ({ code, token }) => invoke("upload-photo", { action: "list_mine", participant_code: code, manage_token: token }),
  removeMedia: ({ code, token, media_id }) => invoke("upload-photo", { action: "remove_media", participant_code: code, manage_token: token, media_id }),
  uploadSettings: () => invoke("public-gallery", { type: "settings" })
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

/* ---------- STEP CARDS ---------- */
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
  heart: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21C12 21 3 13.5 3 8.5C3 5.42 5.42 3 8.5 3C10.24 3 11.91 3.81 12 5C12.09 3.81 13.76 3 15.5 3C18.58 3 21 5.42 21 8.5C21 13.5 12 21 12 21Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  flag: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="4" y1="22" x2="4" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  crest: `<svg viewBox="0 0 64 64" class="dossier-seal" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="none" stroke="#C9A46A" stroke-width="1.2"/><circle cx="32" cy="32" r="24" fill="none" stroke="#C9A46A" stroke-width=".7" opacity=".6"/><path d="M22 44 C14 34 16 22 26 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M42 44 C50 34 48 22 38 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M32 20 C33 27 36 30 43 31 C36 32 33 35 32 42 C31 35 28 32 21 31 C28 30 31 27 32 20 Z" fill="#C9A46A" opacity=".85"/></svg>`,
  crestSmall: `<svg viewBox="0 0 64 64" class="recognition-seal" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="none" stroke="#A9814F" stroke-width="1.2"/><path d="M22 44 C14 34 16 22 26 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M42 44 C50 34 48 22 38 16" fill="none" stroke="#9DB29B" stroke-width="2" stroke-linecap="round"/><path d="M32 20 C33 27 36 30 43 31 C36 32 33 35 32 42 C31 35 28 32 21 31 C28 30 31 27 32 20 Z" fill="#A9814F" opacity=".8"/></svg>`,
  portrait: `<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="6" width="48" height="52" rx="2" fill="#FAF7F0" stroke="rgba(169,129,79,.5)"/><rect x="14" y="12" width="36" height="34" fill="#DCE3D6"/><path d="M14 40 L26 30 L36 36 L46 26 L50 30 L50 46 L14 46 Z" fill="#B9C6B4"/><circle cx="27" cy="22" r="4" fill="#9DB29B"/></svg>`
};

/* ---------- FLUID BACKGROUND ---------- */
function mountFluid() {
  // The old site mounted a faint fixed Three.js watermark behind every page.
  // The new 3D experience lives visibly inside the home hero.
  document.body.classList.add("living-archive");
}

/* ---------- BRAND / FOOTER / NAV ---------- */
function brandMark() {
  const wrap = document.createElement("div");
  wrap.className = "brand-mark";
  wrap.innerHTML = `
    <img class="brand-symbol" alt="Official institutional logo" />
    <div class="brand-fallback" hidden>
      <span class="brand-word">UNVI <em>2K26</em></span>
      <span class="brand-club">THE MEMORY CLUB</span>
    </div>
    <span class="brand-years">${BRAND.years}</span>`;
  const img = wrap.querySelector(".brand-symbol");
  const fb = wrap.querySelector(".brand-fallback");
  if (LOGO_PATH) {
    img.src = LOGO_PATH;
    fb.hidden = true;
  } else {
    img.hidden = true;
    fb.hidden = false;
  }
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
    <a href="#/memories">My Memories</a>`;
  f.appendChild(nav);
  const note = document.createElement("p");
  note.className = "footer-note";
  note.textContent = "Phone numbers are not collected. Photos are stored privately and shown only with consent.";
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
    <a class="nav-brand" href="#/">UNVI <em>2K26</em></a>
    <nav class="nav-links" aria-label="Primary">
      ${NAV_LINKS.map((l) => `<a href="#${l.path}" data-nav="${l.path}">${l.label}</a>`).join("")}
    </nav>
    <a class="nav-cta" href="#/student">Join the club</a>`;
  return nav;
}

function syncNav(path) {
  const base = path.startsWith("/student") ? "/student" : path.startsWith("/faculty") ? "/faculty" : path;
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("is-active", a.dataset.nav === base));

  // Once a participant has registered, never send them back through registration
  // when they use the prominent navigation action.
  const cta = document.querySelector(".nav-cta");
  if (cta) {
    const hasSession = Boolean(loadSession());
    const registrationRoute = path.startsWith("/student") || path.startsWith("/faculty");
    if (hasSession) {
      cta.href = "#/memories";
      cta.textContent = "My Memories";
      cta.hidden = false;
    } else if (registrationRoute) {
      cta.hidden = true;
    } else {
      cta.href = "#/student";
      cta.textContent = "Join the club";
      cta.hidden = false;
    }
  }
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
  document.title = r.meta.title ? `${r.meta.title} — UNVI 2K26` : "UNVI 2K26 — The Memory Club";
  syncNav(path);

  if (typeof pageCleanup === "function") { try { pageCleanup(); } catch { /* ignore */ } pageCleanup = null; }

  // Route changes should never wait on an exit animation. Render immediately,
  // then use a short non-blocking entrance cue for the new page.
  outlet.innerHTML = "";
  pageCleanup = r.handler(outlet) || null;
  window.scrollTo(0, 0);

  if (!reduced()) {
    try {
      outlet.animate(
        [{ opacity: 0, transform: "translateY(7px)" }, { opacity: 1, transform: "translateY(0)" }],
        { duration: 170, easing: "cubic-bezier(.2,.7,.2,1)" }
      );
    } catch { /* interrupted */ }
  }
}

/* ---------- PHOTO PICKER ---------- */
function createPhotoPicker({ variant = "student", multiple = false, credit = "", allowVideo = multiple, participantStorage = false } = {}) {
  const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
  const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
  const ACCEPT = allowVideo ? [...PHOTO_TYPES, ...VIDEO_TYPES] : PHOTO_TYPES;
  const formal = variant === "faculty";
  let files = [];
  let urls = [];

  const root = document.createElement("div");
  root.className = "envelope" + (formal ? " envelope--formal" : "");
  root.dataset.state = "empty";
  root.innerHTML = `
    <div class="envelope-flap" aria-hidden="true"></div>
    <div class="envelope-body"><div class="envelope-inner">
      <div class="envelope-empty" data-p="empty">
        ${formal ? ART.portrait : ART.sleeve}
        <p class="envelope-title">${formal ? (allowVideo ? "Add a portrait or short video" : "Add a portrait for the staff gallery") : (multiple ? (allowVideo ? "Add photos and videos to your memory sleeve" : "Slip photos into your memory sleeve") : (allowVideo ? "Slip a photo or short video into your memory sleeve" : "Slip a photo into your memory sleeve"))}</p>
        <p class="envelope-hint">${multiple ? (allowVideo ? (participantStorage ? "Up to 5 files per batch · repeat batches are welcome within your 1 GB personal storage allowance · JPG, PNG, WebP, MP4, WebM, MOV" : "Up to 5 files per batch · repeat batches are welcome · JPG, PNG, WebP, MP4, WebM, MOV") : "Up to 5 group photos · JPG, PNG or WebP · up to 50 MB each") : (allowVideo ? "Photos up to 50 MB · videos up to 200 MB (MP4, WebM, MOV) · optional" : "JPG, PNG or WebP · up to 50 MB · optional")}</p>
        ${MEDIA_UPLOADS_PAUSED
          ? `<p class="envelope-hint upload-paused-note" role="status">Photo and video uploads are temporarily paused while private storage is restored. You can still finish registration and receive your participant ID and memory card. Keep your ID so media can be added later in My Memories.</p>`
          : `<div class="envelope-actions">
              <button type="button" class="btn btn--soft" data-act="device">${multiple ? (allowVideo ? "Choose files" : "Choose photos") : (allowVideo ? "Choose photo or video" : "Choose from device")}</button>
              ${!multiple ? `<button type="button" class="btn btn--ghost" data-act="camera">Use camera</button>` : ""}
            </div>`}
      </div>
      <div class="envelope-preview" data-p="preview" hidden>
        <div class="envelope-frame">
          <span class="envelope-tape" aria-hidden="true"></span>
          <div data-p="previewContainer"></div>
        </div>
        <div class="envelope-bar">
          <span class="envelope-filename" data-p="name"></span>
          <div class="envelope-bar-actions">
            <button type="button" class="link-btn" data-act="retake">${multiple ? "Replace" : "Replace"}</button>
            <button type="button" class="link-btn link-btn--danger" data-act="remove">Remove</button>
          </div>
        </div>
        <p class="photo-credit-line" data-p="credit" hidden></p>
      </div>
      <div class="envelope-busy" data-p="busy" hidden>
        <span class="spinner spinner--dark" aria-hidden="true"></span><span>Sending your photo…</span>
      </div>
      <p class="envelope-error" data-p="err" role="alert"></p>
    </div></div>
    <input type="file" accept="${ACCEPT.join(",")}" data-r="device" ${multiple ? "multiple" : ""} hidden />
    ${!multiple ? `<input type="file" accept="image/*" capture="environment" data-r="camera" hidden />` : ""}`;

  const p = {
    empty: root.querySelector('[data-p="empty"]'),
    preview: root.querySelector('[data-p="preview"]'),
    busy: root.querySelector('[data-p="busy"]'),
    previewContainer: root.querySelector('[data-p="previewContainer"]'),
    name: root.querySelector('[data-p="name"]'),
    err: root.querySelector('[data-p="err"]'),
    credit: root.querySelector('[data-p="credit"]'),
    device: root.querySelector('[data-r="device"]'),
    camera: root.querySelector('[data-r="camera"]')
  };

  if (multiple) p.previewContainer.classList.add("envelope-preview-grid");

  let creditLabel = String(credit || "").trim();
  function updateCredit() {
    if (!p.credit) return;
    p.credit.textContent = creditLabel ? "— " + creditLabel : "";
    p.credit.hidden = !creditLabel;
  }
  updateCredit();

  const size = (b) => b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`;
  
  function state(s) {
    root.dataset.state = s;
    p.empty.hidden = s !== "empty";
    p.preview.hidden = s !== "preview";
    p.busy.hidden = s !== "busy";
  }
  
  function revoke() {
    urls.forEach(URL.revokeObjectURL);
    urls = [];
  }

  function showPreview() {
    revoke();
    urls = files.map(URL.createObjectURL);
    p.previewContainer.innerHTML = urls.map((url, i) => {
      const f = files[i];
      const isVideo = f.type.startsWith("video/");
      return isVideo 
        ? `<video src="${url}" controls preload="metadata" playsinline style="max-height:280px;width:100%;object-fit:cover;border-radius:2px;margin-bottom:8px"></video>`
        : `<img class="is-in" src="${url}" alt="Preview ${i + 1}" style="max-height:280px;width:100%;object-fit:cover;border-radius:2px;margin-bottom:8px" />`;
    }).join("");
    p.name.textContent = files.length === 1 ? `${files[0].name} · ${size(files[0].size)}` : `${files.length} files · ${size(files.reduce((n, f) => n + f.size, 0))}`;
    state("preview");
    p.err.textContent = "";
    updateCredit();
  }

  function pick(selected) {
    if (!selected || selected.length === 0) return;
    files = Array.from(selected);
    const reject = (message) => {
      files = [];
      revoke();
      p.previewContainer.innerHTML = "";
      p.name.textContent = "";
      p.device.value = "";
      if (p.camera) p.camera.value = "";
      state("empty");
      p.err.textContent = message;
    };
    if (files.length > 5) { reject("Maximum 5 files per batch. You can send another batch right after."); return; }
    for (const f of files) {
      if (!ACCEPT.includes(f.type)) { reject(`${f.name}: unsupported file type.`); return; }
      if (f.size === 0) { reject(`${f.name}: that file is empty.`); return; }
      if (f.type.startsWith("image/") && f.size > 52428800) { reject(`${f.name}: photos must be under 50 MB.`); return; }
      if (f.type.startsWith("video/") && f.size > 209715200) { reject(`${f.name}: videos must be under 200 MB.`); return; }
    }
    showPreview();
  }

  function reset() {
    revoke();
    files = [];
    p.previewContainer.innerHTML = "";
    p.device.value = "";
    if (p.camera) p.camera.value = "";
    state("empty");
    p.err.textContent = "";
  }

  p.device.addEventListener("change", (e) => pick(e.target.files));
  if (p.camera) p.camera.addEventListener("change", (e) => pick(e.target.files ? [e.target.files[0]] : []));
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "device") p.device.click();
    if (b.dataset.act === "camera" && p.camera) p.camera.click();
    if (b.dataset.act === "retake") { p.device.value = ""; p.device.click(); }
    if (b.dataset.act === "remove") reset();
  });

  return {
    element: root,
    getFile: () => files[0] || null,
    getFiles: () => files,
    clear: reset,
    setBusy: (b) => state(b ? "busy" : (files.length > 0 ? "preview" : "empty")),
    setCredit: (value) => { creditLabel = String(value || "").trim(); updateCredit(); },
    destroy: revoke
  };
}

/* ---------- IDENTITY CARD ---------- */
function createIdentityCard({ title, message, name, campus, batch, photoUrl, mediaType }) {
  const card = document.createElement("article");
  card.className = "identity-card";
  card.setAttribute("aria-label", "Your interactive memory card");
  const place = [campus, batch].filter(Boolean).map(esc).join(" · ");
  const media = photoUrl
    ? (mediaType === "video"
      ? `<video src="${esc(photoUrl)}" controls playsinline muted preload="metadata" aria-label="Your memory video"></video>`
      : `<img src="${esc(photoUrl)}" alt="Your memory portrait" loading="eager" decoding="async" fetchpriority="high" />`)
    : ART.star;
  card.innerHTML = `
    <div class="identity-card-inner">
      <section class="identity-card-face identity-card-front">
        <div class="identity-foil" aria-hidden="true"></div>
        <header class="identity-head"><span>THE MEMORY CLUB</span><span>UNVI 2K26</span></header>
        <div class="identity-photo">${media}</div>
        <p class="identity-title">${esc(title || "THE MEMORY MAKER")}</p>
        <h2 class="identity-name">${esc(name || "You")}</h2>
        <p class="identity-message">${esc(message || "You turned random moments into core memories.")}</p>
        <footer class="identity-foot"><span>${place}</span><span>YOUR MEMORY</span></footer>
      </section>
      <section class="identity-card-face identity-card-back" aria-hidden="true">
        <div class="identity-back-orbit" aria-hidden="true"></div>
        <p class="identity-back-kicker">UNVI 2K26 · THE LIVING ARCHIVE</p>
        <div class="identity-back-seal">${ART.crest}</div>
        <h2>YOUR STORY<br/><em>IS PART OF OURS.</em></h2>
        <p>Keep the people. Keep the places. Keep the little things that became everything.</p>
        <footer><span>FOUR CAMPUSES</span><span>2025 — 2027</span></footer>
      </section>
    </div>`;
  return card;
}
async function prepareCardMedia(card) {
  const image = card.querySelector(".identity-photo img");
  if (image) {
    image.loading = "eager";
    image.decoding = "async";
    try {
      if (image.complete && image.naturalWidth > 0) await image.decode();
      else await Promise.race([image.decode(), wait(3500)]);
    } catch { /* Keep the card usable if a portrait cannot be decoded. */ }
  }
  const video = card.querySelector(".identity-photo video");
  if (video && video.readyState < 2) {
    video.preload = "auto";
    video.load();
    await Promise.race([
      new Promise((resolve) => {
        video.addEventListener("loadeddata", resolve, { once: true });
        video.addEventListener("error", resolve, { once: true });
      }),
      wait(2500)
    ]);
  }
}

/* ---------- RECOGNITION CERTIFICATE ---------- */
function createRecognition({ name, role, department, campus, code, photoUrl, mediaType }) {
  const el = document.createElement("article");
  el.className = "recognition";
  el.setAttribute("aria-label", "Certificate of recognition");
  const media = photoUrl
    ? (mediaType === "video"
      ? `<video src="${esc(photoUrl)}" controls playsinline muted preload="metadata" aria-label="Staff memory video"></video>`
      : `<img src="${esc(photoUrl)}" alt="Portrait" />`)
    : ART.portrait;
  el.innerHTML = `
    <div class="recognition-foil" aria-hidden="true"></div>
    ${ART.crestSmall}
    <div class="recognition-photo">${media}</div>
    <p class="recognition-eyebrow">IN RECOGNITION OF</p>
    <h2 class="recognition-name">${esc(name)}</h2>
    <p class="recognition-role">${esc([role, department].filter(Boolean).join(" · "))}</p>
    <div class="recognition-rule" aria-hidden="true"></div>
    <p class="recognition-copy">For the patience, the extra hours and the quiet belief in students that never appears on a timetable. UNVI 2K26 remembers the people who made it possible.</p>
    <footer class="recognition-foot">
      <span>${esc(campus)}</span>
      <span>${esc(code)}</span>
      <span>${BRAND.years}</span>
    </footer>`;
  return el;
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
  pouch.show();
  if (reduced()) {
    pouch.close();
    pouch.seal();
    card.classList.add("is-stowed");
    done();
    return;
  }

  // Reveal the fully decoded card, then let it settle straight into the sleeve.
  // Avoid viewport-to-viewport transforms; those caused mobile layout jumps.
  pouch.open();
  card.style.zIndex = "4";
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  card.classList.remove("is-stowed");
  await wait(460);
  card.classList.add("is-stowed");
  card.style.zIndex = "2";
  await wait(340);
  pouch.close();
  await wait(90);
  pouch.seal();
  done();
}

async function mountMemoryCardExperience(root, details) {
  const stage = root.querySelector("#cardStage");
  const toggle = root.querySelector("#cardToggle");
  const hint = root.querySelector("[data-memory-card-hint]");
  if (!stage || !toggle) return;

  stage.classList.add("memory-card-stage--interactive");
  const aura = document.createElement("div");
  aura.className = "memory-card-aura";
  aura.setAttribute("aria-hidden", "true");
  stage.appendChild(aura);

  const card = createIdentityCard(details);
  stage.appendChild(card);
  void prepareCardMedia(card).catch(() => {});

  let flipped = false;
  let alive = true;
  const reducedMotion = reduced();
  const reveal = () => {
    if (!alive || !card.isConnected) return;
    card.classList.add("is-revealed");
    toggle.hidden = false;
    toggle.disabled = false;
    toggle.textContent = "Turn your memory card over";
    if (hint) hint.textContent = "Your card is ready. Move your pointer or finger to tilt it, then turn it over to see the other side.";
  };
  requestAnimationFrame(() => requestAnimationFrame(reveal));

  const setTilt = (event) => {
    if (reducedMotion || flipped) return;
    const rect = stage.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(1, rect.width);
    const y = (event.clientY - rect.top) / Math.max(1, rect.height);
    card.style.setProperty("--card-tilt-x", `${(x - .5) * 13}deg`);
    card.style.setProperty("--card-tilt-y", `${(.5 - y) * 10}deg`);
    card.classList.add("is-interacting");
  };
  const resetTilt = () => {
    card.style.setProperty("--card-tilt-x", "0deg");
    card.style.setProperty("--card-tilt-y", "0deg");
    card.classList.remove("is-interacting");
  };
  stage.addEventListener("pointermove", setTilt, { passive: true });
  stage.addEventListener("pointerleave", resetTilt, { passive: true });

  toggle.addEventListener("click", () => {
    if (!alive) return;
    flipped = !flipped;
    card.classList.toggle("is-flipped", flipped);
    resetTilt();
    toggle.textContent = flipped ? "Return to the front of your card" : "Turn your memory card over";
    if (hint) hint.textContent = flipped
      ? "A little reminder: your story is part of the shared archive."
      : "There it is — your place in the UNVI story.";
  });

  return () => {
    alive = false;
    stage.removeEventListener("pointermove", setTilt);
    stage.removeEventListener("pointerleave", resetTilt);
  };
}
function mountCertificate(root, registration) {
  const slot = root.querySelector("#certificateSlot");
  if (!slot) return;
  const svg = registrationCertificateSvg({ ...registration, demo: false });
  const image = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const safeCode = String(registration.code || "").replace(/[^A-Za-z0-9-]/g, "");
  slot.innerHTML = `
    <section class="certificate-keepsake reveal" aria-label="Your UNVI certificate">
      <div class="certificate-keepsake-head">
        <span class="certificate-sparkle" aria-hidden="true">✦</span>
        <div>
          <p class="eyebrow">A LITTLE SOMETHING TO KEEP</p>
          <h2>Your UNVI keepsake certificate</h2>
          <p>Because you were part of the story. Save it, share it, and keep the memory.</p>
        </div>
      </div>
      <div class="registration-certificate-preview">
        <img src="${image}" alt="${esc(registration.participantType === "Staff" ? "Certificate of appreciation" : "Certificate of participation")} for ${esc(registration.name)}" />
      </div>
      <div class="certificate-keepsake-actions">
        <button type="button" class="btn btn--soft" data-download-keepsake>Download my certificate ↓</button>
      </div>
    </section>`;
  slot.querySelector("[data-download-keepsake]")?.addEventListener("click", () => {
    downloadFile(`unvi-certificate-${safeCode}.svg`, svg, "image/svg+xml;charset=utf-8");
    toast("Your certificate is saved. A little UNVI memory 💗", "success", 3500);
  });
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
    <details class="private-pass-details">
      <summary>Need your recovery key for another device?</summary>
      <p>Download a private backup for account recovery. Keep it to yourself; your participant ID is the only part friends need.</p>
      <div class="pass-row">
        <div style="min-width:0;flex:1"><span class="pass-label">PRIVATE RECOVERY KEY</span>
          <span class="pass-value pass-value--token" data-token-text data-shown="false">••••••••••••••••••••••••••••</span>
        </div>
        <div class="pass-actions"><button type="button" class="link-btn" data-reveal-token>Show</button></div>
      </div>
      <div class="pass-actions"><button type="button" class="btn btn--soft" data-download-pass>Download private backup</button></div>
    </details>
    <p class="pass-warning">Your memory stays open on this device. Save the private backup only when you may need to restore access elsewhere.</p>
  </section>`;
}

function wirePassPanel(root, { code, token, profileLines, filename }) {
  root.querySelector('[data-copy="code"]')?.addEventListener("click", () => copyText(code, "Participant ID"));
  root.querySelector('[data-copy="token"]')?.addEventListener("click", () => copyText(token, "Recovery key"));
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
      "UNVI 2K26 — THE MEMORY CLUB", "Your memory pass", "================================",
      ...profileLines, "",
      `Private recovery key: ${token}`, "",
      "Keep this file private. The participant ID is public and can be shared",
      "so friends can link you in group photos. The private pass key is yours only —",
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
      <p class="page-sub reveal">Your participant ID is shareable; your 4-digit PIN is the private key that opens your photos, permissions and My Memories on a new device.</p>
    </div>
    <form class="panel gate reveal" id="gate">
      <div class="field" data-field="code">
        <label class="field-label" for="g-code">Participant ID</label>
        <input class="input" id="g-code" name="code" placeholder="UNVI-260001" maxlength="20" autocapitalize="characters" />
        <p class="error-text" data-error="code"></p>
      </div>
      <div class="field" data-field="password">
        <label class="field-label" for="g-password">Your 4-digit PIN</label>
        <input class="input pin-input" id="g-password" name="password" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="current-password" placeholder="••••" aria-label="4-digit PIN" />
        <p class="error-text" data-error="password"></p>
      </div>
      <details class="private-pass-details" style="margin:12px 0">
        <summary>Using an older registration? Use your recovery key</summary>
        <div class="field" data-field="token" style="margin-top:14px">
          <label class="field-label" for="g-token">Older private recovery key</label>
          <input class="input" id="g-token" name="token" placeholder="unvi_mt_…" autocomplete="off" />
          <p class="error-text" data-error="token"></p>
        </div>
      </details>
      <p class="form-error" id="gateError" role="alert"></p>
      <button class="btn-submit" type="submit" id="gateBtn"><span id="gateLabel">Open my shelf</span></button>
      <p class="submit-note">The PIN protects your private shelf on other devices. This device stays remembered until you sign out. Older accounts can use their recovery key to set a new PIN.</p>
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
    const password = root.querySelector("#g-password").value;
    let bad = false;
    if (!CODE_RE.test(code)) {
      root.querySelector('[data-error="code"]').textContent = "Format looks like UNVI-260001.";
      root.querySelector('[data-field="code"]').classList.add("has-error");
      bad = true;
    }
    if (!password && !TOKEN_RE.test(token)) {
      root.querySelector('[data-error="token"]').textContent = "Enter your 4-digit PIN, or use the recovery key from an older registration.";
      root.querySelector('[data-field="token"]').classList.add("has-error");
      bad = true;
    }
    if (password && !/^\d{4}$/.test(password)) {
      root.querySelector('[data-error="password"]').textContent = "Enter exactly 4 digits.";
      root.querySelector('[data-field="password"]').classList.add("has-error");
      bad = true;
    }
    if (bad) return;

    btn.disabled = true;
    label.textContent = "Opening…";
    try {
      if (password) {
        const result = await api.manage({ code, action: "authenticate", password });
        saveSession(code, result.manage_token);
      } else {
        await api.manage({ code, token, action: "lookup" });
        saveSession(code, token);
      }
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
    btn.disabled = b;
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



/* ---------- PAGE: WELCOME ---------- */
function renderWelcome(root) {
  const hasSession = Boolean(loadSession());
  root.innerHTML = `
  <div class="page archive-home">
    <section class="archive-hero archive-hero--cinematic">
      <div class="archive-hero-copy">
        <p class="archive-kicker reveal"><span>UNVI 2K26</span><i aria-hidden="true"></i><span>THE LIVING ARCHIVE</span></p>
        <h1 class="archive-title reveal">WE WERE HERE.<em>WE MADE IT MATTER.</em></h1>
        <p class="archive-lede reveal">Four campuses. Countless moments. One world that keeps them alive. Step inside the people, places and days that made these years ours.</p>
        <div class="archive-actions reveal">
          <a class="btn btn--primary archive-primary-cta" href="${hasSession ? "#/memories" : "#/student"}">${hasSession ? "Open my memory card" : "Create your memory card"} <span aria-hidden="true">↗</span></a>
          <a class="archive-inline-link" href="#/gallery">Enter the gallery</a>
        </div>
        <div class="archive-hero-stats reveal" aria-label="Archive details">
          <div><strong>04</strong><span>CAMPUSES</span></div>
          <div><strong>2K26</strong><span>ONE SHARED STORY</span></div>
          <div><strong>∞</strong><span>MEMORIES</span></div>
        </div>
        <p class="home-staff-link reveal">Faculty and staff? <a href="#/faculty">Your chapter belongs here too ↗</a></p>
      </div>

      <div class="archive-visual-column">
        <div class="archive-scene-frame">
          <div class="archive-scene-stage" id="archiveWorld" aria-label="Interactive three-dimensional memory world">
            <div class="archive-scene-topline"><span>THE MEMORY UNIVERSE</span><span>01 <i></i> 03</span></div>
            <div class="archive-scene-fallback-card archive-scene-fallback-card--back" aria-hidden="true"><span>OUR PLACES</span></div>
            <div class="archive-scene-fallback-card archive-scene-fallback-card--front" aria-hidden="true"><span>OUR PEOPLE</span></div>
            <div class="archive-scene-hint" aria-hidden="true"><span class="archive-scene-hint-dot"></span> DRAG TO ROTATE · TAP TO REVEAL</div>
            <button class="archive-scene-control" type="button" data-scene-next aria-label="Explore the next memory"><span>Explore the next memory</span><b aria-hidden="true">↗</b></button>
          </div>
          <div class="archive-scene-caption"><span>01 / A LIVING COLLECTION</span><span>2025 — 2027</span></div>
        </div>
        <div class="archive-visual-note" aria-hidden="true"><span>KEEP</span><i></i><span>REVISIT</span><i></i><span>SHARE</span></div>
      </div>
      <div class="archive-hero-bottomline"><span>BENZ CIRCLE</span><span>HT LINE</span><span>NOVOTEL</span><span>EDUPUGALLU</span><span>EST. 2025 — 2027</span></div>
    </section>

    <section class="archive-index" aria-labelledby="archive-index-title">
      <div class="archive-section-heading">
        <div><p class="eyebrow">CHOOSE YOUR NEXT CHAPTER</p><h2 id="archive-index-title">There is more to <em>discover.</em></h2></div>
        <p>Move through the archive the way you remember it: with your people, your places and the moments in between.</p>
      </div>
      <div class="archive-index-grid">
        <a class="archive-index-card archive-index-card--feature" href="#/gallery">
          <span class="archive-index-num">01 / THE OPEN ALBUM</span>
          <span class="archive-card-glyph archive-card-glyph--gallery" aria-hidden="true"><i></i><i></i><i></i></span>
          <h3>Moments worth keeping.</h3>
          <span class="archive-index-foot">Explore the gallery <b>↗</b></span>
        </a>
        <a class="archive-index-card archive-index-card--people" href="#/groups">
          <span class="archive-index-num">02 / WITH YOUR PEOPLE</span>
          <span class="archive-card-glyph archive-card-glyph--people" aria-hidden="true"><i></i><i></i><i></i></span>
          <h3>Everyone in the frame.</h3>
          <span class="archive-index-foot">Group memories <b>↗</b></span>
        </a>
        <a class="archive-index-card archive-index-card--thanks" href="#/staff-wall">
          <span class="archive-index-num">03 / WITH GRATITUDE</span>
          <span class="archive-card-glyph archive-card-glyph--thanks" aria-hidden="true"><i></i><i></i></span>
          <h3>The people who guided us.</h3>
          <span class="archive-index-foot">Appreciation wall <b>↗</b></span>
        </a>
      </div>
    </section>
    <section class="archive-closing-strip">
      <span>THE PEOPLE</span><i></i><span>THE PLACES</span><i></i><span>THE MOMENTS</span><i></i><strong>STAY WITH US.</strong>
    </section>
  </div>`;
  const sceneHost = root.querySelector("#archiveWorld");
  let sceneAlive = true;
  let disposeScene = null;
  if (sceneHost) {
    import("./immersive.js")
      .then(({ mountImmersiveStage }) => {
        if (!sceneAlive || !sceneHost.isConnected) return;
        disposeScene = mountImmersiveStage(sceneHost);
      })
      .catch((error) => {
        console.warn("[UNVI] 3D memory world unavailable; CSS artwork remains visible.", error);
        sceneHost.classList.add("archive-scene--fallback");
      });
  }
  initReveals(root);
  return () => {
    sceneAlive = false;
    disposeScene?.();
  };
}
function validateRegistrationStep(root, form, helpers, step, audience) {
  const data = new FormData(form);
  const value = (name) => String(data.get(name) || "").trim();
  const errors = [];
  const add = (field, message) => errors.push([field, message]);
  const instagram = value("instagram").replace(/^@/, "");

  if (audience === "student") {
    if (step === 0) {
      if (!value("name")) add("name", "Please tell us your name.");
      if (!CAMPUSES.includes(value("campus"))) add("campus", "Please choose your campus.");
    } else if (step === 1) {
      const level = value("level");
      const stream = value("stream");
      const cohort = value("cohort");
      if (!level) add("level", "Choose Junior, Senior or Long Term.");
      else if (!stream) add("stream", "Choose MPC or BiPC.");
      else if (!(COHORTS[level]?.[stream] || []).includes(cohort)) add("cohort", "Choose the batch that matches your category and stream.");
    } else if (step === 2 && instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) {
      add("instagram", "Use only letters, numbers, dots and underscores.");
    }
  } else {
    if (step === 0 && !CAMPUSES.includes(value("campus"))) {
      add("campus", "Please select your campus.");
    } else if (step === 1) {
      if (!value("name")) add("name", "Please enter your name.");
      if (!STAFF_ROLES.includes(value("role"))) add("role", "Please select your role.");
    } else if (step === 2 && instagram && !/^[A-Za-z0-9._]+$/.test(instagram)) {
      add("instagram", "Use only letters, numbers, dots and underscores.");
    }
  }

  if (step === 4) {
    if (!value("consent_participation")) add("consent_participation", "Please accept the participation agreement to register.");
    if (data.get("consent_social") === "on" && !instagram) add("instagram", "Social attribution needs your Instagram username.");
  }
  if (step === 5) {
    const password = String(data.get("memory_password") || "");
    const confirm = String(data.get("memory_password_confirm") || "");
    if (!/^\d{4}$/.test(password)) add("memory_password", "Choose exactly 4 digits for your PIN.");
    else if (password !== confirm) add("memory_password_confirm", "Those PINs do not match yet.");
  }

  if (errors.length) {
    helpers.clearErrors();
    errors.forEach(([field, message]) => helpers.fieldError(field, message));
    helpers.focusFirst(errors[0][0]);
    return false;
  }

  helpers.clearErrors();
  return true;
}

/* ---------- PAGE: STUDENT REGISTER ---------- */
function renderStudentRegister(root) {
  const mountedAt = Date.now();
  let currentStep = 0;
  
  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">THE STUDENT DOOR</p>
      <h1 class="page-title reveal">Let's make it <em>official.</em></h1>
      <p class="page-sub reveal">Five little minutes. Then the club hands you a title you didn't choose, and a photo sleeve with your name on it.</p>
    </div>
    ${configured ? "" : `<p class="banner"><strong>Server not connected.</strong> This form is live, but registration needs the Neon project URL and server environment to be configured before details can be saved.</p>`}
    <div class="form-layout">
      ${journeyRail(STUDENT_SECTIONS)}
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
          ${campusChoices("student")}
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--soft" id="nextBtn1">Next →</button>
          </div>
        </section>
        <section class="form-section" id="sec-batch" hidden>
          <div class="section-head"><span class="section-num">02</span><h2 class="section-title">Where do you belong?</h2></div>
          <p class="section-hint">Pick your category first — we'll only show the streams and batches that actually apply to you.</p>
          <div class="option-question" data-field="level">
            <span class="field-label">Which category are you in?</span>
            ${optionCards("level", ["Junior", "Senior", "Long Term"], "Category")}
            <p class="error-text" data-error="level"></p>
          </div>
          <div class="option-question" data-field="stream" id="streamField" hidden>
            <span class="field-label">Which stream?</span>
            ${optionCards("stream", ["MPC", "BiPC"], "Stream")}
            <p class="error-text" data-error="stream"></p>
          </div>
          <div class="option-question" data-field="cohort" id="cohortField" hidden>
            <span class="field-label">Choose your batch</span>
            <div id="cohortChoices">${optionCards("cohort", [], "Batch")}</div>
            <p class="error-text" data-error="cohort"></p>
          </div>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn2">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn2">Next →</button>
          </div>
        </section>
        <section class="form-section" id="sec-social" hidden>
          <div class="section-head"><span class="section-num">03</span><h2 class="section-title">The optional bits</h2></div>
          <p class="section-hint">Leave these blank if you'd rather not.</p>
          <div class="field" data-field="instagram">
            <label class="field-label" for="f-instagram">Instagram <span>(optional)</span></label>
            <input class="input" id="f-instagram" name="instagram" maxlength="30" placeholder="@yourusername" />
            <p class="error-text" data-error="instagram"></p>
            <p class="field-help">Needed only if you want to appear in the Common Gallery or be tagged in social media.</p>
          </div>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn3">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn3">Next →</button>
          </div>
        </section>
        <section class="form-section" id="sec-photo" hidden>
          <div class="section-head"><span class="section-num">04</span><h2 class="section-title">Your photo or short video</h2></div>
          <p class="section-hint">Optional. Add a photo or short video. It stays private unless you enable the matching gallery-sharing permission.</p>
          <div id="pickerSlot"></div>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn4">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn4">Next →</button>
          </div>
        </section>
        <section class="form-section" id="sec-consent" hidden>
          <div class="section-head"><span class="section-num">05</span><h2 class="section-title">Your permissions</h2></div>
          <p class="section-hint">Sharing permissions are optional and off by default. The participation agreement below is required to register.</p>
          <div class="consent-list">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_gallery" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Use my photo in fest galleries</strong><p>With this permission, my photos and videos can appear automatically in campus, batch and fest collections.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_common_gallery" id="f-common" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Show me in the Common Gallery</strong>
              <p>Students from all four campuses may see my photo, name, campus and batch. Instagram is optional and appears only if I separately allow social attribution.</p>
              <p class="consent-note" id="commonNote">Your name, campus and batch can appear without Instagram.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_group" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Allow me to be linked in group photos</strong><p>Other participants can link my ID to group photographs they upload.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_social" id="f-social" disabled /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Tag me in social media attribution</strong>
              <p>When the team shares photos publicly, they may tag my Instagram if applicable.</p>
              <p class="consent-note" id="socialNote">Add your Instagram username above to turn this on.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_directory" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>List me in the opt-in participant directory</strong><p>Name, campus and batch only — so batchmates can look you up.</p></span>
            </label>
          </div>
          <div class="participation-required" data-field="consent_participation">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_participation" required /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Required: Participation agreement</strong><p>I agree to take part in UNVI 2K26 Memory Club. I understand that photo, Common Gallery, group-photo, social and directory sharing choices above are separate and optional.</p></span>
            </label>
            <p class="error-text" data-error="consent_participation" role="alert"></p>
          </div>
          <p class="privacy-strip">Phone numbers are not collected. Private IDs never appear anywhere public. You can withdraw optional sharing permissions, remove your photo, or request full deletion at any time.</p>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn5">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn5">Next →</button>
          </div>
        </section>
        <section class="form-section" id="sec-security" hidden>
          <div class="section-head"><span class="section-num">06</span><h2 class="section-title">Create your 4-digit PIN</h2></div>
          <p class="section-hint">Use this PIN with your participant ID to open My Memories on a new device.</p>
          <div class="field" data-field="memory_password">
            <label class="field-label" for="f-memory-password">Create a 4-digit PIN</label>
            <input class="input pin-input" id="f-memory-password" name="memory_password" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" placeholder="••••" />
            <p class="error-text" data-error="memory_password"></p>
          </div>
          <div class="field" data-field="memory_password_confirm">
            <label class="field-label" for="f-memory-password-confirm">Confirm your PIN</label>
            <input class="input pin-input" id="f-memory-password-confirm" name="memory_password_confirm" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" placeholder="••••" />
            <p class="error-text" data-error="memory_password_confirm"></p>
          </div>
          <p class="field-help">Your 4-digit PIN is securely hashed and never appears on your public memory card.</p>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn6">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn6">Continue to review →</button>
          </div>
        </section>
        <section class="form-section" id="sec-review" hidden>
          <div class="section-head"><span class="section-num">07</span><h2 class="section-title">Review your details</h2></div>
          <p class="section-hint">Make sure everything looks right before you make this memory official.</p>
          <div id="reviewSummary"></div>
          <div id="registrationResult" class="registration-result-slot" hidden></div>
          <div class="submit-bar" style="margin-top:20px">
            <p class="form-error" id="formError" role="alert"></p>
            <button class="btn-submit" type="submit" id="submitBtn"><span id="submitLabel">${configured ? "Make this memory official" : "Generate demo preview"}</span></button>
            <p class="submit-note">By joining you confirm the details above are yours and accurate.</p>
            <button type="button" class="btn btn--ghost" id="backBtn7" style="margin-top:10px">← Back</button>
          </div>
        </section>
      </form>
    </div>
  </div>`;

  const form = root.querySelector("#form");
  const h = formHelpers(root);
  const submitBtn = root.querySelector("#submitBtn");
  const submitLabel = root.querySelector("#submitLabel");
  const levelField = root.querySelector('[data-field="level"]');
  const streamField = root.querySelector("#streamField");
  const cohortField = root.querySelector("#cohortField");
  const cohortChoices = root.querySelector("#cohortChoices");
  const igInput = root.querySelector("#f-instagram");
  const commonSwitch = root.querySelector("#f-common");
  const commonNote = root.querySelector("#commonNote");
  const socialSwitch = root.querySelector("#f-social");
  const socialNote = root.querySelector("#socialNote");

  const picker = createPhotoPicker({ allowVideo: true });
  const syncPhotoCredit = () => {
    const handle = igInput.value.trim().replace(/^@/, "");
    const name = root.querySelector("#f-name").value.trim();
    picker.setCredit(handle ? "@" + handle : name);
  };
  igInput.addEventListener("input", syncPhotoCredit);
  root.querySelector("#f-name").addEventListener("input", syncPhotoCredit);
  syncPhotoCredit();
  root.querySelector("#pickerSlot").appendChild(picker.element);

  const sections = ["sec-you", "sec-batch", "sec-social", "sec-photo", "sec-consent", "sec-security", "sec-review"]
  
  let transitionBusy = false;

  function showStep(step) {
    if (transitionBusy || step === currentStep || step < 0 || step >= sections.length) return;
    if (step > currentStep && !validateRegistrationStep(root, form, h, currentStep, "student")) return;
    transitionBusy = true;
    const previousStep = currentStep;
    animateJourneyStep(root, sections, previousStep, step, () => {
      sections.forEach((id, index) => {
        root.querySelector("#" + id).hidden = index !== step;
      });
      currentStep = step;
      if (step === 6) buildReview();
    }).finally(() => { transitionBusy = false; });
  }

  function buildReview() {
    const d = new FormData(form);
    const summary = {
      name: d.get("name"),
      campus: d.get("campus"),
      level: d.get("level"),
      stream: d.get("stream"),
      cohort: d.get("cohort"),
      instagram: d.get("instagram"),
      has_photo: !!picker.getFile(),
      consent_gallery: d.get("consent_gallery") === "on",
      consent_common_gallery: d.get("consent_common_gallery") === "on",
      consent_group: d.get("consent_group") === "on",
      consent_social: d.get("consent_social") === "on",
      consent_directory: d.get("consent_directory") === "on",
      consent_participation: d.get("consent_participation") === "on"
    };
    
    root.querySelector("#reviewSummary").innerHTML = `
      <div class="panel" style="margin-top:0">
        <p><strong>Name:</strong> ${esc(summary.name)}</p>
        <p><strong>Campus:</strong> ${esc(summary.campus)}</p>
        ${summary.level ? `<p><strong>Category:</strong> ${esc(summary.level)}</p>` : ""}
        ${summary.stream ? `<p><strong>Stream:</strong> ${esc(summary.stream)}</p>` : ""}
        ${summary.cohort ? `<p><strong>Batch:</strong> ${esc(summary.cohort)}</p>` : ""}
        ${summary.instagram ? `<p><strong>Instagram:</strong> @${esc(summary.instagram)}</p>` : ""}
        <p><strong>Photo:</strong> ${summary.has_photo ? "Uploaded" : "None"}</p>
        <p><strong>Participation agreement:</strong> ${summary.consent_participation ? "Accepted" : "Not accepted"}</p>
        <p><strong>Optional sharing choices:</strong></p>
        <ul style="margin:0 0 0 20px;font-size:13px;color:var(--ink-soft)">
          <li>Fest galleries: ${summary.consent_gallery ? "✓" : "✗"}</li>
          <li>Common Gallery: ${summary.consent_common_gallery ? "✓" : "✗"}</li>
          <li>Group photos: ${summary.consent_group ? "✓" : "✗"}</li>
          <li>Social attribution: ${summary.consent_social ? "✓" : "✗"}</li>
          <li>Directory: ${summary.consent_directory ? "✓" : "✗"}</li>
        </ul>
      </div>`;
  }

  levelField.addEventListener("change", (event) => {
    if (event.target.name !== "level") return;
    streamField.querySelectorAll('input[name="stream"]').forEach((input) => { input.checked = false; });
    cohortChoices.innerHTML = optionCards("cohort", [], "Batch");
    cohortField.hidden = true;
    streamField.hidden = false;
  });
  streamField.addEventListener("change", (event) => {
    if (event.target.name !== "stream") return;
    const selectedLevel = form.querySelector('input[name="level"]:checked')?.value || "";
    const selectedStream = form.querySelector('input[name="stream"]:checked')?.value || "";
    const list = COHORTS[selectedLevel]?.[selectedStream] || [];
    cohortChoices.innerHTML = optionCards("cohort", list, "Batch");
    cohortField.hidden = list.length === 0;
  });

  function refreshConsentNotes() {
    const has = igInput.value.trim().replace(/^@/, "").length > 0;
    commonSwitch.disabled = false;
    commonNote.textContent = has
      ? "Instagram remains optional; it appears only if you also allow social attribution."
      : "Your name, campus and batch can appear without Instagram.";
    socialSwitch.disabled = !has;
    if (!has) socialSwitch.checked = false;
    socialNote.textContent = has
      ? "Your Instagram is used only when you allow social attribution."
      : "Add an Instagram username above to enable social attribution.";
    h.syncSwitches();
  }
  igInput.addEventListener("input", refreshConsentNotes);
  refreshConsentNotes();

  root.querySelector("#nextBtn1").addEventListener("click", () => showStep(1));
  root.querySelector("#backBtn2").addEventListener("click", () => showStep(0));
  root.querySelector("#nextBtn2").addEventListener("click", () => showStep(2));
  root.querySelector("#backBtn3").addEventListener("click", () => showStep(1));
  root.querySelector("#nextBtn3").addEventListener("click", () => showStep(3));
  root.querySelector("#backBtn4").addEventListener("click", () => showStep(2));
  root.querySelector("#nextBtn4").addEventListener("click", () => showStep(4));
  root.querySelector("#backBtn5").addEventListener("click", () => showStep(3));
  root.querySelector("#nextBtn5").addEventListener("click", () => showStep(5));
  root.querySelector("#backBtn6").addEventListener("click", () => showStep(4));
  root.querySelector("#nextBtn6").addEventListener("click", () => showStep(6));
  root.querySelector("#backBtn7").addEventListener("click", () => {
    if (!configured) {
      const resultSlot = root.querySelector("#registrationResult");
      resultSlot.hidden = true;
      resultSlot.innerHTML = "";
      submitBtn.hidden = false;
    }
    showStep(5);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    h.clearErrors();

    const d = new FormData(form);
    const p = {
      name: String(d.get("name") || "").trim(),
      participant_type: "Student",
      campus: String(d.get("campus") || ""),
      level: orNull(d.get("level")),
      stream: orNull(d.get("stream")),
      cohort: orNull(d.get("cohort")),
      instagram: orNull(d.get("instagram")),
      consent_gallery: d.get("consent_gallery") === "on",
      consent_common_gallery: d.get("consent_common_gallery") === "on",
      consent_group: d.get("consent_group") === "on",
      consent_social: d.get("consent_social") === "on",
      consent_directory: d.get("consent_directory") === "on",
      consent_participation: d.get("consent_participation") === "on",
      memory_password: String(d.get("memory_password") || ""),
      website: String(d.get("website") || ""),
      form_seconds: Math.round((Date.now() - mountedAt) / 1000)
    };

    const errors = [];
    if (!p.consent_participation) errors.push(["consent_participation", "Please accept the participation agreement to register."]);
    if (!p.name) errors.push(["name", "Please tell us your name."]);
    if (!CAMPUSES.includes(p.campus)) errors.push(["campus", "Please choose your campus."]);
    const allowed = COHORTS[p.level]?.[p.stream] || [];
    if (!p.level) errors.push(["level", "Choose Junior, Senior or Long Term."]);
    if (!p.stream) errors.push(["stream", "Choose MPC or BiPC."]);
    if (!p.cohort || !allowed.includes(p.cohort)) errors.push(["cohort", "Choose the batch that matches your category and stream."]);
    if (p.instagram && !/^[A-Za-z0-9._]+$/.test(p.instagram.replace(/^@/, ""))) errors.push(["instagram", "Use only letters, numbers, dots and underscores."]);
    if (p.consent_social && !p.instagram) errors.push(["instagram", "Social attribution needs your Instagram username."]);
    if (!/^\d{4}$/.test(p.memory_password)) errors.push(["memory_password", "Choose exactly 4 digits for your PIN."]);
    if (p.memory_password !== String(d.get("memory_password_confirm") || "")) errors.push(["memory_password_confirm", "Those PINs do not match yet."]);
    if (errors.length) {
      errors.forEach(([n, m]) => h.fieldError(n, m));
      h.formError.textContent = "A few things need fixing before we can seal this.";
      h.focusFirst(errors[0][0]);
      return;
    }

    if (!configured) {
      const code = makeDemoCode();
      showRegistrationResult(root, {
        participantType: "Student", name: p.name, campus: p.campus,
        detail: [p.level, p.stream, p.cohort].filter(Boolean).join(" · "),
        code, demo: true
      });
      submitBtn.hidden = true;
      toast("Demo preview created — nothing was saved to a server.", "info", 5000);
      return;
    }

    h.busy(submitBtn, submitLabel, true, "Sealing your registration…", "Make this memory official");
    let result;
    try { result = await api.register(p); }
    catch (err) {
      h.busy(submitBtn, submitLabel, false, "", "Make this memory official");
      h.formError.textContent = err.message;
      toast(err.message, "error", 6000);
      return;
    }

    saveSession(result.participant_code, result.manage_token);
    const studentPasswordInput = root.querySelector("#f-memory-password");
    const facultyPasswordInput = root.querySelector("#s-memory-password");
    if (studentPasswordInput) studentPasswordInput.value = "";
    if (facultyPasswordInput) facultyPasswordInput.value = "";
    const file = picker.getFile();
    if (file) {
      picker.setBusy(true);
      h.busy(submitBtn, submitLabel, true, "Slipping your photo in…", "Make this memory official");
      try { await api.uploadPortrait({ code: result.participant_code, token: result.manage_token, file }); }
      catch (err) { toast(`Your registration is saved, but the photo or video didn't upload: ${err.message} Add it later from My Memories.`, "error", 8000); }
      picker.setBusy(false);
    }
    picker.destroy();
    toast("You're in. Welcome to the club.", "success", 4000);
    navigate("/student/success");
  });

  const refreshJourney = () => updateJourneyRail(root, currentStep);
  window.addEventListener("resize", refreshJourney);
  requestAnimationFrame(refreshJourney);
  initReveals(root);
  return () => { picker.destroy(); window.removeEventListener("resize", refreshJourney); };
}

/* ---------- PAGE: STUDENT SUCCESS ---------- */
function renderStudentSuccess(root) {
  const session = loadSession();
  if (!session) {
    root.innerHTML = `<div class="page"><div class="empty-state">
      <h2>Your memory pass isn't open in this tab</h2>
      <p>You don't need to register again. Open My Memories and enter your participant ID and 4-digit PIN. Older accounts can use their recovery key.</p>
      <a class="btn btn--primary" href="#/memories">Open My Memories</a>
      <a class="link-btn" href="#/">Back to welcome</a>
    </div></div>`;
    return;
  }

  root.innerHTML = `<div class="page"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Opening your memory card…</p></div></div>`;
  let alive = true;

  (async () => {
    let data;
    try { data = await api.manage({ ...session, action: "lookup" }); }
    catch (err) {
      if (!alive || !root.isConnected) return;
      root.innerHTML = `<div class="page"><div class="empty-state"><h2>We couldn't open your memory card</h2><p>${esc(err.message)}</p><a class="btn btn--primary" href="#/memories">Open My Memories</a></div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;

    const profile = data.profile;
    const portrait = data.portrait;
    const statusHTML = !portrait
      ? "<strong>No photo or video yet.</strong> Add one any time from My Memories."
      : portrait.moderation_status === "pending"
        ? "<strong>Your photo is saved privately.</strong> Turn on Common Gallery sharing in My Memories to let it appear publicly. Nothing is shared without that permission."
        : portrait.moderation_status === "approved"
          ? (profile.consents?.common_gallery
            ? "<strong>Your media is approved and live</strong> in the Common Gallery."
            : "<strong>Your media is approved.</strong> You haven't opted into the Common Gallery, so it stays private to you.")
          : `<strong>Your photo or video wasn't approved.</strong> ${esc(portrait.rejection_reason || "Please try a different file from My Memories.")}`;

    root.innerHTML = `
    <div class="page"><div class="success-body">
      <div class="page-head">
        <p class="eyebrow reveal">IT'S OFFICIAL</p>
        <h1 class="page-title reveal">Welcome to <em>the club.</em></h1>
        <p class="page-sub reveal">${esc(profile.name)}, your memory card is ready. Open it whenever you want to revisit your place in the club.</p>
      </div>
      <div class="card-stage" id="cardStage"></div>
      <div class="memory-card-open-slot"><button type="button" class="memory-card-open-link" id="cardToggle" hidden>Tap here to open your memory card</button><p class="memory-card-hint" data-memory-card-hint aria-live="polite"></p></div>
      <div id="certificateSlot"></div>
      ${passPanelHTML({ code: profile.participant_code, heading: "Your memory pass", blurb: "Your participant ID is shareable. Your 4-digit PIN opens this private shelf on a new device. This device stays remembered until you sign out." })}
      <p class="status-note reveal">${statusHTML}</p>
      <div class="next-grid reveal">
        <a class="next-link" href="#/gallery"><strong>The Common Gallery</strong><span>See who else has joined across all four campuses.</span></a>
        <a class="next-link" href="#/groups"><strong>Group photos</strong><span>Link friends by their UNVI IDs and approve your place.</span></a>
        <a class="next-link" href="#/memories"><strong>My Memories</strong><span>Your photo, permissions and deletion controls.</span></a>
      </div>
      <div class="card-toggle" style="margin-top:30px"><button type="button" class="link-btn link-btn--danger" id="forget">Sign out on this device</button></div>
    </div></div>`;

    await mountMemoryCardExperience(root, {
      title: profile.identity?.title, message: profile.identity?.message,
      name: profile.name, campus: profile.campus, batch: profile.batch,
      photoUrl: portrait?.photo_url || null, mediaType: portrait?.media_type || "photo"
    });
    mountCertificate(root, {
      participantType: "Student", name: profile.name, campus: profile.campus,
      detail: [profile.level, profile.stream, profile.batch].filter(Boolean).join(" · "),
      code: profile.participant_code
    });

    wirePassPanel(root, {
      code: profile.participant_code, token: session.token,
      filename: `unvi-memory-pass-${profile.participant_code}.txt`,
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
  let currentStep = 0;
  
  root.innerHTML = `
  <div class="page">
    <div class="page-head">
      <p class="eyebrow reveal">FACULTY &amp; STAFF</p>
      <h1 class="page-title tracking-in">The people behind the pages.</h1>
      <p class="page-sub reveal">A quieter register, kept with care. Your details are recorded so students can thank you — nothing more is asked of you than you wish to give.</p>
    </div>
    ${configured ? "" : `<p class="banner"><strong>Server not connected.</strong> Set VITE_NEON_URL and the server-side Neon variables before submitting.</p>`}
    <div class="form-layout">
      ${journeyRail(FACULTY_SECTIONS)}
      <form class="dossier-form" id="form" novalidate>
        <input class="honeypot" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />

        <section class="form-section" id="sec-campus">
          <div class="section-head"><span class="section-num">I</span><h2 class="section-title">Your campus</h2></div>
          ${campusChoices("faculty")}
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--soft" id="nextBtn1">Next →</button>
          </div>
        </section>

        <section class="form-section" id="sec-details" hidden>
          <div class="section-head"><span class="section-num">II</span><h2 class="section-title">Your details</h2></div>
          <p class="section-hint">Name and role are required. Everything else is at your discretion.</p>
          <div class="field" data-field="name">
            <label class="field-label" for="s-name">Full name</label>
            <input class="input" id="s-name" name="name" maxlength="80" autocomplete="name" placeholder="As you would like it recorded" />
            <p class="error-text" data-error="name"></p>
          </div>
          <div class="field" data-field="role">
            <span class="field-label">What best describes your role?</span>
            ${optionCards("role", STAFF_ROLES, "Staff role")}
            <p class="error-text" data-error="role"></p>
          </div>
          <div class="field" data-field="department">
            <label class="field-label" for="s-dept">Department or subject <span>(optional)</span></label>
            <input class="input" id="s-dept" name="department" maxlength="80" placeholder="e.g. Physics, Examination Cell, Front Office" />
            <p class="error-text" data-error="department"></p>
          </div>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn2">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn2">Next →</button>
          </div>
        </section>

        <section class="form-section" id="sec-details-social" hidden>
          <div class="section-head"><span class="section-num">III</span><h2 class="section-title">Optional details</h2></div>
          <p class="section-hint">Both optional. Phone numbers are not collected.</p>
          <div class="field" data-field="instagram">
            <label class="field-label" for="s-ig">Instagram <span>(optional)</span></label>
            <input class="input" id="s-ig" name="instagram" maxlength="30" placeholder="@yourusername" />
            <p class="error-text" data-error="instagram"></p>
          </div>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn3">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn3">Next →</button>
          </div>
        </section>

        <section class="form-section" id="sec-portrait" hidden>
          <div class="section-head"><span class="section-num">IV</span><h2 class="section-title">Portrait or short video</h2></div>
          <p class="section-hint">Optional. Add a portrait or short video. It stays private unless you enable the matching public-gallery permission.</p>
          <div id="pickerSlot"></div>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn4">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn4">Next →</button>
          </div>
        </section>

        <section class="form-section" id="sec-visibility" hidden>
          <div class="section-head"><span class="section-num">V</span><h2 class="section-title">Visibility</h2></div>
          <p class="section-hint">Visibility permissions are optional and off by default. The participation agreement below is required to register.</p>
          <div class="consent-list">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_directory" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Allow students to find me on the appreciation wall</strong>
              <p>Shows your name, role and campus so students can address a note of thanks to you. Notes are moderated before publication.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_gallery" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Use my photograph in staff and team galleries</strong>
              <p>With this permission, your portrait can appear automatically in staff team collections and campus galleries.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_common_gallery" id="s-common" /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Include me in the public staff gallery</strong>
              <p>Displays your portrait, name, role and campus. Instagram is optional and appears only if you separately allow social attribution.</p>
              <p class="consent-note" id="commonNote">Your portrait, name, role and campus can appear without Instagram.</p></span>
            </label>
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_social" id="s-social" disabled /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Tag me in social media attribution</strong>
              <p>When the team shares staff photos publicly, they may tag your Instagram if applicable.</p>
              <p class="consent-note" id="socialNote">Add an Instagram username above to enable this.</p></span>
            </label>
          </div>
          <div class="participation-required" data-field="consent_participation">
            <label class="consent-item">
              <span class="switch"><input type="checkbox" name="consent_participation" required /><span class="switch-track"></span></span>
              <span class="consent-copy"><strong>Required: Participation agreement</strong><p>I agree to take part in the UNVI 2K26 Memory Club staff record. My portrait, appreciation-wall, Common Gallery and social-sharing choices remain separate and optional.</p></span>
            </label>
            <p class="error-text" data-error="consent_participation" role="alert"></p>
          </div>
          <p class="privacy-strip">Your record is kept separate from student records. You can withdraw optional sharing permissions or request complete erasure at any time from My Memories.</p>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn5">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn5">Next →</button>
          </div>
        </section>

        <section class="form-section" id="sec-security" hidden>
          <div class="section-head"><span class="section-num">VI</span><h2 class="section-title">Create your 4-digit PIN</h2></div>
          <p class="section-hint">Use this PIN with your participant ID whenever you open your staff record on a new device.</p>
          <div class="field" data-field="memory_password">
            <label class="field-label" for="s-memory-password">Create a 4-digit PIN</label>
            <input class="input pin-input" id="s-memory-password" name="memory_password" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" placeholder="••••" />
            <p class="error-text" data-error="memory_password"></p>
          </div>
          <div class="field" data-field="memory_password_confirm">
            <label class="field-label" for="s-memory-password-confirm">Confirm your PIN</label>
            <input class="input pin-input" id="s-memory-password-confirm" name="memory_password_confirm" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" placeholder="••••" />
            <p class="error-text" data-error="memory_password_confirm"></p>
          </div>
          <p class="field-help">Your 4-digit PIN is securely hashed and never appears on your public staff record.</p>
          <div class="pass-actions" style="margin-top:20px">
            <button type="button" class="btn btn--ghost" id="backBtn6">← Back</button>
            <button type="button" class="btn btn--soft" id="nextBtn6">Continue to review →</button>
          </div>
        </section>
        <section class="form-section" id="sec-review" hidden>
          <div class="section-head"><span class="section-num">VII</span><h2 class="section-title">Review your record</h2></div>
          <p class="section-hint">Make sure everything looks right before your place is recorded.</p>
          <div id="reviewSummary"></div>
          <div id="registrationResult" class="registration-result-slot" hidden></div>
          <div class="submit-bar" style="margin-top:20px">
            <p class="form-error" id="formError" role="alert"></p>
            <button class="btn-submit" type="submit" id="submitBtn"><span id="submitLabel">${configured ? "Record my place in the club" : "Generate demo preview"}</span></button>
            <p class="submit-note">Thank you for the part you played in all of this.</p>
            <button type="button" class="btn btn--ghost" id="backBtn7" style="margin-top:10px">← Back</button>
          </div>
        </section>
      </form>
    </div>
  </div>`;

  const form = root.querySelector("#form");
  const h = formHelpers(root);
  const submitBtn = root.querySelector("#submitBtn");
  const submitLabel = root.querySelector("#submitLabel");
  const igInput = root.querySelector("#s-ig");
  const commonSwitch = root.querySelector("#s-common");
  const commonNote = root.querySelector("#commonNote");
  const socialSwitch = root.querySelector("#s-social");
  const socialNote = root.querySelector("#socialNote");

  const picker = createPhotoPicker({ variant: "faculty", allowVideo: true });
  const syncPhotoCredit = () => {
    const handle = igInput.value.trim().replace(/^@/, "");
    const name = root.querySelector("#s-name").value.trim();
    picker.setCredit(handle ? "@" + handle : name);
  };
  igInput.addEventListener("input", syncPhotoCredit);
  root.querySelector("#s-name").addEventListener("input", syncPhotoCredit);
  syncPhotoCredit();
  root.querySelector("#pickerSlot").appendChild(picker.element);

  const sections = ["sec-campus", "sec-details", "sec-details-social", "sec-portrait", "sec-visibility", "sec-security", "sec-review"]
  
  let transitionBusy = false;

  function showStep(step) {
    if (transitionBusy || step === currentStep || step < 0 || step >= sections.length) return;
    if (step > currentStep && !validateRegistrationStep(root, form, h, currentStep, "faculty")) return;
    transitionBusy = true;
    const previousStep = currentStep;
    animateJourneyStep(root, sections, previousStep, step, () => {
      sections.forEach((id, index) => {
        root.querySelector("#" + id).hidden = index !== step;
      });
      currentStep = step;
      if (step === 6) buildReview();
    }).finally(() => { transitionBusy = false; });
  }

  function buildReview() {
    const d = new FormData(form);
    const summary = {
      name: d.get("name"),
      campus: d.get("campus"),
      role: d.get("role"),
      department: d.get("department"),
      instagram: d.get("instagram"),
      has_photo: !!picker.getFile(),
      consent_directory: d.get("consent_directory") === "on",
      consent_gallery: d.get("consent_gallery") === "on",
      consent_common_gallery: d.get("consent_common_gallery") === "on",
      consent_social: d.get("consent_social") === "on",
      consent_participation: d.get("consent_participation") === "on"
    };
    
    root.querySelector("#reviewSummary").innerHTML = `
      <div class="panel" style="margin-top:0">
        <p><strong>Name:</strong> ${esc(summary.name)}</p>
        <p><strong>Campus:</strong> ${esc(summary.campus)}</p>
        <p><strong>Role:</strong> ${esc(summary.role)}</p>
        ${summary.department ? `<p><strong>Department:</strong> ${esc(summary.department)}</p>` : ""}
        ${summary.instagram ? `<p><strong>Instagram:</strong> @${esc(summary.instagram)}</p>` : ""}
        <p><strong>Photo or video:</strong> ${summary.has_photo ? "Uploaded" : "None"}</p>
        <p><strong>Participation agreement:</strong> ${summary.consent_participation ? "Accepted" : "Not accepted"}</p>
        <p><strong>Optional visibility choices:</strong></p>
        <ul style="margin:0 0 0 20px;font-size:13px;color:var(--ink-soft)">
          <li>Appreciation wall: ${summary.consent_directory ? "✓" : "✗"}</li>
          <li>Staff galleries: ${summary.consent_gallery ? "✓" : "✗"}</li>
          <li>Public staff gallery: ${summary.consent_common_gallery ? "✓" : "✗"}</li>
          <li>Social attribution: ${summary.consent_social ? "✓" : "✗"}</li>
        </ul>
      </div>`;
  }

  function refreshCommon() {
    const has = igInput.value.trim().replace(/^@/, "").length > 0;
    commonSwitch.disabled = false;
    commonNote.textContent = has
      ? "Instagram remains optional; it appears only if you also allow social attribution."
      : "Your approved portrait, name, role and campus can appear without Instagram.";
    socialSwitch.disabled = !has;
    if (!has) socialSwitch.checked = false;
    socialNote.textContent = has
      ? "Your Instagram is used only when you allow social attribution."
      : "Add an Instagram username above to enable social attribution.";
    h.syncSwitches();
  }
  igInput.addEventListener("input", refreshCommon);
  refreshCommon();

  root.querySelector("#nextBtn1").addEventListener("click", () => showStep(1));
  root.querySelector("#backBtn2").addEventListener("click", () => showStep(0));
  root.querySelector("#nextBtn2").addEventListener("click", () => showStep(2));
  root.querySelector("#backBtn3").addEventListener("click", () => showStep(1));
  root.querySelector("#nextBtn3").addEventListener("click", () => showStep(3));
  root.querySelector("#backBtn4").addEventListener("click", () => showStep(2));
  root.querySelector("#nextBtn4").addEventListener("click", () => showStep(4));
  root.querySelector("#backBtn5").addEventListener("click", () => showStep(3));
  root.querySelector("#nextBtn5").addEventListener("click", () => showStep(5));
  root.querySelector("#backBtn6").addEventListener("click", () => showStep(4));
  root.querySelector("#nextBtn6").addEventListener("click", () => showStep(6));
  root.querySelector("#backBtn7").addEventListener("click", () => {
    if (!configured) {
      const resultSlot = root.querySelector("#registrationResult");
      resultSlot.hidden = true;
      resultSlot.innerHTML = "";
      submitBtn.hidden = false;
    }
    showStep(5);
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    h.clearErrors();

    const d = new FormData(form);
    const p = {
      name: String(d.get("name") || "").trim(),
      participant_type: "Staff",
      campus: String(d.get("campus") || ""),
      role: orNull(d.get("role")),
      department: orNull(d.get("department")),
      instagram: orNull(d.get("instagram")),
      consent_gallery: d.get("consent_gallery") === "on",
      consent_common_gallery: d.get("consent_common_gallery") === "on",
      consent_social: d.get("consent_social") === "on",
      consent_directory: d.get("consent_directory") === "on",
      consent_participation: d.get("consent_participation") === "on",
      memory_password: String(d.get("memory_password") || ""),
      website: String(d.get("website") || ""),
      form_seconds: Math.round((Date.now() - mountedAt) / 1000)
    };

    const errors = [];
    if (!p.consent_participation) errors.push(["consent_participation", "Please accept the participation agreement to register."]);
    if (!p.name) errors.push(["name", "Please enter your name."]);
    if (!CAMPUSES.includes(p.campus)) errors.push(["campus", "Please select your campus."]);
    if (!p.role || !STAFF_ROLES.includes(p.role)) errors.push(["role", "Please select your role."]);
    if (p.instagram && !/^[A-Za-z0-9._]+$/.test(p.instagram.replace(/^@/, ""))) errors.push(["instagram", "Use only letters, numbers, dots and underscores."]);
    if (p.consent_social && !p.instagram) errors.push(["instagram", "Social attribution needs your Instagram username."]);
    if (!/^\d{4}$/.test(p.memory_password)) errors.push(["memory_password", "Choose exactly 4 digits for your PIN."]);
    if (p.memory_password !== String(d.get("memory_password_confirm") || "")) errors.push(["memory_password_confirm", "Those PINs do not match yet."]);
    if (errors.length) {
      errors.forEach(([n, m]) => h.fieldError(n, m));
      h.formError.textContent = "Please review the highlighted fields.";
      h.focusFirst(errors[0][0]);
      return;
    }

    if (!configured) {
      const code = makeDemoCode();
      showRegistrationResult(root, {
        participantType: "Staff", name: p.name, campus: p.campus,
        detail: [p.role, p.department].filter(Boolean).join(" · "),
        code, demo: true
      });
      submitBtn.hidden = true;
      toast("Demo preview created — nothing was saved to a server.", "info", 5000);
      return;
    }

    h.busy(submitBtn, submitLabel, true, "Recording…", "Record my place in the club");
    let result;
    try { result = await api.register(p); }
    catch (err) {
      h.busy(submitBtn, submitLabel, false, "", "Record my place in the club");
      h.formError.textContent = err.message;
      toast(err.message, "error", 6000);
      return;
    }

    saveSession(result.participant_code, result.manage_token);
    const studentPasswordInput = root.querySelector("#f-memory-password");
    const facultyPasswordInput = root.querySelector("#s-memory-password");
    if (studentPasswordInput) studentPasswordInput.value = "";
    if (facultyPasswordInput) facultyPasswordInput.value = "";
    const file = picker.getFile();
    if (file) {
      picker.setBusy(true);
      h.busy(submitBtn, submitLabel, true, "Sending your photo or video…", "Record my place in the club");
      try { await api.uploadPortrait({ code: result.participant_code, token: result.manage_token, file }); }
      catch (err) { toast(`Your record is saved, but the photo or video didn't upload: ${err.message}`, "error", 8000); }
      picker.setBusy(false);
    }
    picker.destroy();
    toast("Thank you. Your place in the club is recorded.", "success", 4500);
    navigate("/faculty/success");
  });

  const refreshJourney = () => updateJourneyRail(root, currentStep);
  window.addEventListener("resize", refreshJourney);
  requestAnimationFrame(refreshJourney);
  initReveals(root);
  return () => { picker.destroy(); window.removeEventListener("resize", refreshJourney); };
}

/* ---------- PAGE: FACULTY SUCCESS ---------- */
function renderFacultySuccess(root) {
  const session = loadSession();
  if (!session) {
    root.innerHTML = `<div class="page"><div class="empty-state"><h2>Your record isn't open in this tab</h2><p>You don't need to register again. Open My Memories and enter your participant ID and 4-digit PIN. Older accounts can use their recovery key.</p><a class="btn btn--primary" href="#/memories">Open My Memories</a><a class="link-btn" href="#/">Back to welcome</a></div></div>`;
    return;
  }
  root.innerHTML = `<div class="page"><div class="loading-state"><span class="spinner spinner--dark"></span><p>Preparing your recognition…</p></div></div>`;
  let alive = true;

  (async () => {
    let data;
    try { data = await api.manage({ ...session, action: "lookup" }); }
    catch (err) {
      if (!alive || !root.isConnected) return;
      root.innerHTML = `<div class="page"><div class="empty-state"><h2>We couldn't load your record</h2><p>${esc(err.message)}</p><a class="btn btn--primary" href="#/memories">Open My Memories</a></div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;
    const p = data.profile;
    const portrait = data.portrait;

    root.innerHTML = `
    <div class="page"><div class="success-body">
      <div class="page-head">
        <p class="eyebrow reveal">RECORDED WITH THANKS</p>
        <h1 class="page-title reveal">Your place is kept.</h1>
        <p class="page-sub reveal">Students may now address notes of thanks to you on the appreciation wall. Every note is reviewed before it appears.</p>
      </div>
      <div class="card-stage" id="cardStage"></div>
      <div class="memory-card-open-slot"><button type="button" class="memory-card-open-link" id="cardToggle" hidden>Tap here to open your memory card</button><p class="memory-card-hint" data-memory-card-hint aria-live="polite"></p></div>
      <div id="certificateSlot"></div>
      ${passPanelHTML({ code: p.participant_code, heading: "Your participant ID", blurb: "Your participant ID identifies your record. Your 4-digit PIN opens your private shelf on another device; this device stays remembered until you sign out." })}
      <p class="status-note reveal">${portrait
        ? portrait.moderation_status === "approved"
          ? "<strong>Your media is approved.</strong> It appears in the staff gallery only where you have given permission."
          : portrait.moderation_status === "pending"
            ? "<strong>Your photo is saved privately.</strong> Turn on the public staff-gallery permission in My Memories to share it."
            : `<strong>Your photo or video wasn't approved.</strong> ${esc(portrait.rejection_reason || "You may submit a different file from My Memories.")}`
        : "<strong>No photo or video on file.</strong> You can add one at any time from My Memories."}</p>
      <div class="next-grid reveal">
        <a class="next-link" href="#/staff-wall"><strong>Appreciation wall</strong><span>See the notes students have left for colleagues.</span></a>
        <a class="next-link" href="#/gallery"><strong>Staff gallery</strong><span>Portraits and team photographs.</span></a>
        <a class="next-link" href="#/memories"><strong>My record</strong><span>Permissions, portrait and erasure controls.</span></a>
      </div>
      <div class="card-toggle" style="margin-top:30px"><button type="button" class="link-btn link-btn--danger" id="forget">Sign out on this device</button></div>
    </div></div>`;

    await mountMemoryCardExperience(root, {
      title: "THE PEOPLE WHO MAKE IT HAPPEN",
      message: "You made the busy days brighter and the big moments possible.",
      name: p.name, campus: p.campus, batch: [p.role, p.department].filter(Boolean).join(" · "),
      photoUrl: portrait?.photo_url || null, mediaType: portrait?.media_type || "photo"
    });
    mountCertificate(root, {
      participantType: "Staff", name: p.name, campus: p.campus,
      detail: [p.role, p.department].filter(Boolean).join(" · "),
      code: p.participant_code
    });

    wirePassPanel(root, {
      code: p.participant_code, token: session.token,
      filename: `unvi-staff-pass-${p.participant_code}.txt`,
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
  { key: "gallery", label: "Community" },
  { key: "staff", label: "Faculty & staff" },
  { key: "campus", label: "By campus" },
  { key: "batch", label: "By batch" },
  { key: "fest_photos", label: "Fest photos" },
  { key: "fest_videos", label: "Fest videos" },
  { key: "staff_team", label: "Staff teams" }
];

function renderGallery(root) {
  // Lead with the public gallery: consented registration portraits and community uploads.
  let tab = "gallery";
  let campus = "";
  let batch = "";
  let level = "";
  let stream = "";
  let offset = 0;
  let visibleCount = 0;
  let loading = false;
  let alive = true;
  const galleryItems = new Map();
  let lightboxIds = [];
  let lightboxIndex = 0;
  let lastGalleryFocus = null;
  const visitorKey = getGalleryVisitorKey();
  const shareSession = loadSession();
  const primaryGalleryTabs = new Set(["gallery", "common", "staff"]);
  const renderGalleryTabButton = (item) => `<button type="button" class="gallery-tab-button${tab === item.key ? " is-active" : ""}" data-gallery-tab="${item.key}" aria-pressed="${String(tab === item.key)}">${esc(item.label)}</button>`;
  const primaryGalleryMarkup = GALLERY_TABS.filter((item) => primaryGalleryTabs.has(item.key)).map(renderGalleryTabButton).join("");
  const extraGalleryMarkup = GALLERY_TABS.filter((item) => !primaryGalleryTabs.has(item.key)).map(renderGalleryTabButton).join("");

  root.innerHTML = `
  <div class="page gallery-page">
    <div class="gallery-topbar">
      <div>
        <p class="eyebrow reveal">THE MEMORY ALBUM</p>
        <h1 class="page-title reveal">The <em>gallery.</em></h1>
        <p class="page-sub reveal">A little window into the moments shared across our campuses.</p>
      </div>
      <button type="button" class="gallery-filter-toggle" id="filterToggle" aria-expanded="false" aria-controls="filters">
        <span aria-hidden="true">☷</span> Filters <span class="gallery-filter-count" id="filterCount" hidden></span>
      </button>
    </div>
    <div class="gallery-collection-bar">
      <nav class="gallery-primary-tabs" id="galleryCollectionNav" aria-label="Main gallery collections">
        ${primaryGalleryMarkup}
      </nav>
      <details class="gallery-more-collections" id="galleryMoreCollections">
        <summary>More collections</summary>
        <div class="gallery-extra-tabs">${extraGalleryMarkup}</div>
      </details>
    </div>
    ${shareSession ? `
      <details class="panel gallery-share-card">
        <summary><strong>Registered participant upload</strong><span> · Add files for review</span></summary>
        <p class="section-hint">This upload is linked to your participant ID. Common Gallery sharing must be enabled in My Memories, and the team approves every file before it appears.</p>
        <p class="section-hint">Adding a group shot? <a class="link-btn" href="#/groups">Open Group Memories to tag registered friends →</a></p>
        <p><a class="link-btn" href="#/memories">Manage sharing permissions →</a></p>
        <form id="shareMemoryForm" novalidate>
          <div id="shareMemoryPicker"></div>
          <div class="field" style="margin-top:14px">
            <label class="field-label" for="shareMemoryCaption">Caption <span>(optional)</span></label>
            <input class="input" id="shareMemoryCaption" maxlength="200" placeholder="A little context for this memory…" />
          </div>
          <p class="form-error" id="shareMemoryError" role="alert"></p>
          <button class="btn btn--soft" type="submit" id="shareMemorySubmit">Send to review</button>
        </form>
      </details>
    ` : `
      <section class="gallery-share-card gallery-share-card--quiet">
        <div><strong>Have a memory to add?</strong><p>Open your private shelf to share photos and videos with the club.</p></div>
        <div class="pass-actions"><a class="btn btn--soft" href="#/memories">Open My Memories</a><a class="link-btn" href="#/student">Register</a></div>
      </section>
    `}
    <section class="gallery-filter-panel" id="filters" hidden aria-label="Gallery filters">
      <div class="gallery-filter-grid" id="galleryFilterGrid"></div>
      <div class="gallery-filter-footer">
        <span>Use filters to narrow the collection by campus or student details.</span>
        <button type="button" class="link-btn" id="clearFilters">Clear filters</button>
      </div>
    </section>
    <section class="gallery-wall">
      <div class="gallery-wall-head"><div><p class="eyebrow">THE OPEN ALBUM</p><h2 id="galleryHeading">Community</h2></div><p class="gallery-count" id="count"></p></div>
      <div id="grid"></div>
      <div class="load-more"><button class="btn btn--primary" id="more" hidden>Load more</button></div>
      <div id="stateSlot"></div>
    </section>
    <button type="button" class="gallery-add-fab" id="galleryAddFab" aria-label="Add photos or videos" title="Add photos or videos"><span aria-hidden="true">+</span><small>Add memory</small></button>
    <div class="community-upload-overlay" id="communityUploadOverlay" hidden>
      <section class="community-upload-dialog" role="dialog" aria-modal="true" aria-labelledby="communityUploadTitle">
        <button type="button" class="community-upload-close" id="communityUploadClose" aria-label="Close upload form">×</button>
        <p class="eyebrow">YOUR MOMENT BELONGS HERE</p>
        <h2 id="communityUploadTitle">Add to the album <span>＋</span></h2>
        <p class="community-upload-intro">Share a fest photo or video here. No registration is needed, and you can send more batches later.</p>
        <form id="communityUploadForm" novalidate>
          <div id="communityUploadPicker"></div>
          <div class="field community-upload-name">
            <label class="field-label" for="communityUploaderName">Your name <span>(optional)</span></label>
            <input class="input" id="communityUploaderName" maxlength="60" placeholder="What should we call you?" />
          </div>
          <div class="field">
            <label class="field-label" for="communityUploadCaption">Caption <span>(optional)</span></label>
            <input class="input" id="communityUploadCaption" maxlength="200" placeholder="Add a little context to this memory…" />
          </div>
          <label class="community-upload-consent" for="communityUploadConsent">
            <input type="checkbox" id="communityUploadConsent" required />
            <span>I have permission from everyone shown to share these files publicly in the UNVI gallery.</span>
          </label>
          <p class="community-upload-note">Photos up to 50 MB · Videos up to 200 MB · Up to 5 files per batch. Unlimited repeat batches. After you confirm you have permission to share them, uploads publish automatically.</p>
          <p class="form-error" id="communityUploadError" role="alert"></p>
          <button class="btn btn--primary community-upload-submit" type="submit" id="communityUploadSubmit">Send to the memory club ↗</button>
        </form>
      </section>
    </div>
  </div>`;

  const lightbox = document.createElement("div");
  lightbox.className = "archive-lightbox";
  lightbox.hidden = true;
  lightbox.innerHTML = `
    <section class="archive-lightbox-stage" role="dialog" aria-modal="true" aria-label="Full-screen photograph">
      <button class="archive-lightbox-close" type="button" data-lightbox-close aria-label="Close full-screen image">×</button>
      <button class="archive-lightbox-arrow archive-lightbox-prev" type="button" data-lightbox-prev aria-label="Previous image">‹</button>
      <div class="archive-lightbox-visual" id="archiveLightboxVisual"></div>
      <button class="archive-lightbox-arrow archive-lightbox-next" type="button" data-lightbox-next aria-label="Next image">›</button>
      <div class="archive-lightbox-counter" id="archiveLightboxCounter" aria-live="polite"></div>
    </section>`;
  root.appendChild(lightbox);
  const lightboxVisual = lightbox.querySelector("#archiveLightboxVisual");
  const lightboxCounter = lightbox.querySelector("#archiveLightboxCounter");
  const lightboxClose = lightbox.querySelector("[data-lightbox-close]");

  function renderLightbox() {
    lightboxIds = Array.from(galleryItems.keys());
    const mediaId = lightboxIds[lightboxIndex];
    const item = galleryItems.get(mediaId);
    if (!item) return;
    const isVideo = item.media_type === "video";
    const src = item.media_url || item.photo_url;
    const alt = item.caption || item.contributor_name || item.name || "UNVI memory";
    lightboxVisual.innerHTML = isVideo
      ? `<video src="${esc(src)}" controls autoplay playsinline preload="metadata" aria-label="${esc(alt)}"></video>`
      : `<img src="${esc(src)}" alt="${esc(alt)}" decoding="async" fetchpriority="high" />`;
    lightboxCounter.textContent = lightboxIds.length > 1
      ? `${String(lightboxIndex + 1).padStart(2, "0")}  /  ${String(lightboxIds.length).padStart(2, "0")}`
      : "UNVI 2K26";
    lightbox.querySelector("[data-lightbox-prev]").hidden = lightboxIds.length < 2;
    lightbox.querySelector("[data-lightbox-next]").hidden = lightboxIds.length < 2;
  }

  function openLightbox(mediaId) {
    lightboxIds = Array.from(galleryItems.keys());
    lightboxIndex = lightboxIds.indexOf(mediaId);
    if (lightboxIndex < 0) return;
    lastGalleryFocus = document.activeElement;
    renderLightbox();
    lightbox.hidden = false;
    requestAnimationFrame(() => lightbox.classList.add("is-open"));
    document.body.classList.add("archive-viewing");
    lightboxClose.focus();
  }

  function closeLightbox() {
    if (lightbox.hidden) return;
    lightbox.classList.remove("is-open");
    lightboxVisual.querySelector("video")?.pause();
    document.body.classList.remove("archive-viewing");
    window.setTimeout(() => { lightbox.hidden = true; }, reduced() ? 0 : 240);
    if (lastGalleryFocus && lastGalleryFocus.isConnected) lastGalleryFocus.focus();
  }

  function stepLightbox(delta) {
    if (lightboxIds.length < 2) return;
    lightboxIndex = (lightboxIndex + delta + lightboxIds.length) % lightboxIds.length;
    renderLightbox();
  }

  const grid = root.querySelector("#grid");
  const filters = root.querySelector("#filters");
  const moreBtn = root.querySelector("#more");
  const stateSlot = root.querySelector("#stateSlot");
  const countEl = root.querySelector("#count");
  const heading = root.querySelector("#galleryHeading");
  const filterToggle = root.querySelector("#filterToggle");
  let sharePicker = null;
  filterToggle?.addEventListener("click", () => {
    filters.hidden = !filters.hidden;
    filterToggle.setAttribute("aria-expanded", String(!filters.hidden));
    filterToggle.classList.toggle("is-open", !filters.hidden);
  });

  root.querySelector(".gallery-collection-bar")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-gallery-tab]");
    if (!button) return;
    const nextTab = button.dataset.galleryTab;
    if (!GALLERY_TABS.some((item) => item.key === nextTab) || nextTab === tab) return;
    tab = nextTab;
    campus = "";
    batch = "";
    level = "";
    stream = "";
    heading.textContent = GALLERY_TABS.find((item) => item.key === tab)?.label || "Gallery";
    root.querySelectorAll("[data-gallery-tab]").forEach((item) => {
      const active = item.dataset.galleryTab === tab;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    const moreCollections = root.querySelector("#galleryMoreCollections");
    if (moreCollections) moreCollections.open = !primaryGalleryTabs.has(tab);
    if (tab === "campus" || tab === "batch") {
      filters.hidden = false;
      filterToggle?.setAttribute("aria-expanded", "true");
      filterToggle?.classList.add("is-open");
    }
    renderFilters();
    load(true);
  });


  const communityOverlay = root.querySelector("#communityUploadOverlay");
  const communityPicker = createPhotoPicker({ multiple: true });
  root.querySelector("#communityUploadPicker").appendChild(communityPicker.element);
  const closeCommunityUpload = () => { communityOverlay.hidden = true; document.body.classList.remove("modal-open"); };
  if (MEDIA_UPLOADS_PAUSED) {
    const galleryAddFab = root.querySelector("#galleryAddFab");
    galleryAddFab.hidden = true;
    galleryAddFab.style.display = "none";
    galleryAddFab.setAttribute("aria-hidden", "true");
    const notice = document.createElement("p");
    notice.className = "banner";
    notice.setAttribute("role", "status");
    notice.textContent = "Gallery uploads are temporarily paused while private storage is restored. You can still browse the album.";
    root.querySelector(".gallery-wall-head")?.after(notice);
  }
  root.querySelector("#galleryAddFab").addEventListener("click", () => {
    communityOverlay.hidden = false;
    document.body.classList.add("modal-open");
    root.querySelector("#communityUploadError").textContent = "";
    root.querySelector("#communityUploaderName").focus();
  });
  root.querySelector("#communityUploadClose").addEventListener("click", closeCommunityUpload);
  communityOverlay.addEventListener("click", (event) => { if (event.target === communityOverlay) closeCommunityUpload(); });
  root.querySelector("#communityUploadForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorEl = root.querySelector("#communityUploadError");
    const submit = root.querySelector("#communityUploadSubmit");
    const files = communityPicker.getFiles();
    const consentToPublish = root.querySelector("#communityUploadConsent").checked;
    errorEl.textContent = "";
    if (!files.length) { errorEl.textContent = "Choose at least one photo or video first."; return; }
    if (!consentToPublish) {
      errorEl.textContent = "Please confirm that you have permission to share these files publicly.";
      return;
    }
    submit.disabled = true;
    submit.textContent = "Sending your memories…";
    communityPicker.setBusy(true);
    try {
      const result = await api.communityUpload({
        files,
        name: root.querySelector("#communityUploaderName").value.trim(),
        caption: root.querySelector("#communityUploadCaption").value.trim(),
        consentToPublish
      });
      communityPicker.clear();
      root.querySelector("#communityUploaderName").value = "";
      root.querySelector("#communityUploadCaption").value = "";
      root.querySelector("#communityUploadConsent").checked = false;
      closeCommunityUpload();
      toast(result.message || "Your memories were received for review.", "success", 5500);
    } catch (error) {
      errorEl.textContent = error.message || "Couldn't upload those memories. Please try again.";
      communityPicker.setBusy(false);
    } finally {
      submit.disabled = false;
      submit.textContent = "Send to the memory club ↗";
    }
  });

  if (shareSession) {
    sharePicker = createPhotoPicker({ multiple: true });
    root.querySelector("#shareMemoryPicker").appendChild(sharePicker.element);
    root.querySelector("#shareMemoryForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const errorEl = root.querySelector("#shareMemoryError");
      const submit = root.querySelector("#shareMemorySubmit");
      errorEl.textContent = "";
      const files = sharePicker.getFiles();
      if (!files.length) { errorEl.textContent = "Choose at least one photo or video first."; return; }
      const activeSession = loadSession();
      if (!activeSession) { errorEl.textContent = "Your participant pass is unavailable. Open My Memories and enter your pass again."; return; }
      const count = files.length;
      submit.disabled = true;
      submit.textContent = "Sending to review…";
      sharePicker.setBusy(true);
      try {
        const result = await api.uploadGalleryBatch({
          code: activeSession.code, token: activeSession.token, files,
          caption: root.querySelector("#shareMemoryCaption").value.trim()
        });
        sharePicker.clear();
        root.querySelector("#shareMemoryCaption").value = "";
        toast(result.message || `${count} ${count === 1 ? "file" : "files"} sent for review.`, "success", 4500);
      } catch (err) {
        errorEl.textContent = err.message;
        toast(err.message, "error", 5000);
      } finally {
        sharePicker.setBusy(false);
        submit.disabled = false;
        submit.textContent = "Send to review";
      }
    });
  }

  const isPeople = () => tab === "common" || tab === "staff";

  function updateFilterBadge() {
    const badge = root.querySelector("#filterCount");
    if (!badge) return;
    const activeCount = [campus, level, stream, batch].filter(Boolean).length;
    badge.hidden = activeCount === 0;
    badge.textContent = activeCount ? String(activeCount) : "";
  }

  function renderFilters() {
    const filterGrid = filters.querySelector("#galleryFilterGrid");
    filterGrid.replaceChildren();

    const addSelect = (labelText, id, choices, selected, placeholder, disabled, onChange) => {
      const field = document.createElement("label");
      field.className = "gallery-filter-field";

      const label = document.createElement("span");
      label.textContent = labelText;

      const select = document.createElement("select");
      select.className = "select";
      select.id = id;
      select.disabled = disabled;
      if (placeholder !== null) select.add(new Option(placeholder, ""));
      choices.forEach(([value, title]) => select.add(new Option(title, value)));
      select.value = selected || "";
      select.addEventListener("change", () => onChange(select.value));

      field.append(label, select);
      filterGrid.appendChild(field);
    };

    addSelect("Campus", "campusSel", CAMPUSES.map((name) => [name, name]), campus,
      tab === "campus" ? "Choose a campus" : "All campuses", false, (value) => {
        campus = value;
        load(true);
      });

    addSelect("Category", "levelSel",
      ["Junior", "Senior", "Long Term"].map((name) => [name, name]),
      level, "All categories", tab !== "common", (value) => {
        level = value;
        load(true);
      });

    addSelect("Stream", "streamSel", ["MPC", "BiPC"].map((name) => [name, name]),
      stream, "All streams", tab !== "common", (value) => {
        stream = value;
        load(true);
      });

    addSelect("Batch", "batchSel", ALL_BATCHES.map((name) => [name, name]),
      batch, tab === "batch" ? "Choose a batch" : "All batches",
      !["common", "batch"].includes(tab), (value) => {
        batch = value;
        load(true);
      });

    const clearFiltersButton = root.querySelector("#clearFilters");
    if (clearFiltersButton) {
      clearFiltersButton.onclick = () => {
        campus = "";
        batch = "";
        level = "";
        stream = "";
        renderFilters();
        load(true);
      };
    }

    updateFilterBadge();
    stateSlot.innerHTML = "";
  }

  function personTile(item) {
    const mediaId = String(item.media_id || "");
    const priority = galleryItems.size < 3 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
    const meta = [item.campus, item.batch || item.role].filter(Boolean).map(esc).join(" · ");
    if (mediaId) galleryItems.set(mediaId, { ...item, media_type: "photo", media_url: item.photo_url });
    return `
      <figure class="tile" data-media-id="${esc(mediaId)}">
        <div class="tile-photo" ${mediaId ? `data-open-media="${esc(mediaId)}" role="button" tabindex="0" aria-label="Open full-size portrait of ${esc(item.name)}"` : ""}><img src="${esc(item.photo_url)}" alt="${esc(item.name)}" ${priority} decoding="async" /></div>
        <figcaption>
          <p class="tile-name">${esc(item.name)}</p><p class="tile-meta">${meta}</p>
          ${item.instagram ? `<a class="tile-ig" href="${esc(item.instagram_url)}" target="_blank" rel="noopener noreferrer">@${esc(item.instagram)}</a>` : ""}
        </figcaption>
      </figure>`;
  }

  function mediaTile(item) {
    const mediaId = String(item.media_id || "");
    const priority = galleryItems.size < 3 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
    const meta = [item.campus, item.batch || fmtDate(item.created_at)].filter(Boolean).map(esc).join(" · ");
    if (mediaId) galleryItems.set(mediaId, item);
    const frame = item.media_type === "video"
      ? `<video src="${esc(item.media_url)}" controls preload="metadata" playsinline></video>`
      : `<img src="${esc(item.media_url)}" alt="${esc(item.caption || "Fest photograph")}" ${priority} decoding="async" />`;
    return `
      <figure class="media-tile" data-media-id="${esc(mediaId)}">
        <div class="media-frame" data-open-media="${esc(mediaId)}" role="button" tabindex="0" aria-label="Open full-size memory">${frame}</div>
        <figcaption class="media-cap">
          <p class="gallery-card-name">${esc(item.contributor_name || "UNVI team")}</p>
          ${item.caption ? `<p class="gallery-card-caption">${esc(item.caption)}</p>` : ""}
          <span>${meta}</span>
          <div class="media-actions">
            <button class="link-btn like-btn${item.liked ? " is-liked" : ""}" data-act="like" ${item.liked ? 'disabled aria-label="Already liked this photo"' : 'aria-label="Like this photo"'}>${ART.heart}<span class="like-count">${item.like_count || 0}</span></button>
            <button class="link-btn report-btn" data-act="report">${ART.flag}</button>
          </div>
        </figcaption>
      </figure>`;
  }

  async function load(reset) {
    if (loading) return;
    if (tab === "campus" && !campus) return showChooseState("Choose a campus","Pick Benz Circle, HT Line, Novotel or Edupugallu.");
    if (tab === "batch" && !batch) return showChooseState("Choose your batch","Select the batch you belong to to open its memory wall.");
    loading = true;
    moreBtn.hidden = true;
    stateSlot.innerHTML = "";
    if (reset) { offset = 0; visibleCount = 0; galleryItems.clear(); grid.className = "gallery-cards-grid"; grid.innerHTML = `<div class="gallery-card-skeleton"></div>`.repeat(12); }
    else moreBtn.textContent = "Loading…";
    try {
      const params = { type: tab, limit: 12, offset, visitor_key: visitorKey };
      if (campus) params.campus = campus;
      if (tab === "common") {
        if (level) params.level = level;
        if (stream) params.stream = stream;
        if (batch) params.cohort = batch;
      }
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
      }
      visibleCount += items.length;
      const nextOffset = Number(data.next_offset);
      offset = Number.isFinite(nextOffset) && nextOffset >= offset ? nextOffset : offset + items.length;
      const hasMore = typeof data.has_more === "boolean" ? data.has_more : items.length === 12;
      countEl.textContent = visibleCount ? `${visibleCount} ${visibleCount === 1 ? "entry" : "entries"}` : "";
      if (!visibleCount && !hasMore) {
        const title = GALLERY_TABS.find((item) => item.key === tab)?.label || "Gallery";
        stateSlot.innerHTML = `<div class="gallery-empty"><h3>No approved memories yet</h3><p>${esc(title)} appears automatically when the uploader has enabled the matching sharing permission. Uploads without that permission stay private.</p></div>`;
      } else if (!visibleCount && hasMore) {
        stateSlot.innerHTML = `<div class="gallery-empty"><p>Checking more approved memories… Use Load more to continue.</p></div>`;
      }
      if (hasMore) { moreBtn.hidden = false; moreBtn.textContent = "Load more"; }
    } catch (err) {
      if (!alive || !root.isConnected) return;
      grid.innerHTML = "";
      stateSlot.innerHTML = `<div class="gallery-empty"><h3>Couldn't load this section</h3><p>${esc(err.message)}</p><button class="btn btn--primary" id="retry">Try again</button></div>`;
      stateSlot.querySelector("#retry")?.addEventListener("click", () => load(true));
    } finally { loading = false; }
  }

  function showChooseState(title, message) {
    grid.innerHTML = ""; grid.className = ""; countEl.textContent = ""; moreBtn.hidden = true;
    stateSlot.innerHTML = `<div class="gallery-empty"><h3>${esc(title)}</h3><p>${esc(message)}</p></div>`;
  }

  async function handleGalleryAction(event) {
    const likeBtn = event.target.closest(".like-btn");
    const reportBtn = event.target.closest(".report-btn");
    if (likeBtn) {
      if (likeBtn.disabled || likeBtn.classList.contains("is-liked")) return;
      const mediaId = likeBtn.closest("[data-media-id]").dataset.mediaId;
      likeBtn.disabled = true;
      try {
        const result = await api.like(mediaId, visitorKey);
        syncLikeEverywhere(mediaId, result.like_count, true);
        likeBtn.querySelector(".like-count").textContent = String(result.like_count);
        likeBtn.classList.add("is-liked");
        likeBtn.disabled = true;
        likeBtn.setAttribute("aria-label", "Already liked this photo");
      } catch (err) {
        likeBtn.disabled = false;
        toast(err.message, "error", 4000);
      }
    }
    if (reportBtn) {
      const mediaId = reportBtn.closest("[data-media-id]").dataset.mediaId;
      const reason = prompt("Why are you reporting this? (inappropriate, not_me, no_consent, spam, other)");
      if (!reason) return;
      const details = prompt("Additional details (optional):") || null;
      reportBtn.disabled = true;
      try { await api.report({ media_id: mediaId, reason, details, visitor_key: visitorKey }); toast("Report sent for review.", "success", 3500); }
      catch (err) { toast(err.message, "error", 5000); }
      finally { reportBtn.disabled = false; }
    }
  }

  function syncLikeEverywhere(mediaId, count, liked) {
    const item = galleryItems.get(mediaId);
    if (item) { item.like_count = count; item.liked = liked; }
    root.querySelectorAll(`[data-media-id="${CSS.escape(mediaId)}"] .like-count`).forEach((node) => { node.textContent = String(count); });
  }

  grid.addEventListener("click", async (event) => {
    if (event.target.closest(".like-btn, .report-btn")) {
      await handleGalleryAction(event);
      return;
    }
    const openTarget = event.target.closest("[data-open-media]");
    if (openTarget && !event.target.closest("video")) openLightbox(openTarget.dataset.openMedia);
  });
  grid.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-open-media]")) {
      event.preventDefault();
      openLightbox(event.target.dataset.openMedia);
    }
  });
  lightbox.addEventListener("click", async (event) => {
    if (event.target === lightbox || event.target.closest("[data-lightbox-close]")) { closeLightbox(); return; }
    if (event.target.closest("[data-lightbox-prev]")) { stepLightbox(-1); return; }
    if (event.target.closest("[data-lightbox-next]")) { stepLightbox(1); return; }
  });
  const onLightboxKey = (event) => {
    if (lightbox.hidden) return;
    if (event.key === "Escape") closeLightbox();
    if (event.key === "ArrowLeft") stepLightbox(-1);
    if (event.key === "ArrowRight") stepLightbox(1);
    if (event.key === "Tab") {
      const focusable = Array.from(lightbox.querySelectorAll('button:not([hidden]), a[href], video[controls]'))
        .filter((element) => !element.disabled);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener("keydown", onLightboxKey);
  lightboxClose.addEventListener("click", closeLightbox);

  moreBtn.addEventListener("click", () => load(false));
  // Infinite scroll requests larger, efficient pages while retaining the button fallback.
  const moreObserver = typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !moreBtn.hidden && !loading && alive) {
          load(false);
        }
      }, { root: null, rootMargin: "420px 0px", threshold: 0 })
    : null;
  moreObserver?.observe(moreBtn);

  renderFilters();
  heading.textContent = "Community uploads";
  load(true);
  initReveals(root);
  return () => {
    alive = false;
    moreObserver?.disconnect();
    document.removeEventListener("keydown", onLightboxKey);
    document.body.classList.remove("archive-viewing");
    if (sharePicker) sharePicker.destroy();
  };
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
          <div class="field" data-field="staff_code">
            <label class="field-label" for="n-staff">For</label>
            <select class="select" id="n-staff" name="staff_code"><option value="">Loading staff…</option></select>
            <p class="error-text" data-error="staff_code"></p>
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
        plates.innerHTML = `<div class="empty-state empty-state--inline"><h2>No one listed yet</h2><p>Staff appear here once they register and switch on "Allow students to find me on the appreciation wall".</p><a class="btn btn--primary" href="#/faculty">Faculty &amp; staff registration</a></div>`;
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
          <p class="note-quote">"${esc(n.message)}"</p>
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
        staffGallery.innerHTML = `<div class="empty-state empty-state--inline"><h2>Nothing published yet</h2><p>Staff portraits and team photographs appear automatically when the matching sharing permission is enabled.</p></div>`;
        return;
      }
      staffGallery.innerHTML = `
        ${p.length ? `<div class="scrapbook">${p.map((i) => `
          <figure class="tile">
            <div class="tile-photo"><img src="${esc(i.photo_url)}" alt="${esc(i.name)}" loading="lazy" /></div>
            <figcaption>
              <p class="tile-name">${esc(i.name)}</p>
              <p class="tile-meta">${esc([i.campus, i.role].filter(Boolean).join(" · "))}</p>
              <a class="tile-ig" href="${esc(i.instagram_url)}" target="_blank" rel="noopener noreferrer">${ART.ig}@${esc(i.instagram)}</a>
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
    filterName.textContent = person ? `Showing notes for ${person.name} — click "All notes" to clear.` : "";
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
    const staffDirectoryId = staffSel.value;
    let bad = false;
    const fail = (name, msg) => {
      root.querySelector(`#noteForm [data-error="${name}"]`).textContent = msg;
      root.querySelector(`#noteForm [data-field="${name}"]`).classList.add("has-error");
      bad = true;
    };
    if (!author) fail("author_name", "Please add your name.");
    if (!staffDirectoryId) fail("staff_code", "Please choose who this is for.");
    if (message.length < 5) fail("message", "Please write at least a few words.");
    if (bad) return;

    noteBtn.disabled = true;
    noteBtn.textContent = "Sending…";
    try {
      await api.staffWall({ action: "submit", author_name: author, message, staff_directory_id: staffDirectoryId });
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
  if (!session) {
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <p class="eyebrow reveal">GROUP MEMORIES</p>
          <h1 class="page-title reveal">Your people, <em>your moments.</em></h1>
          <p class="page-sub reveal">Tag the friends who made the moment with you.</p>
        </div>
        <section class="panel group-signin-panel">
          <h3>Open your memory card first</h3>
          <p>Your name and participant ID fill in automatically when your memory is open on this device. No separate PIN is needed here.</p>
          <a class="btn btn--soft" href="#/memories">Open My Memories</a>
        </section>
      </div>`;
    return;
  }

  let alive = true;
  let codes = [];
  let openDetail = null;
  const codePeople = new Map();

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <p class="eyebrow reveal">GROUP MEMORIES</p>
        <h1 class="page-title reveal">Your people, <em>your moments.</em></h1>
        <p class="page-sub reveal">Choose a group photo and tag the friends who are in it.</p>
      </div>

      <div class="mem-grid group-page-layout" style="grid-template-columns:1fr;max-width:820px">
        <section class="panel reveal group-upload-panel" style="margin-top:0">
          <h3>Add a group photo</h3>
          <p>Your name and ID are shown below. Add the participant IDs of the friends you want to tag.</p>
          <p class="field-help">Group-photo permission is managed in <a class="link-btn" href="#/memories">My Memories</a>.</p>
          <div class="group-identity" id="groupIdentity">
            <div><span>YOUR NAME</span><strong>Loading your details…</strong></div>
            <div><span>YOUR PARTICIPANT ID</span><strong>${esc(session.code)}</strong></div>
          </div>
          <div id="groupPicker"></div>
          <div class="field" style="margin-top:18px">
            <label class="field-label" for="g-code">Who do you want to tag?</label>
            <div class="chips" id="chips"></div>
            <div class="group-code-row">
              <input class="input" id="g-code" placeholder="Enter your friend's participant ID" autocapitalize="characters" />
              <button type="button" class="group-add-friend" id="addFriendCode" aria-label="Add person to tag" title="Add person">+</button>
            </div>
            <p class="field-help">Enter an ID and tap +. They'll receive a request to approve the tag.</p>
            <p class="error-text" id="codeError"></p>
          </div>
          <p class="form-error" id="groupError" role="alert"></p>
          <button class="btn-submit" id="createBtn"><span id="createLabel">Save group photo</span></button>
        </section>
      </div>

      <section class="panel reveal" id="invitesSection" style="max-width:820px;margin:24px auto 0">
        <div class="section-head"><span class="section-num">01</span><h2 class="section-title">Waiting for you</h2></div>
        <div id="invites"></div>
      </section>
      <section class="panel reveal" id="memoriesSection" style="max-width:820px;margin:18px auto 0">
        <div class="section-head"><span class="section-num">02</span><h2 class="section-title">Your group memories</h2></div>
        <div id="memories"></div>
      </section>
      <div id="detailSlot"></div>
    </div>`;

  const picker = createPhotoPicker({ multiple: true, allowVideo: false });
  root.querySelector("#groupPicker").appendChild(picker.element);
  const groupIdentity = root.querySelector("#groupIdentity");
  api.manage({ ...session, action: "lookup" }).then((data) => {
    if (!alive || !root.isConnected || !groupIdentity) return;
    const profile = data.profile || {};
    groupIdentity.innerHTML = `
      <div><span>YOUR NAME</span><strong>${esc(profile.name || "Participant")}</strong></div>
      <div><span>YOUR PARTICIPANT ID</span><strong>${esc(profile.participant_code || session.code)}</strong></div>`;
  }).catch(() => {
    if (!alive || !root.isConnected || !groupIdentity) return;
    groupIdentity.querySelector("div:first-child strong").textContent = "Your saved profile";
  });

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
    chipsEl.innerHTML = codes.map((code) => {
      const friend = codePeople.get(code);
      const displayName = friend?.display_name || "Checking participant ID…";
      return `<span class="code-chip group-friend-chip">
        <span class="group-friend-meta"><strong>${esc(displayName)}</strong><small>${esc(code)}</small></span>
        <button type="button" data-remove="${esc(code)}" aria-label="Remove ${esc(displayName)}">×</button>
      </span>`;
    }).join("");
  }

  chipsEl.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove]");
    if (!button) return;
    codes = codes.filter((code) => code !== button.dataset.remove);
    codePeople.delete(button.dataset.remove);
    renderChips();
  });

  async function addCode(raw) {
    const code = String(raw || "").trim().toUpperCase();
    codeError.textContent = "";
    if (!code) return false;
    if (!CODE_RE.test(code)) { codeError.textContent = "IDs look like UNVI-260001."; return false; }
    if (code === session.code) { codeError.textContent = "That's your own ID — you're already included."; return false; }
    if (codes.includes(code)) { codeError.textContent = "That ID is already added."; return false; }

    codes.push(code);
    codePeople.set(code, null);
    renderChips();
    try {
      const result = await api.group({ ...session, action: "lookup_codes", codes: [code] });
      const friend = (result.people || []).find((person) => person.participant_code === code);
      if (!friend) throw new Error("That participant couldn't be added. Check the ID and try again.");
      codePeople.set(code, friend);
      renderChips();
      return true;
    } catch (error) {
      codes = codes.filter((item) => item !== code);
      codePeople.delete(code);
      renderChips();
      codeError.textContent = error?.message || "Couldn't look up that participant ID.";
      return false;
    }
  }

  async function addCurrentFriend() {
    const button = root.querySelector("#addFriendCode");
    button.disabled = true;
    button.textContent = "…";
    await addCode(codeInput.value);
    codeInput.value = "";
    button.disabled = false;
    button.textContent = "+";
    codeInput.focus();
  }

  root.querySelector("#addFriendCode").addEventListener("click", addCurrentFriend);
  codeInput.addEventListener("keydown", async (event) => {
    if (event.key === "Enter" || event.key === "," || event.key === " ") {
      event.preventDefault();
      await addCurrentFriend();
    } else if (event.key === "Backspace" && codeInput.value === "" && codes.length) {
      const last = codes.pop();
      codePeople.delete(last);
      renderChips();
    }
  });

  async function loadLists() {
    invitesEl.innerHTML = `<div class="loading-state" style="margin:16px auto"><span class="spinner spinner--dark"></span><p>Checking for invitations…</p></div>`;
    memoriesEl.innerHTML = "";
    try {
      const data = await api.group({ ...session, action: "list" });
      if (!alive || !root.isConnected) return;
      const invites = data.invites || [];
      const memories = data.memories || [];

      invitesEl.innerHTML = invites.length
        ? `<div class="invite-list">${invites.map((item) => `
            <article class="invite-card">
              <div class="invite-thumb">${item.photo_url ? `<img src="${esc(item.photo_url)}" alt="Group photo invitation" loading="lazy" />` : ""}</div>
              <div class="invite-body">
                <p>Group photo</p>
                <span>Linked by ${esc(item.uploaded_by)} · ${esc(fmtDate(item.created_at))}</span>
                <div class="pass-actions">
                  <button class="btn btn--soft btn--sm" data-respond="approve" data-id="${esc(item.media_id)}">Approve tag</button>
                  <button class="btn btn--danger btn--sm" data-respond="reject" data-id="${esc(item.media_id)}">Decline</button>
                </div>
              </div>
            </article>`).join("")}</div>`
        : `<div class="empty-state empty-state--inline"><h2>Nothing waiting</h2><p>When a friend tags you, the request appears here for your approval.</p></div>`;

      memoriesEl.innerHTML = memories.length
        ? `<div class="memory-grid">${memories.map((item) => `
            <button class="memory-card" data-open="${esc(item.media_id)}">
              <div class="memory-thumb">${item.photo_url ? `<img src="${esc(item.photo_url)}" alt="Group memory" loading="lazy" />` : ""}</div>
              <div class="memory-info">
                <p>Group photo</p>
                <span>${item.is_owner ? "Uploaded by you" : `By ${esc(item.uploaded_by)}`} · ${esc(fmtDate(item.created_at))}</span>
              </div>
            </button>`).join("")}</div>`
        : `<div class="empty-state empty-state--inline"><h2>No group memories yet</h2><p>Choose a group photo above and tag friends by their participant IDs.</p></div>`;

      wireImages(root);
    } catch (error) {
      if (!alive || !root.isConnected) return;
      invitesEl.innerHTML = `<div class="empty-state empty-state--inline"><h2>Couldn't load</h2><p>${esc(error.message)}</p><button class="btn btn--primary" id="retryGroups">Try again</button></div>`;
      memoriesEl.innerHTML = "";
      invitesEl.querySelector("#retryGroups")?.addEventListener("click", loadLists);
    }
  }

  invitesEl.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-respond]");
    if (!button) return;
    button.disabled = true;
    button.textContent = "Saving…";
    try {
      await api.group({ ...session, action: "respond", media_id: button.dataset.id, decision: button.dataset.respond });
      toast(button.dataset.respond === "approve" ? "Added to your group memories." : "Tag declined.", "success", 3500);
      detailSlot.innerHTML = "";
      loadLists();
    } catch (error) {
      button.disabled = false;
      button.textContent = button.dataset.respond === "approve" ? "Approve tag" : "Decline";
      toast(error.message, "error", 5000);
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
              <h3>Group photo</h3>
              <p style="margin:4px 0 0;font-size:12px;color:var(--ink-soft)">${esc(fmtDate(photo.created_at))} · ${members.length} ${members.length === 1 ? "person" : "people"} linked</p>
            </div>
            <button class="link-btn" id="closeDetail">Close</button>
          </div>
          <div class="detail-layout">
            <div class="detail-photo">${photo.photo_url ? `<img src="${esc(photo.photo_url)}" alt="Group photo" />` : ""}</div>
            <div>
              <span class="pass-label">FRIENDS IN THIS PHOTO</span>
              <div class="member-list">
                ${members.map((member) => `
                  <div class="member-row">
                    <span>${esc(member.name || "Participant")} · ${esc(member.participant_code || "")}</span>
                    <span class="dot dot--${esc(member.approval_status)}" title="${esc(member.approval_status)}"></span>
                  </div>`).join("")}
              </div>
              ${photo.is_owner ? `
                <div class="field" style="margin-top:16px">
                  <label class="field-label" for="inviteCode">Tag another friend</label>
                  <input class="input" id="inviteCode" placeholder="UNVI-260001" autocapitalize="characters" />
                  <p class="error-text" id="inviteError"></p>
                </div>
                <button class="btn btn--soft btn--sm" id="inviteBtn">Send tag request</button>
                <div class="danger-zone" style="margin-top:18px">
                  <h4>Delete this photo</h4>
                  <p>Removes it for everyone linked to it. This cannot be undone.</p>
                  <button class="btn btn--danger btn--sm" id="deletePhoto">Delete for everyone</button>
                </div>` : `
                <div class="danger-zone" style="margin-top:18px">
                  <h4>Remove your tag</h4>
                  <p>You'll be unlinked from this photo. The uploader keeps it for everyone else who approved.</p>
                  <button class="btn btn--danger btn--sm" id="removeMe">Remove my tag</button>
                </div>`}
            </div>
          </div>
        </section>`;

      detailSlot.querySelector("#closeDetail").addEventListener("click", () => { openDetail = null; detailSlot.innerHTML = ""; });
      detailSlot.querySelector("#inviteBtn")?.addEventListener("click", async () => {
        const input = detailSlot.querySelector("#inviteCode");
        const errEl = detailSlot.querySelector("#inviteError");
        const value = input.value.trim().toUpperCase();
        errEl.textContent = "";
        if (!CODE_RE.test(value)) { errEl.textContent = "IDs look like UNVI-260001."; return; }
        const button = detailSlot.querySelector("#inviteBtn");
        button.disabled = true;
        button.textContent = "Sending…";
        try {
          const result = await api.group({ ...session, action: "invite", media_id: mediaId, codes: [value] });
          toast(result.invited ? "Invitation sent." : "That person is already linked.", "success", 3500);
          showDetail(mediaId);
        } catch (error) {
          errEl.textContent = error.message;
          button.disabled = false;
          button.textContent = "Send tag request";
        }
      });
      detailSlot.querySelector("#deletePhoto")?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        if (button.dataset.confirm !== "yes") {
          button.dataset.confirm = "yes";
          button.textContent = "Tap again to delete permanently";
          window.setTimeout(() => { if (button.isConnected) { button.dataset.confirm = ""; button.textContent = "Delete for everyone"; } }, 4000);
          return;
        }
        button.disabled = true;
        button.textContent = "Deleting…";
        try {
          await api.group({ ...session, action: "delete_photo", media_id: mediaId });
          toast("Group photo deleted.", "success", 3500);
          openDetail = null;
          detailSlot.innerHTML = "";
          loadLists();
        } catch (error) {
          button.disabled = false;
          button.textContent = "Delete for everyone";
          toast(error.message, "error", 5000);
        }
      });
      detailSlot.querySelector("#removeMe")?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = "Removing…";
        try {
          await api.group({ ...session, action: "remove_me", media_id: mediaId });
          toast("Your tag was removed.", "success", 3500);
          openDetail = null;
          detailSlot.innerHTML = "";
          loadLists();
        } catch (error) {
          button.disabled = false;
          button.textContent = "Remove my tag";
          toast(error.message, "error", 5000);
        }
      });
    } catch (error) {
      if (!alive || !root.isConnected) return;
      detailSlot.innerHTML = `<div class="empty-state empty-state--inline"><h2>Couldn't open this memory</h2><p>${esc(error.message)}</p></div>`;
    }
  }

  memoriesEl.addEventListener("click", (event) => {
    const button = event.target.closest("[data-open]");
    if (button) showDetail(button.dataset.open);
  });

  createBtn.addEventListener("click", async () => {
    groupError.textContent = "";
    const files = picker.getFiles();
    if (!files.length) { groupError.textContent = "Choose at least one group photo."; return; }
    if (files.length > 5) { groupError.textContent = "Choose up to five group photos at a time."; return; }
    if (codeInput.value.trim()) await addCurrentFriend();
    if (codeError.textContent || codes.some((code) => !codePeople.get(code))) return;

    createBtn.disabled = true;
    createLabel.textContent = `Saving ${files.length} group ${files.length === 1 ? "photo" : "photos"}…`;
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    createBtn.prepend(spinner);
    picker.setBusy(true);

    try {
      const result = await api.createGroup({ ...session, files, codes });
      if (result.failures?.length) {
        const failedNames = result.failures.map((item) => item.name).join(", ");
        groupError.textContent = `Saved ${result.saved} of ${result.total} photos. Retry these files: ${failedNames}.`;
        toast(`Saved ${result.saved} group photos. Some files need to be retried.`, "error", 6500);
        picker.clear();
      } else {
        toast(`Saved ${result.saved} group ${result.saved === 1 ? "photo" : "photos"}. ${result.invited || 0} ${result.invited === 1 ? "person was" : "people were"} invited to approve the tag.`, "success", 5500);
        codes = [];
        codePeople.clear();
        renderChips();
        picker.clear();
      }
      loadLists();
    } catch (error) {
      groupError.textContent = error.message;
      toast(error.message, "error", 6000);
    } finally {
      picker.setBusy(false);
      spinner.remove();
      createBtn.disabled = false;
      createLabel.textContent = "Save group photo";
    }
  });

  renderChips();
  loadLists();
  initReveals(root);
  return () => {
    alive = false;
    picker.destroy();
  };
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
      // Do not erase a valid saved pass for a temporary network, rate-limit,
      // timeout or server error. Only clear credentials when the API rejects
      // the session or confirms that the participant record is gone.
      if (err?.status === 401 || err?.status === 410) clearSession();
      root.innerHTML = `<div class="page"><div class="empty-state"><h2>We couldn't open your shelf</h2><p>${esc(err.message)}</p><a class="btn btn--primary" href="#/memories">Try again</a></div></div>`;
      return;
    }
    if (!alive || !root.isConnected) return;

    const p = data.profile;
    const portrait = data.portrait;
    const storage = data.storage;
    const isStaff = p.participant_type === "Staff";
    const pendingDelete = p.status === "deletion_requested";
    if (isStaff) document.documentElement.dataset.theme = "faculty";

    const badge = !portrait ? `<span class="badge badge--none">NO PHOTO</span>`
      : portrait.moderation_status === "approved" ? `<span class="badge badge--approved">APPROVED</span>`
      : portrait.moderation_status === "pending" ? `<span class="badge badge--pending">PRIVATE</span>`
      : `<span class="badge badge--rejected">NOT APPROVED</span>`;

    const consentDefs = isStaff ? [
      ["directory", "Findable on the appreciation wall", "Name, role and campus so students can address a note to you."],
      ["gallery", "Staff and team galleries", "Approved photographs in staff collections."],
      ["common_gallery", "Public staff gallery with Instagram", p.instagram ? "Portrait, name, role, campus and your Instagram link." : "Add your Instagram below to enable this."],
      ["social", "Social media attribution", p.instagram ? "Your Instagram may be tagged in public staff photos." : "Add your Instagram below to enable this."]
    ] : [
      ["gallery", "Use my photo in fest galleries", "Campus, batch and fest collections."],
      ["common_gallery", "Show me in the Common Gallery", p.instagram ? "Photo, name, campus, batch and your Instagram link." : "Add your Instagram below to enable this."],
      ["group", "Group photo participation", "Allow others to link my ID in group photos they upload."],
      ["social", "Social media attribution", p.instagram ? "My Instagram may be tagged in public photos." : "Add your Instagram below to enable this."],
      ["directory", "List me in the participant directory", "Name, campus and batch only."]
    ];

    const storageHTML = storage ? `
      <section class="panel">
        <h3>Your storage</h3>
        <p>${esc(Math.round(storage.bytes_used / 1024 / 1024))} MB of ${esc(Math.round(storage.quota_bytes / 1024 / 1024))} MB used · ${storage.file_count} ${storage.file_count === 1 ? "file" : "files"}</p>
        <div style="height:8px;background:var(--cream);border-radius:99px;overflow:hidden;margin-top:8px">
          <div style="height:100%;background:var(--accent);width:${Math.min(100, Math.round((storage.bytes_used / storage.quota_bytes) * 100))}%;transition:width .6s var(--ease)"></div>
        </div>
      </section>` : "";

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
            <div class="mem-portrait-img">${portrait?.photo_url ? (portrait.media_type === "video" ? `<video src="${esc(portrait.photo_url)}" controls playsinline muted preload="metadata" aria-label="Your memory video"></video>` : `<img src="${esc(portrait.photo_url)}" alt="Your portrait" />`) : ART.star}</div>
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
                const disabled = ((key === "common_gallery" || key === "social") && !p.instagram) || pendingDelete;
                return `<label class="consent-item ${on ? "is-on" : ""} ${disabled ? "is-disabled" : ""}">
                  <span class="switch"><input type="checkbox" data-consent="${key}" ${on ? "checked" : ""} ${disabled ? "disabled" : ""} /><span class="switch-track"></span></span>
                  <span class="consent-copy"><strong>${esc(title)}</strong><p>${esc(copy)}</p></span>
                </label>`;
              }).join("")}
            </div>
          </section>

          <section class="panel">
            <h3>Your Instagram</h3>
            <p>Optional. Your profile is shown only where you have explicitly permitted it.</p>
            <div class="field">
              <label class="field-label" for="m-ig">Instagram</label>
              <input class="input" id="m-ig" maxlength="30" value="${esc(p.instagram || "")}" placeholder="@yourusername" />
            </div>
            <p class="form-error" id="profileError" role="alert"></p>
            <button class="btn btn--soft" id="saveProfile">Save details</button>
          </section>

          <section class="panel">
            <h3>${p.has_password ? "Update your 4-digit PIN" : "Create your 4-digit PIN"}</h3>
            <p>Your participant ID is shareable. Your 4-digit PIN is the private key for My Memories on a new device.</p>
            <form id="memoryPasswordForm" novalidate>
              <div class="field">
                <label class="field-label" for="m-new-password">New 4-digit PIN</label>
                <input class="input pin-input" id="m-new-password" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" placeholder="••••" />
              </div>
              <div class="field">
                <label class="field-label" for="m-confirm-password">Confirm your PIN</label>
                <input class="input pin-input" id="m-confirm-password" type="password" inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4" autocomplete="off" placeholder="••••" />
              </div>
              <p class="form-error" id="memoryPasswordError" role="alert"></p>
              <button class="btn btn--soft" type="submit" id="saveMemoryPassword">${p.has_password ? "Update 4-digit PIN" : "Set my PIN"}</button>
            </form>
          </section>

          <section class="panel">
            <h3>Your photo or video</h3>
            <p>${portrait ? (portrait.moderation_status === "rejected" ? esc(portrait.rejection_reason || "The team asked for a different photo or video.") : "Replacing your media sends the new file back for review.") : "No photo or video on file yet."}</p>
            <div id="memPicker"></div>
            <div class="pass-actions" style="margin-top:14px">
              <button class="btn btn--soft" id="uploadBtn" ${pendingDelete ? "disabled" : ""}>Upload this photo or video</button>
              ${portrait ? `<button class="btn btn--danger" id="removePhoto">Remove my photo or video</button>` : ""}
            </div>
          </section>

          ${storageHTML}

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

    const picker = createPhotoPicker({ variant: isStaff ? "faculty" : "student", allowVideo: true, participantStorage: true });
    pickerRef = picker;
    root.querySelector("#memPicker").appendChild(picker.element);

    root.querySelector("#copyId").addEventListener("click", () => copyText(p.participant_code, "Participant ID"));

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

    root.querySelector("#memoryPasswordForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const password = root.querySelector("#m-new-password").value;
      const confirm = root.querySelector("#m-confirm-password").value;
      const error = root.querySelector("#memoryPasswordError");
      const button = root.querySelector("#saveMemoryPassword");
      error.textContent = "";
      if (!/^\d{4}$/.test(password)) {
        error.textContent = "Choose exactly 4 digits for your PIN.";
        return;
      }
      if (password !== confirm) {
        error.textContent = "Those PINs do not match yet.";
        return;
      }
      button.disabled = true;
      button.textContent = "Saving…";
      try {
        await api.manage({ ...session, action: "set_password", new_password: password });
        root.querySelector("#m-new-password").value = "";
        root.querySelector("#m-confirm-password").value = "";
        button.textContent = "PIN saved";
        toast("Your 4-digit PIN has been updated.", "success", 3500);
      } catch (err) {
        error.textContent = err.message;
        button.disabled = false;
        button.textContent = p.has_password ? "Update 4-digit PIN" : "Set my PIN";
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
      if (!file) { toast("Choose a photo or video first.", "error", 3000); return; }
      btn.disabled = true;
      btn.textContent = "Uploading…";
      picker.setBusy(true);
      try {
        await api.uploadPortrait({ ...session, file });
        toast("Your media is saved. Public sharing follows the permissions you've enabled.", "success", 4000);
        picker.destroy();
        renderRoute();
      } catch (err) {
        picker.setBusy(false);
        btn.disabled = false;
        btn.textContent = "Upload this photo or video";
        toast(err.message, "error", 6000);
      }
    });

    root.querySelector("#removePhoto")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Removing…";
      try {
        await api.removePortrait(session);
        toast("Your photo or video was removed.", "success", 3000);
        picker.destroy();
        renderRoute();
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "Remove my photo or video";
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
          toast(err.message, "error", 5000);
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
  sb, configured, invoke, presignAndUpload, toast, esc, initReveals, reduced,
  CAMPUSES, ALL_BATCHES, fmtDate
}), { title: "Back office", theme: "faculty" });

fallbackHandler = renderWelcome;
addEventListener("hashchange", renderRoute);
renderRoute();
