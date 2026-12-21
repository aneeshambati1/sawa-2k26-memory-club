/* ==========================================================================
   UNVI 2K26 — THE MEMORY CLUB
   Application bootstrapper.
   - Default route: Redesigned Memory Chronicle 3D browser game (/src/unvi/*).
   - Rollback route (#/legacy): Previous 3D prototype (/src/game/*).
   - Preserved route (#/admin): Existing role-gated back-office console.
   ========================================================================== */

import "./unvi/ui/theme.css";
import { UnviGameEngine } from "./unvi/engine";
import { GameHUD } from "./unvi/ui/GameHUD";
import { CAMPUSES } from "./unvi/constants";

const rootEl = document.getElementById("root");
let activeEngine = null;
let activeUI = null;
let activeCharTest = null;
let activeMode = null; // "unvi" | "legacy" | "admin" | "char-test"
let adminStylesLoaded = false;
let legacyStylesLoaded = false;
let bootSeq = 0;

function teardownGame() {
  if (activeCharTest) {
    activeCharTest.dispose();
    activeCharTest = null;
  }
  if (activeUI) {
    activeUI.dispose();
    activeUI = null;
  }
  if (activeEngine) {
    activeEngine.dispose();
    activeEngine = null;
  }
  if (activeMode === "unvi" || activeMode === "legacy" || activeMode === "char-test") {
    activeMode = null;
  }
}

function bootUnviGame() {
  if (!rootEl) return;
  document.body.classList.remove("is-admin-route");
  if (activeMode === "unvi" && activeEngine) return;

  teardownGame();
  const seq = ++bootSeq;
  activeMode = "unvi";

  rootEl.innerHTML = "";
  const canvasHost = document.createElement("div");
  canvasHost.className = "us-canvas-layer";
  canvasHost.style.position = "fixed";
  canvasHost.style.inset = "0";
  canvasHost.style.zIndex = "1";

  let uiRef = null;
  const engine = new UnviGameEngine(canvasHost, {
    onDiscovery: (name, tagline) => uiRef?.showDiscovery(name, tagline),
    onInteract: () => uiRef?.handleInteract(),
    onContextLost: (lost) => uiRef?.setContextLost(lost),
  });
  const ui = new GameHUD(rootEl, engine);
  uiRef = ui;
  const uiCanvasSlot = ui.mount();
  uiCanvasSlot.replaceWith(canvasHost);

  activeEngine = engine;
  activeUI = ui;

  engine.init().catch((err) => {
    if (seq !== bootSeq) return;
    console.error("[UNVI] Failed to initialize Memory Chronicle 3D engine:", err);
    const label = rootEl.querySelector("[data-loading-msg]");
    if (label) {
      label.textContent = "WebGL could not start on this device. Please ensure hardware or software WebGL is enabled and refresh.";
    }
  });
}

async function bootLegacyGame() {
  if (!rootEl) return;
  document.body.classList.remove("is-admin-route");
  if (activeMode === "legacy" && activeEngine) return;

  teardownGame();
  const seq = ++bootSeq;
  activeMode = "legacy";

  if (!legacyStylesLoaded) {
    await import("./game/game.css");
    legacyStylesLoaded = true;
  }
  const [{ GameEngine }, { GameUI }] = await Promise.all([
    import("./game/engine"),
    import("./game/ui"),
  ]);
  if (seq !== bootSeq) return;

  rootEl.innerHTML = "";
  const canvasHost = document.createElement("div");
  canvasHost.className = "ug-canvas-host";
  canvasHost.style.position = "fixed";
  canvasHost.style.inset = "0";
  canvasHost.style.zIndex = "1";

  const engine = new GameEngine(canvasHost);
  const ui = new GameUI(rootEl, engine);
  const uiCanvasSlot = ui.mount();
  uiCanvasSlot.replaceWith(canvasHost);

  activeEngine = engine;
  activeUI = ui;

  engine.init().catch((err) => {
    if (seq !== bootSeq) return;
    console.error("[UNVI Legacy] Failed to initialize 3D game engine:", err);
    const label = rootEl.querySelector("[data-loading-label]");
    if (label) {
      label.textContent = "WebGL could not start on this device. Please ensure hardware or software WebGL is enabled and refresh.";
    }
  });
}

/* ---------- PRESERVED ADMIN BACK-OFFICE (#/admin) ---------- */
const NEON_URL = import.meta.env.VITE_NEON_URL || "";
const API_BASE = "/api";
const ALL_BATCHES = [
  "NRG",
  "Mains",
  "Advanced",
  "MPC Long Term",
  "Bio Long Term",
  "Bio First Year Mains",
  "Bio Second Year Mains",
];

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] || c,
  );
}

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "";
  }
}

function reduced() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function initReveals(root) {
  root.querySelectorAll(".reveal").forEach((el) => el.classList.add("is-visible"));
}

let adminToastTimer = 0;
function adminToast(msg) {
  let el = document.querySelector(".ug-admin-toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "ug-toast ug-admin-toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = String(msg || "");
  el.classList.add("is-visible");
  window.clearTimeout(adminToastTimer);
  adminToastTimer = window.setTimeout(() => el.classList.remove("is-visible"), 3400);
}

async function readApiResponse(res, fallback) {
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) throw new Error(data.error || fallback || "Something went wrong. Please try again.");
  return data;
}

async function mountAdmin() {
  if (!rootEl) return;
  teardownGame();
  ++bootSeq;
  activeMode = "admin";
  document.body.classList.add("is-admin-route");

  if (!adminStylesLoaded) {
    await Promise.all([import("./style.css"), import("./style-fixes.css")]);
    adminStylesLoaded = true;
  }

  const [{ createClient }, { createAdminPage }] = await Promise.all([
    import("@neon/neon-js/supabase"),
    import("./admin.js"),
  ]);

  const localAuthStub = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      signInWithOtp: async () => ({
        data: null,
        error: { message: "Admin sign-in requires Neon Auth (set VITE_NEON_URL and NEON_AUTH_JWKS_URL)." },
      }),
      verifyOtp: async () => ({
        data: null,
        error: { message: "Admin sign-in requires Neon Auth (set VITE_NEON_URL and NEON_AUTH_JWKS_URL)." },
      }),
      signOut: async () => ({ error: null }),
    },
  };
  const sb = NEON_URL ? createClient(NEON_URL) : localAuthStub;

  async function currentAccessToken() {
    try {
      const { data } = await sb.auth.getSession();
      return data?.session?.access_token || "";
    } catch {
      return "";
    }
  }

  async function invoke(name, body, timeout = 20000) {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), timeout);
    try {
      const token = await currentAccessToken();
      const headers = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/${name}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body || {}),
        signal: ctrl.signal,
      });
      return await readApiResponse(res, "The server request failed.");
    } catch (err) {
      if (err?.name === "AbortError") throw new Error("The server took too long. Please try again.");
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function presignAndUpload(uploadKind, files, metadata = {}) {
    if (!Array.isArray(files) || !files.length) throw new Error("Choose a file first.");
    const token = await currentAccessToken();
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}/presign-upload`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        upload_kind: uploadKind,
        files: files.map((file) => ({ name: file.name, type: file.type, size: file.size })),
        ...metadata,
      }),
    });
    const prepared = await readApiResponse(res, "Couldn't prepare the upload.");
    const uploads = prepared.uploads || [];
    if (uploads.length !== files.length) throw new Error("The upload service returned an incomplete batch.");
    const results = await Promise.all(
      uploads.map(async (upload, index) => {
        const file = files[index];
        const put = await fetch(upload.upload_url, {
          method: upload.method || "PUT",
          headers: upload.headers || { "Content-Type": file.type },
          body: file,
          mode: "cors",
          credentials: "omit",
        });
        if (!put.ok) {
          throw new Error(`${file.name || "File"} couldn't be uploaded to private storage (${put.status}).`);
        }
        return upload;
      }),
    );
    return { ...prepared, uploads: results };
  }

  rootEl.innerHTML = `
    <div style="padding:12px 20px;border-bottom:1px solid #dfd3bd;background:#f7f0e2;display:flex;align-items:center;justify-content:space-between;gap:12px;">
      <a href="#/" style="font-weight:600;color:#2b231b;text-decoration:none;font-size:13px;">← Return to 3D Campus</a>
      <span style="font-size:12px;color:#6e604f;">UNVI 2K26 — Back Office</span>
    </div>
    <div id="adminMount"></div>
  `;

  const renderAdmin = createAdminPage({
    sb,
    configured: true,
    invoke,
    presignAndUpload,
    toast: adminToast,
    esc,
    initReveals,
    reduced,
    CAMPUSES: [...CAMPUSES],
    ALL_BATCHES,
    fmtDate,
  });
  const mountNode = rootEl.querySelector("#adminMount");
  if (mountNode) renderAdmin(mountNode);
}

async function bootCharTest() {
  if (!rootEl) return;
  document.body.classList.remove("is-admin-route");
  if (activeMode === "char-test" && activeCharTest) return;
  teardownGame();
  const seq = ++bootSeq;
  activeMode = "char-test";
  const { CharacterTestScene } = await import("./unvi/test/CharacterTestScene");
  if (seq !== bootSeq) return;
  activeCharTest = new CharacterTestScene(rootEl);
}

function route() {
  const hash = window.location.hash;
  if (hash === "#/admin") {
    mountAdmin();
  } else if (hash === "#/legacy") {
    bootLegacyGame();
  } else if (hash === "#/char-test") {
    bootCharTest();
  } else {
    bootUnviGame();
  }
}

window.addEventListener("hashchange", route);
route();
