/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Landscape-First UI & Interaction Manager.
   Coordinates:
     - Orientation transition screen (portrait mobile -> landscape prompt)
     - Minimal edge HUD & world-accurate minimap
     - Mobile virtual joystick, camera drag pad, stuck-proof Sprint/Jump
     - World-anchored wide holographic Registration & Sign-In Board
     - Fullscreen landscape Photo & Video viewer (exact aspect ratio)
     - Repeatable batch Add Memory uploader (up to 5 files/batch, real progress)
     - My Memories collection + Selectable-text PDF Certificate
     - Expanded interactive Campus/Museum map
     - Pause / Settings / Audio / Quality / F3 Physics Debug overlay
   ========================================================================== */

import {
  confirmCommunityUpload,
  confirmParticipantUploads,
  fetchCertificateData,
  likeMedia,
  listMyUploads,
  lookupParticipant,
  prepareCommunityUpload,
  presignParticipantUpload,
  registerParticipant,
  removeMyMedia,
  reportMedia,
  signInWithPin,
  updateParticipantConsents,
  uploadFileToSignedUrl,
} from "./api";
import { generateCertificatePDF } from "./certificate";
import { GameEngine } from "./engine";
import { gameState } from "./state";
import {
  CAMPUS_LANDMARKS,
  CAMPUSES,
  COHORTS,
  GameLevel,
  GameStateSnapshot,
  InteractionTarget,
  QualityPreset,
  REPORT_REASONS,
  STAFF_ROLES,
  UIFocus,
} from "./types";

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] || c,
  );
}

function fmtBytes(n: number): string {
  if (!n || n < 1024) return `${n || 0} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export class GameUI {
  private root: HTMLElement;
  private engine: GameEngine;
  private toastTimer = 0;
  private dismissPortrait = false;
  private isTouch = false;

  // Cached DOM references
  private canvasHost!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;
  private expandedMapCanvas!: HTMLCanvasElement;
  private locNameEl!: HTMLElement;
  private locSubEl!: HTMLElement;
  private interactBtn!: HTMLButtonElement;
  private interactTextEl!: HTMLElement;
  private interactHintTouch!: HTMLButtonElement;
  private controlsBar!: HTMLElement;
  private hudEl!: HTMLElement;
  private loadingEl!: HTMLElement;
  private loadingFill!: HTMLElement;
  private loadingLabel!: HTMLElement;
  private titleScreenEl!: HTMLElement;
  private tutorialEl!: HTMLElement;
  private tutorialItemsEl!: HTMLElement;
  private cinematicBar!: HTMLElement;
  private transitionVeil!: HTMLElement;
  private transitionLabel!: HTMLElement;
  private orientScreen!: HTMLElement;
  private orientPill!: HTMLElement;
  private touchLayer!: HTMLElement;
  private debugEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private overlayBackdrop!: HTMLElement;
  private overlayPanel!: HTMLElement;
  private viewerEl!: HTMLElement;
  private viewerStage!: HTMLElement;
  private viewerTitle!: HTMLElement;
  private viewerMeta!: HTMLElement;
  private viewerLikeBtn!: HTMLButtonElement;
  private viewerReportSlot!: HTMLElement;
  private activeMinimapTimer = 0;
  private previewUrls: string[] = [];
  private unsubState: (() => void) | null = null;
  private onResizeBound = () => this.updateOrientationGuard();
  private onViewerKeyDown = (e: KeyboardEvent) => {
    if (gameState.state.uiFocus !== UIFocus.Exhibit) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      this.stepExhibit(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      this.stepExhibit(1);
    }
  };

  // Registration board transient state
  private boardRole: "Student" | "Staff" | null = null;
  private boardMode: "choose_role" | "choose_action" | "register" | "signin" | "success" = "choose_role";
  private boardFormOpenedAt = 0;
  private lastRegResult: {
    code: string;
    token: string;
    name: string;
    type: "Student" | "Staff";
    campus: string;
    category: string;
    identityTitle: string;
  } | null = null;

  constructor(root: HTMLElement, engine: GameEngine) {
    this.root = root;
    this.engine = engine;
    this.isTouch = typeof window !== "undefined" && (navigator.maxTouchPoints > 0 || "ontouchstart" in window);
  }

  mount(): HTMLElement {
    this.root.innerHTML = `
      <div class="ug-root">
        <div class="ug-canvas-host" data-canvas-host></div>

        <!-- Non-Blocking Portrait Hint Pill (keeps game & Title 100% playable in portrait fallback) -->
        <div class="ug-orient-pill" data-orient-pill role="status" aria-live="polite">
          <span>Best in landscape</span>
          <button type="button" data-pill-landscape>Rotate</button>
        </div>

        <!-- Optional Explicit Orientation Prompt (never blocks initial load or traps user) -->
        <div class="ug-orient-screen" data-orient-screen role="dialog" aria-label="Rotate device">
          <svg class="ug-orient-phone" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <rect x="20" y="8" width="24" height="44" rx="4" stroke="currentColor" stroke-width="2.5"/>
            <circle cx="32" cy="45" r="2" fill="currentColor"/>
            <path d="M49 20a18 18 0 0 1 5 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            <path d="M51 35l3 3 3-3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <h1 class="ug-loading-title" style="font-size:22px;">Turn your device for landscape campus play.</h1>
          <p style="margin:0;color:var(--ug-ink-muted);font-size:13px;max-width:300px;">
            UNVI 2K26 is crafted for landscape exploration and wide-screen memory viewing.
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
            <button type="button" class="ug-btn" data-orient-lock>Enter Landscape</button>
            <button type="button" class="ug-btn ug-btn--secondary" data-orient-continue>Play in Portrait</button>
          </div>
        </div>

        <!-- Loading Screen -->
        <div class="ug-loading" data-loading>
          <p class="ug-loading-sub">The Memory Club</p>
          <h1 class="ug-loading-title">UNVI 2K26</h1>
          <div class="ug-progress-track"><div class="ug-progress-fill" data-loading-fill></div></div>
          <p style="margin:0;color:var(--ug-ink-muted);font-size:12px;" data-loading-label>Preparing the campus…</p>
        </div>

        <!-- Level Transition Veil -->
        <div class="ug-transition-veil" data-transition>
          <span data-transition-label>Entering the Heritage Museum…</span>
        </div>

        <!-- Live 3D Title / Enter Campus Overlay (User gesture enables fullscreen + landscape lock) -->
        <div class="ug-title-screen" data-title-screen>
          <div class="ug-title-card">
            <p class="ug-title-kicker">Four Campuses · A Thousand Stories</p>
            <h1 class="ug-title-heading">UNVI 2K26</h1>
            <p class="ug-title-sub">The Memory Club — Explore the heritage campus &amp; living gallery in 3D.</p>
            <div class="ug-title-actions">
              <button type="button" class="ug-btn ug-play-btn" data-play-btn>Enter Campus</button>
              <button type="button" class="ug-btn ug-btn--secondary" data-title-registry>Registry</button>
            </div>
          </div>
        </div>

        <!-- First-Time Controls Tutorial -->
        <div class="ug-tutorial" data-tutorial role="status" aria-live="polite">
          <div class="ug-tutorial-items" data-tutorial-items></div>
          <button type="button" class="ug-btn" style="min-height:30px;padding:0 12px;font-size:12px;" data-tutorial-dismiss>Got it</button>
        </div>

        <!-- Opening Cinematic Bar -->
        <div class="ug-cinematic-bar" data-cinematic>
          <div>
            <p class="ug-panel-kicker" style="margin:0;">Welcome to</p>
            <h2 class="ug-cinematic-title">UNVI 2K26 — Memory Club</h2>
          </div>
          <button type="button" class="ug-hud-btn ug-interactive" data-skip-intro>Skip intro</button>
        </div>

        <!-- Minimal Edge HUD -->
        <div class="ug-hud is-hidden" data-hud>
          <div class="ug-top-row">
            <button type="button" class="ug-minimap-wrap ug-interactive" data-open-map aria-label="Expand campus map">
              <canvas class="ug-minimap" width="136" height="136" data-minimap></canvas>
              <div class="ug-loc-meta">
                <span class="ug-loc-brand">UNVI 2K26</span>
                <span class="ug-loc-name" data-loc-name>Arrival Terrace</span>
                <span class="ug-loc-sub" data-loc-sub>Map [M]</span>
              </div>
            </button>

            <div class="ug-top-actions ug-interactive">
              <button type="button" class="ug-hud-btn ug-hud-btn--accent" data-open-board>
                <span>✦</span><span class="ug-btn-text">Registry</span>
              </button>
              <button type="button" class="ug-hud-btn" data-toggle-level>
                <span>🏛</span><span class="ug-btn-text" data-level-btn-text>Museum</span>
              </button>
              <button type="button" class="ug-hud-btn" data-open-upload>
                <span>+</span><span class="ug-btn-text">Add Memory</span>
              </button>
              <button type="button" class="ug-hud-btn" data-open-memories>
                <span>◈</span><span class="ug-btn-text">My Memories</span>
              </button>
              <button type="button" class="ug-hud-btn" data-open-pause aria-label="Pause and settings">
                <span>☰</span><span class="ug-btn-text">Menu</span>
              </button>
            </div>
          </div>

          <div class="ug-bottom-center">
            <button type="button" class="ug-interact-prompt ug-interactive" data-interact-btn hidden>
              <span class="ug-keycap">E</span>
              <span data-interact-text>Interact</span>
            </button>
            <div class="ug-controls-bar" data-controls-bar>
              WASD Move · Shift Sprint · Space Jump · Drag Look · E Interact · M Map · Esc Menu
            </div>
          </div>
        </div>

        <!-- Landscape Mobile Touch Controls -->
        <div class="ug-touch-layer" data-touch-layer>
          <div class="ug-cam-pad" data-cam-pad aria-label="Drag to rotate camera"></div>
          <div class="ug-joystick" data-joystick aria-label="Movement joystick">
            <div class="ug-joystick-knob" data-joystick-knob></div>
          </div>
          <div class="ug-touch-btns">
            <button type="button" class="ug-touch-btn ug-touch-btn--interact" data-touch-interact hidden>Use</button>
            <button type="button" class="ug-touch-btn" data-touch-sprint>Run</button>
            <button type="button" class="ug-touch-btn" data-touch-jump>Jump</button>
          </div>
        </div>

        <!-- Shared World-Anchored Overlay Backdrop -->
        <div class="ug-overlay-backdrop" data-overlay-backdrop role="dialog" aria-modal="true">
          <div class="ug-panel" data-overlay-panel></div>
        </div>

        <!-- Fullscreen Landscape Photo & Video Viewer -->
        <div class="ug-viewer" data-viewer role="dialog" aria-modal="true" aria-label="Exhibit viewer">
          <div class="ug-viewer-top">
            <div>
              <p class="ug-panel-kicker" style="margin:0;">Heritage Archive Exhibit</p>
              <h2 class="ug-panel-title" style="font-size:18px;" data-viewer-title>Memory</h2>
            </div>
            <button type="button" class="ug-close-btn" data-viewer-close aria-label="Close viewer">×</button>
          </div>
          <div class="ug-viewer-stage" data-viewer-stage>
            <button type="button" class="ug-viewer-nav ug-viewer-nav--prev" data-viewer-prev aria-label="Previous exhibit">‹</button>
            <div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;" data-viewer-media></div>
            <button type="button" class="ug-viewer-nav ug-viewer-nav--next" data-viewer-next aria-label="Next exhibit">›</button>
          </div>
          <div class="ug-viewer-bottom">
            <div style="font-size:12.5px;color:var(--ug-ink-muted);" data-viewer-meta></div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="ug-hud-btn" data-viewer-like>♡ Like</button>
              <button type="button" class="ug-hud-btn" data-viewer-report>Report</button>
            </div>
          </div>
          <div data-viewer-report-slot style="margin-top:8px;"></div>
        </div>

        <!-- Developer F3 Debug Readout -->
        <div class="ug-debug" data-debug></div>

        <!-- Toast -->
        <div class="ug-toast" data-toast role="status" aria-live="polite"></div>
      </div>
    `;

    // Cache refs
    this.canvasHost = this.root.querySelector("[data-canvas-host]")!;
    this.minimapCanvas = this.root.querySelector("[data-minimap]")!;
    this.locNameEl = this.root.querySelector("[data-loc-name]")!;
    this.locSubEl = this.root.querySelector("[data-loc-sub]")!;
    this.interactBtn = this.root.querySelector("[data-interact-btn]")!;
    this.interactTextEl = this.root.querySelector("[data-interact-text]")!;
    this.interactHintTouch = this.root.querySelector("[data-touch-interact]")!;
    this.controlsBar = this.root.querySelector("[data-controls-bar]")!;
    this.hudEl = this.root.querySelector("[data-hud]")!;
    this.loadingEl = this.root.querySelector("[data-loading]")!;
    this.loadingFill = this.root.querySelector("[data-loading-fill]")!;
    this.loadingLabel = this.root.querySelector("[data-loading-label]")!;
    this.titleScreenEl = this.root.querySelector("[data-title-screen]")!;
    this.tutorialEl = this.root.querySelector("[data-tutorial]")!;
    this.tutorialItemsEl = this.root.querySelector("[data-tutorial-items]")!;
    this.cinematicBar = this.root.querySelector("[data-cinematic]")!;
    this.transitionVeil = this.root.querySelector("[data-transition]")!;
    this.transitionLabel = this.root.querySelector("[data-transition-label]")!;
    this.orientScreen = this.root.querySelector("[data-orient-screen]")!;
    this.orientPill = this.root.querySelector("[data-orient-pill]")!;
    this.touchLayer = this.root.querySelector("[data-touch-layer]")!;
    this.debugEl = this.root.querySelector("[data-debug]")!;
    this.toastEl = this.root.querySelector("[data-toast]")!;
    this.overlayBackdrop = this.root.querySelector("[data-overlay-backdrop]")!;
    this.overlayPanel = this.root.querySelector("[data-overlay-panel]")!;
    this.viewerEl = this.root.querySelector("[data-viewer]")!;
    this.viewerStage = this.root.querySelector("[data-viewer-media]")!;
    this.viewerTitle = this.root.querySelector("[data-viewer-title]")!;
    this.viewerMeta = this.root.querySelector("[data-viewer-meta]")!;
    this.viewerLikeBtn = this.root.querySelector("[data-viewer-like]")!;
    this.viewerReportSlot = this.root.querySelector("[data-viewer-report-slot]")!;

    this.bindControls();
    this.setupTouchControls();
    this.updateOrientationGuard();
    window.addEventListener("resize", this.onResizeBound);
    window.addEventListener("orientationchange", this.onResizeBound);
    window.visualViewport?.addEventListener("resize", this.onResizeBound);
    window.addEventListener("keydown", this.onViewerKeyDown);

    // Subscribe to central game state
    this.unsubState = gameState.subscribe((snap) => this.syncFromState(snap));

    // Periodic world-accurate minimap refresh (~10 Hz)
    this.activeMinimapTimer = window.setInterval(() => {
      if (this.minimapCanvas) this.engine.renderMap(this.minimapCanvas, false);
      if (gameState.state.uiFocus === UIFocus.Map && this.expandedMapCanvas) {
        this.engine.renderMap(this.expandedMapCanvas, true);
      }
    }, 100);

    return this.canvasHost;
  }

  private getViewportDims(): { w: number; h: number } {
    const vv = window.visualViewport;
    return {
      w: Math.round(vv?.width || window.innerWidth),
      h: Math.round(vv?.height || window.innerHeight),
    };
  }

  private updateOrientationGuard(): void {
    const { w, h } = this.getViewportDims();
    const isPortraitNarrow = h > w && w < 860;
    // Never trap the player behind a blocking modal — show non-blocking pill instead!
    this.orientScreen.classList.remove("is-visible");
    this.orientPill.classList.toggle("is-visible", isPortraitNarrow && !this.dismissPortrait && gameState.state.uiFocus !== UIFocus.Pause && gameState.state.uiFocus !== UIFocus.Board);
    const showTouch = this.isTouch || w <= 920;
    this.touchLayer.classList.toggle("is-active", showTouch && gameState.state.uiFocus === UIFocus.None);
    this.controlsBar.style.display = showTouch ? "none" : (gameState.state.settings.showControlsHint ? "block" : "none");
  }

  private async requestLandscapeFullscreen(): Promise<{ fullscreen: boolean; landscape: boolean }> {
    const { w: startW, h: startH } = this.getViewportDims();
    let fullscreen = Boolean(document.fullscreenElement);
    let landscape = startW >= startH;

    // 1. Request fullscreen inside the user gesture where supported
    try {
      const rootEl = document.documentElement as HTMLElement & {
        requestFullscreen?: (opts?: FullscreenOptions) => Promise<void>;
      };
      if (rootEl.requestFullscreen && !document.fullscreenElement) {
        await rootEl.requestFullscreen({ navigationUI: "hide" });
        fullscreen = Boolean(document.fullscreenElement);
      }
    } catch {
      fullscreen = Boolean(document.fullscreenElement);
    }

    // 2. Request Screen Orientation API lock where supported
    try {
      const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      if (orient?.lock) {
        await orient.lock("landscape");
      }
    } catch {
      /* browser rejected or unsupported (e.g., iOS Safari or restricted iframe) */
    }

    // 3. Give Android Chrome a moment to complete the rotation & verify actual dimensions!
    await new Promise((r) => window.setTimeout(r, 180));
    this.engine.forceResize();
    window.setTimeout(() => this.engine.forceResize(), 160);
    window.setTimeout(() => {
      this.engine.forceResize();
      this.updateOrientationGuard();
    }, 340);

    const after = this.getViewportDims();
    landscape = after.w >= after.h || String(screen.orientation?.type || "").startsWith("landscape");
    return { fullscreen, landscape };
  }

  private bindControls(): void {
    const tryLandscape = async (notifyOnFallback: boolean) => {
      const res = await this.requestLandscapeFullscreen();
      if (!res.landscape) {
        this.dismissPortrait = true;
        if (notifyOnFallback) {
          this.toast("Landscape lock unavailable — rotate your phone anytime, or play in portrait.", 3800);
        }
      }
      this.updateOrientationGuard();
    };

    this.root.querySelector("[data-pill-landscape]")?.addEventListener("click", () => {
      tryLandscape(true);
    });

    this.root.querySelector("[data-orient-lock]")?.addEventListener("click", () => {
      tryLandscape(true);
    });

    this.root.querySelector("[data-orient-continue]")?.addEventListener("click", () => {
      this.dismissPortrait = true;
      this.updateOrientationGuard();
    });

    this.root.querySelector("[data-play-btn]")?.addEventListener("click", async () => {
      const { w, h } = this.getViewportDims();
      const isCompact = this.isTouch || w <= 1024;
      if (isCompact) {
        const res = await this.requestLandscapeFullscreen();
        if (!res.landscape && h > w) {
          this.dismissPortrait = true;
          this.toast("Rotate anytime for wider view — portrait controls are active.", 3400);
        }
      }
      this.engine.startPlay(false);
      this.updateOrientationGuard();
    });

    this.root.querySelector("[data-title-registry]")?.addEventListener("click", async () => {
      if (this.isTouch || window.innerWidth <= 1024) {
        await this.requestLandscapeFullscreen();
      }
      this.engine.startPlay(true);
      this.openBoard();
      this.updateOrientationGuard();
    });

    this.root.querySelector("[data-tutorial-dismiss]")?.addEventListener("click", () => {
      gameState.updateSettings({ hasSeenTutorial: true });
      this.tutorialEl.classList.remove("is-active");
    });

    this.root.querySelector("[data-skip-intro]")?.addEventListener("click", () => {
      this.engine.audio.unlock();
      this.engine.skipCinematic();
    });

    this.root.querySelector("[data-open-map]")?.addEventListener("click", () => this.openMap());
    this.root.querySelector("[data-open-board]")?.addEventListener("click", () => this.openBoard());
    this.root.querySelector("[data-open-upload]")?.addEventListener("click", () => this.openUpload());
    this.root.querySelector("[data-open-memories]")?.addEventListener("click", () => this.openMyMemories());
    this.root.querySelector("[data-open-pause]")?.addEventListener("click", () => this.openPause());
    this.root.querySelector("[data-toggle-level]")?.addEventListener("click", () => {
      if (gameState.state.level === GameLevel.Campus) this.engine.enterMuseum();
      else this.engine.returnToCampus();
    });

    this.interactBtn.addEventListener("click", () => {
      const target = gameState.state.interactionTarget;
      if (target) this.handleInteraction(target);
    });
    this.interactHintTouch.addEventListener("click", () => {
      const target = gameState.state.interactionTarget;
      if (target) this.handleInteraction(target);
    });

    this.overlayBackdrop.addEventListener("click", (e) => {
      if (e.target === this.overlayBackdrop) this.closeOverlay();
    });

    // Viewer controls
    this.root.querySelector("[data-viewer-close]")?.addEventListener("click", () => this.closeViewer());
    this.root.querySelector("[data-viewer-prev]")?.addEventListener("click", () => this.stepExhibit(-1));
    this.root.querySelector("[data-viewer-next]")?.addEventListener("click", () => this.stepExhibit(1));
    this.viewerLikeBtn.addEventListener("click", () => this.handleViewerLike());
    this.root.querySelector("[data-viewer-report]")?.addEventListener("click", () => this.toggleReportForm());

    // Engine callbacks
    this.engine.onInteract = (t) => this.handleInteraction(t);
    this.engine.onTransitionBanner = (visible, label) => {
      this.transitionLabel.textContent = label;
      this.transitionVeil.classList.toggle("is-active", visible);
    };
    this.engine.input.onToggleMap = () => {
      if (gameState.state.uiFocus === UIFocus.Map) this.closeOverlay();
      else if (gameState.state.uiFocus === UIFocus.None) this.openMap();
    };
    this.engine.input.onEscape = () => {
      if (gameState.state.uiFocus === UIFocus.Title) return;
      if (gameState.state.uiFocus === UIFocus.Exhibit) this.closeViewer();
      else if (gameState.state.uiFocus === UIFocus.Cinematic) this.engine.skipCinematic();
      else if (gameState.state.uiFocus !== UIFocus.None) this.closeOverlay();
      else this.openPause();
    };
  }

  private setupTouchControls(): void {
    const joy = this.root.querySelector("[data-joystick]") as HTMLElement;
    const knob = this.root.querySelector("[data-joystick-knob]") as HTMLElement;
    let joyPointerId: number | null = null;
    const maxR = 38;

    const updateJoy = (clientX: number, clientY: number) => {
      const rect = joy.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.engine.input.setTouchJoystick(dx / maxR, dy / maxR);
    };
    const resetJoy = () => {
      joyPointerId = null;
      knob.style.transform = "translate(0px, 0px)";
      this.engine.input.setTouchJoystick(0, 0);
    };

    joy.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.engine.audio.unlock();
      joyPointerId = e.pointerId;
      joy.setPointerCapture?.(e.pointerId);
      updateJoy(e.clientX, e.clientY);
    });
    joy.addEventListener("pointermove", (e) => {
      if (e.pointerId === joyPointerId) {
        e.stopPropagation();
        updateJoy(e.clientX, e.clientY);
      }
    });
    joy.addEventListener("pointerup", (e) => { if (e.pointerId === joyPointerId) resetJoy(); });
    joy.addEventListener("pointercancel", resetJoy);
    joy.addEventListener("lostpointercapture", resetJoy);

    // Camera drag pad on right half
    const pad = this.root.querySelector("[data-cam-pad]") as HTMLElement;
    let camPid: number | null = null;
    let lx = 0, ly = 0;
    pad.addEventListener("pointerdown", (e) => {
      if (e.target !== pad) return;
      e.stopPropagation();
      camPid = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
      pad.setPointerCapture?.(e.pointerId);
    });
    pad.addEventListener("pointermove", (e) => {
      if (e.pointerId !== camPid) return;
      e.stopPropagation();
      this.engine.input.addCameraDrag(e.clientX - lx, e.clientY - ly);
      lx = e.clientX;
      ly = e.clientY;
    });
    const endCam = (e: PointerEvent) => { if (e.pointerId === camPid) camPid = null; };
    pad.addEventListener("pointerup", endCam);
    pad.addEventListener("pointercancel", endCam);
    pad.addEventListener("lostpointercapture", endCam);

    // Sprint button (pointerdown/up/cancel/lostpointercapture — NEVER sticks!)
    const sprintBtn = this.root.querySelector("[data-touch-sprint]") as HTMLButtonElement;
    const stopSprint = () => {
      sprintBtn.classList.remove("is-pressed");
      this.engine.input.setTouchSprint(false);
    };
    sprintBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.engine.audio.unlock();
      sprintBtn.setPointerCapture?.(e.pointerId);
      sprintBtn.classList.add("is-pressed");
      this.engine.input.setTouchSprint(true);
    });
    sprintBtn.addEventListener("pointerup", stopSprint);
    sprintBtn.addEventListener("pointercancel", stopSprint);
    sprintBtn.addEventListener("lostpointercapture", stopSprint);
    window.addEventListener("blur", stopSprint);

    // Jump button
    const jumpBtn = this.root.querySelector("[data-touch-jump]") as HTMLButtonElement;
    jumpBtn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.engine.audio.unlock();
      jumpBtn.classList.add("is-pressed");
      this.engine.input.triggerJump();
    });
    const endJump = () => jumpBtn.classList.remove("is-pressed");
    jumpBtn.addEventListener("pointerup", endJump);
    jumpBtn.addEventListener("pointercancel", endJump);
  }

  private syncFromState(snap: GameStateSnapshot): void {
    // Loading bar
    this.loadingFill.style.width = `${snap.loadingProgress}%`;
    this.loadingLabel.textContent = snap.loadingLabel;
    if (snap.loadingProgress >= 100) {
      this.loadingEl.classList.add("is-done");
    }

    const loaded = snap.loadingProgress >= 100;
    this.titleScreenEl.classList.toggle("is-active", loaded && snap.uiFocus === UIFocus.Title);
    this.cinematicBar.classList.toggle("is-active", snap.uiFocus === UIFocus.Cinematic);
    this.hudEl.classList.toggle("is-hidden", snap.uiFocus === UIFocus.Title || snap.uiFocus === UIFocus.Cinematic);
    this.locNameEl.textContent = snap.locationLabel;
    this.locSubEl.textContent = snap.level === GameLevel.Campus ? "Campus · Map [M]" : "Museum · Map [M]";

    const lvlBtnText = this.root.querySelector("[data-level-btn-text]");
    if (lvlBtnText) lvlBtnText.textContent = snap.level === GameLevel.Campus ? "Museum" : "Campus";

    // Contextual prompt (only when near an interactable and in free play)
    const showPrompt = snap.uiFocus === UIFocus.None && Boolean(snap.interactionTarget);
    this.interactBtn.hidden = !showPrompt;
    this.interactHintTouch.hidden = !showPrompt;
    if (snap.interactionTarget) {
      this.interactTextEl.textContent = snap.interactionTarget.label;
    }

    // Touch controls only visible during free play
    const showTouch = (this.isTouch || window.innerWidth <= 920) && snap.uiFocus === UIFocus.None;
    this.touchLayer.classList.toggle("is-active", showTouch);

    // First-time Controls Tutorial shown once right after entering free play
    const showTutorial = loaded && snap.uiFocus === UIFocus.None && !snap.settings.hasSeenTutorial;
    this.tutorialEl.classList.toggle("is-active", showTutorial);
    if (showTutorial) {
      const mode = (this.isTouch || window.innerWidth <= 920) ? "touch" : "desktop";
      if (this.tutorialEl.dataset.mode !== mode) {
        this.tutorialEl.dataset.mode = mode;
        this.tutorialItemsEl.innerHTML = mode === "touch"
          ? `<span><strong>Left Stick</strong> Move</span><span><strong>Drag Right</strong> Look</span><span><strong>Run / Jump</strong> Sprint &amp; Hop</span><span><strong>Use</strong> Interact</span>`
          : `<span><strong>WASD</strong> Move</span><span><strong>Drag</strong> Look</span><span><strong>Shift</strong> Sprint</span><span><strong>Space</strong> Jump</span><span><strong>E</strong> Interact</span><span><strong>Esc</strong> Menu</span>`;
      }
    }

    // Developer F3 Debug (shows real measured drawing-buffer resolution & GLB animation clip)
    this.debugEl.classList.toggle("is-visible", snap.settings.showDebug);
    if (snap.settings.showDebug) {
      const t = snap.telemetry;
      const orient = String(screen.orientation?.type || (window.innerWidth >= window.innerHeight ? "landscape" : "portrait"));
      const fs = document.fullscreenElement ? "yes" : "no";
      this.debugEl.innerHTML =
        `LEVEL: ${snap.level.toUpperCase()} | FPS: ${t.fps} | ORIENT: ${orient} | FS: ${fs}<br>` +
        `CSS: ${t.cssW}x${t.cssH} | BUF: ${t.bufW}x${t.bufH} | DPR: ${t.dpr.toFixed(2)} (dev ${t.devDpr.toFixed(2)})<br>` +
        `STEP: ${t.stepMs.toFixed(2)}ms | RENDER: ${t.renderMs.toFixed(2)}ms | DRAWS: ${t.drawCalls} | TRIS: ${t.triangles.toLocaleString()}<br>` +
        `CHAR: student.glb (${t.animClip}) @ ${t.animTimeScale.toFixed(2)}x | ANIM: ${t.animState}<br>` +
        `POS: (${t.x.toFixed(2)}, ${t.y.toFixed(2)}, ${t.z.toFixed(2)}) | GROUNDED: ${t.grounded} | SPRINT: ${t.sprinting}<br>` +
        `SURFACE: ${t.surface} | CONTACTS: ${t.contacts} | COLLIDERS: ${t.colliders}`;
    }
  }

  private toast(message: string, duration = 3400): void {
    window.clearTimeout(this.toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.classList.add("is-visible");
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove("is-visible");
    }, duration);
  }

  private handleInteraction(target: InteractionTarget): void {
    this.engine.faceTarget(target);
    if (target.kind === "board") this.openBoard();
    else if (target.kind === "portal_museum") this.engine.enterMuseum();
    else if (target.kind === "portal_campus") this.engine.returnToCampus();
    else if (target.kind === "upload_kiosk") this.openUpload();
    else if (target.kind === "exhibit") {
      const idx = Number(target.data?.exhibitIndex ?? 0);
      this.openExhibitViewer(idx);
    } else if (target.kind === "building") {
      const d = target.data || {};
      this.openOverlay(
        `
        <div class="ug-panel-head">
          <div>
            <p class="ug-panel-kicker">UNVI Founding Campus Hall</p>
            <h2 class="ug-panel-title">${esc(d.name)} — ${esc(d.subtitle)}</h2>
          </div>
          <button type="button" class="ug-close-btn" data-close-overlay aria-label="Close">×</button>
        </div>
        <p style="font-size:14px;line-height:1.6;color:var(--ug-ink-muted);margin:0 0 18px;">${esc(d.description)}</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button type="button" class="ug-btn" data-go-museum>Enter Memory Gallery</button>
          <button type="button" class="ug-btn ug-btn--secondary" data-close-overlay>Keep exploring</button>
        </div>`,
        UIFocus.Map,
      );
      this.overlayPanel.querySelector("[data-go-museum]")?.addEventListener("click", () => {
        this.closeOverlay();
        this.engine.enterMuseum();
      });
    }
  }

  private openOverlay(html: string, focus: UIFocus, holo = false): void {
    this.overlayPanel.className = holo ? "ug-panel ug-panel--holo" : "ug-panel";
    this.overlayPanel.innerHTML = html;
    this.overlayBackdrop.classList.add("is-open");
    gameState.setUIFocus(focus);
    this.overlayPanel.querySelectorAll("[data-close-overlay]").forEach((btn) =>
      btn.addEventListener("click", () => this.closeOverlay()),
    );
  }

  private revokePreviewUrls(): void {
    for (const url of this.previewUrls) {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    }
    this.previewUrls = [];
  }

  private closeOverlay(): void {
    this.revokePreviewUrls();
    this.overlayBackdrop.classList.remove("is-open");
    this.engine.focusNoticeBoard(false);
    this.engine.audio.playUi("board_close");
    gameState.setUIFocus(UIFocus.None);
  }

  /* ================== WORLD-ANCHORED HOLOGRAPHIC BOARD ================== */
  openBoard(initialMode: "choose_role" | "choose_action" | "register" | "signin" | "success" = "choose_role"): void {
    this.engine.audio.playUi("board_open");
    this.engine.focusNoticeBoard(true);
    this.boardMode = initialMode;
    this.boardRole = null;
    this.renderBoard();
  }

  private renderBoard(): void {
    const auth = gameState.state.auth;
    const stats = gameState.state.stats;

    let bodyHtml = "";
    if (this.boardMode === "choose_role") {
      bodyHtml = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
          <p style="margin:0;color:var(--ug-ink-muted);font-size:13px;">
            ${stats.total > 0 ? `${stats.students} students · ${stats.staff} faculty & staff registered` : "Official registry across Benz Circle, HT Line, Novotel & Edupugallu"}
          </p>
          ${auth ? `<button type="button" class="ug-btn ug-btn--secondary" data-board-my-memories>Signed in: ${esc(auth.participantCode)} →</button>` : ""}
        </div>
        <div class="ug-grid-2">
          <button type="button" class="ug-choice-card" data-pick-role="Student">
            <span class="ug-choice-title">Student</span>
            <span class="ug-choice-desc">Register your campus & batch, receive your SAWA ID and keepsake PDF certificate.</span>
          </button>
          <button type="button" class="ug-choice-card" data-pick-role="Staff">
            <span class="ug-choice-title">Faculty / Staff</span>
            <span class="ug-choice-desc">Join the UNVI 2K26 tribute directory, archive moments, and download your certificate.</span>
          </button>
        </div>
        <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap;padding-top:12px;border-top:1px solid rgba(255,255,255,0.1);">
          <button type="button" class="ug-btn" data-board-enter-museum>Enter Memory Gallery</button>
          <button type="button" class="ug-btn ug-btn--secondary" data-board-add-memory>Add Memory (Photo / Video)</button>
        </div>
      `;
    } else if (this.boardMode === "choose_action" && this.boardRole) {
      bodyHtml = `
        <p style="margin:0 0 14px;color:var(--ug-ink-muted);font-size:13.5px;">
          Selected: <strong style="color:var(--ug-gold);">${esc(this.boardRole)}</strong>. Choose how you would like to continue.
        </p>
        <div class="ug-grid-2">
          <button type="button" class="ug-choice-card" data-board-new>
            <span class="ug-choice-title">New Registration</span>
            <span class="ug-choice-desc">Create your verified Memory Club record and receive your sequential SAWA ID.</span>
          </button>
          <button type="button" class="ug-choice-card" data-board-signin>
            <span class="ug-choice-title">Sign In</span>
            <span class="ug-choice-desc">Return with your participant ID and 4-digit PIN (or recovery key).</span>
          </button>
        </div>
        <div style="margin-top:14px;">
          <button type="button" class="ug-btn ug-btn--secondary" data-board-back-role>← Back</button>
        </div>
      `;
    } else if (this.boardMode === "signin") {
      bodyHtml = `
        <form data-signin-form>
          <div class="ug-grid-2">
            <div class="ug-field">
              <label class="ug-label" for="si-code">Participant ID</label>
              <input class="ug-input" id="si-code" name="code" placeholder="SAWA-260001 or UNVI-260001" required />
            </div>
            <div class="ug-field">
              <label class="ug-label" for="si-pin">4-digit PIN (or Recovery Key)</label>
              <input class="ug-input" id="si-pin" name="secret" type="password" placeholder="4-digit PIN" required />
            </div>
          </div>
          <p class="ug-error" data-signin-err role="alert"></p>
          <div style="display:flex;gap:10px;margin-top:8px;">
            <button type="submit" class="ug-btn" data-signin-submit>Sign In</button>
            <button type="button" class="ug-btn ug-btn--secondary" data-board-back-action>← Back</button>
          </div>
        </form>
      `;
    } else if (this.boardMode === "register" && this.boardRole) {
      const isStudent = this.boardRole === "Student";
      bodyHtml = `
        <form data-register-form>
          <input type="text" name="website" style="display:none;" tabindex="-1" autocomplete="off" />
          <div class="ug-grid-2">
            <div class="ug-field">
              <label class="ug-label" for="rg-name">Full Name</label>
              <input class="ug-input" id="rg-name" name="name" maxlength="80" placeholder="Your full name" required />
            </div>
            <div class="ug-field">
              <label class="ug-label" for="rg-campus">Campus</label>
              <select class="ug-select" id="rg-campus" name="campus" required>
                <option value="">Choose campus…</option>
                ${CAMPUSES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}
              </select>
            </div>
          </div>

          ${
            isStudent
              ? `<div class="ug-grid-3">
                  <div class="ug-field">
                    <label class="ug-label" for="rg-level">Category</label>
                    <select class="ug-select" id="rg-level" name="level" required>
                      <option value="">Select…</option>
                      ${Object.keys(COHORTS).map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join("")}
                    </select>
                  </div>
                  <div class="ug-field">
                    <label class="ug-label" for="rg-stream">Stream</label>
                    <select class="ug-select" id="rg-stream" name="stream" required>
                      <option value="">Select…</option>
                      <option value="MPC">MPC</option>
                      <option value="BiPC">BiPC</option>
                    </select>
                  </div>
                  <div class="ug-field">
                    <label class="ug-label" for="rg-cohort">Batch</label>
                    <select class="ug-select" id="rg-cohort" name="cohort" required>
                      <option value="">Choose category & stream</option>
                    </select>
                  </div>
                </div>`
              : `<div class="ug-grid-2">
                  <div class="ug-field">
                    <label class="ug-label" for="rg-role">Staff Role</label>
                    <select class="ug-select" id="rg-role" name="role" required>
                      <option value="">Select role…</option>
                      ${STAFF_ROLES.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("")}
                    </select>
                  </div>
                  <div class="ug-field">
                    <label class="ug-label" for="rg-dept">Department (optional)</label>
                    <input class="ug-input" id="rg-dept" name="department" maxlength="80" placeholder="e.g., Physics" />
                  </div>
                </div>`
          }

          <div class="ug-grid-2">
            <div class="ug-field">
              <label class="ug-label" for="rg-pin">4-digit Memory PIN</label>
              <input class="ug-input" id="rg-pin" name="pin" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="e.g., 2468" required />
            </div>
            <div class="ug-field">
              <label class="ug-label" for="rg-ig">Instagram Username (optional)</label>
              <input class="ug-input" id="rg-ig" name="instagram" maxlength="30" placeholder="username (without @)" />
            </div>
          </div>

          <div class="ug-field">
            <label class="ug-label" for="rg-portrait">Portrait Photo (optional)</label>
            <input class="ug-input" id="rg-portrait" name="portrait" type="file" accept="image/jpeg,image/png,image/webp" />
          </div>

          <div style="margin-top:8px;">
            <p class="ug-label" style="margin-bottom:6px;">Privacy & Sharing Permissions (no phone number or guardian identity collected)</p>
            <label class="ug-consent-item">
              <input type="checkbox" name="consent_participation" required />
              <span><strong>Participation Agreement (Required):</strong> I agree to join UNVI 2K26 Memory Club. If under 18, I confirm I have parent/guardian permission.</span>
            </label>
            <label class="ug-consent-item">
              <input type="checkbox" name="consent_gallery" checked />
              <span><strong>Fest Gallery:</strong> Allow my uploaded fest photos and videos to appear automatically in the Memory Museum.</span>
            </label>
            <label class="ug-consent-item">
              <input type="checkbox" name="consent_common_gallery" checked />
              <span><strong>Common Gallery:</strong> Display my portrait and name in the Common Gallery hall.</span>
            </label>
            <label class="ug-consent-item">
              <input type="checkbox" name="consent_group" checked />
              <span><strong>Group Consent:</strong> Allow friends to tag my participant ID in shared group photos (I approve each photo before it opens).</span>
            </label>
            <label class="ug-consent-item">
              <input type="checkbox" name="consent_social" />
              <span><strong>Social Attribution:</strong> Show my optional Instagram handle alongside my gallery portrait.</span>
            </label>
            ${
              !isStudent
                ? `<label class="ug-consent-item">
                    <input type="checkbox" name="consent_directory" checked />
                    <span><strong>Staff Directory:</strong> Allow my name, campus, and role to appear on the appreciation wall.</span>
                  </label>`
                : ""
            }
          </div>

          <p class="ug-error" data-reg-err role="alert"></p>
          <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap;">
            <button type="submit" class="ug-btn" data-reg-submit>Complete Registration</button>
            <button type="button" class="ug-btn ug-btn--secondary" data-board-back-action>← Back</button>
          </div>
        </form>
      `;
    } else if (this.boardMode === "success" && this.lastRegResult) {
      const r = this.lastRegResult;
      bodyHtml = `
        <div style="text-align:center;padding:8px 0;">
          <p class="ug-panel-kicker">Registration Verified</p>
          <h3 style="font-family:var(--ug-font-display);font-size:28px;margin:4px 0 6px;">${esc(r.name)}</h3>
          <p style="font-family:ui-monospace,monospace;font-size:20px;color:var(--ug-gold);margin:0 0 8px;">${esc(r.code)}</p>
          <p style="color:var(--ug-ink-muted);font-size:13px;margin:0 0 18px;">
            ${esc(r.campus)} · ${esc(r.category)} · ${esc(r.identityTitle)}
          </p>
          <p style="font-size:12px;color:var(--ug-ink-muted);max-width:520px;margin:0 auto 18px;">
            Save your Participant ID and PIN. Your downloadable PDF certificate contains selectable institutional text.
          </p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="ug-btn" data-dl-pdf>Download PDF Certificate</button>
            <button type="button" class="ug-btn ug-btn--secondary" data-board-enter-museum>Enter Memory Gallery</button>
            <button type="button" class="ug-btn ug-btn--secondary" data-board-my-memories>Open My Memories</button>
          </div>
        </div>
      `;
    }

    this.openOverlay(
      `
      <div class="ug-panel-head">
        <div>
          <p class="ug-panel-kicker">Campus Registration & Announcement Board</p>
          <h2 class="ug-panel-title">UNVI 2K26 — Memory Club</h2>
        </div>
        <button type="button" class="ug-close-btn" data-close-overlay aria-label="Close board">×</button>
      </div>
      ${bodyHtml}
      `,
      UIFocus.Board,
      true,
    );

    // Bind board actions
    this.overlayPanel.querySelectorAll("[data-pick-role]").forEach((btn) =>
      btn.addEventListener("click", () => {
        this.boardRole = (btn as HTMLElement).dataset.pickRole as "Student" | "Staff";
        this.boardMode = "choose_action";
        this.renderBoard();
      }),
    );
    this.overlayPanel.querySelector("[data-board-back-role]")?.addEventListener("click", () => {
      this.boardMode = "choose_role";
      this.renderBoard();
    });
    this.overlayPanel.querySelector("[data-board-back-action]")?.addEventListener("click", () => {
      this.boardMode = "choose_action";
      this.renderBoard();
    });
    this.overlayPanel.querySelector("[data-board-new]")?.addEventListener("click", () => {
      this.boardMode = "register";
      this.boardFormOpenedAt = Date.now();
      this.renderBoard();
    });
    this.overlayPanel.querySelector("[data-board-signin]")?.addEventListener("click", () => {
      this.boardMode = "signin";
      this.renderBoard();
    });
    this.overlayPanel.querySelector("[data-board-enter-museum]")?.addEventListener("click", () => {
      this.closeOverlay();
      this.engine.enterMuseum();
    });
    this.overlayPanel.querySelector("[data-board-add-memory]")?.addEventListener("click", () => this.openUpload());
    this.overlayPanel.querySelector("[data-board-my-memories]")?.addEventListener("click", () => this.openMyMemories());

    // Dynamic student batch options
    const levelSel = this.overlayPanel.querySelector("#rg-level") as HTMLSelectElement | null;
    const streamSel = this.overlayPanel.querySelector("#rg-stream") as HTMLSelectElement | null;
    const cohortSel = this.overlayPanel.querySelector("#rg-cohort") as HTMLSelectElement | null;
    const updateBatches = () => {
      if (!levelSel || !streamSel || !cohortSel) return;
      const list = COHORTS[levelSel.value]?.[streamSel.value] || [];
      cohortSel.innerHTML = list.length
        ? list.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join("")
        : `<option value="">Choose category & stream</option>`;
    };
    levelSel?.addEventListener("change", updateBatches);
    streamSel?.addEventListener("change", updateBatches);

    // Real Sign-In form
    this.overlayPanel.querySelector("[data-signin-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const fd = new FormData(form);
      const code = String(fd.get("code") || "").trim().toUpperCase();
      const secret = String(fd.get("secret") || "").trim();
      const errEl = form.querySelector("[data-signin-err]") as HTMLElement;
      const btn = form.querySelector("[data-signin-submit]") as HTMLButtonElement;
      errEl.textContent = "";
      btn.disabled = true;
      btn.textContent = "Verifying…";
      try {
        let token = secret;
        if (/^\d{4}$/.test(secret)) {
          const authRes = await signInWithPin(code, secret);
          token = authRes.manage_token;
        }
        const profileRes = await lookupParticipant(code, token);
        const p = profileRes.profile;
        gameState.setAuth({
          participantCode: p.participant_code,
          manageToken: token,
          participantType: p.participant_type,
          name: p.name,
          campus: p.campus,
          identityTitle: p.identity?.title,
          identityMessage: p.identity?.message,
          level: p.level,
          stream: p.stream,
          batch: p.batch,
          role: p.role,
          department: p.department,
          instagram: p.instagram,
          consents: p.consents,
        });
        this.engine.audio.playUi("success");
        this.toast(`Welcome back, ${p.name} (${p.participant_code})`);
        this.openMyMemories();
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : "Could not sign in.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign In";
      }
    });

    // Real Registration form
    this.overlayPanel.querySelector("[data-register-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const fd = new FormData(form);
      const errEl = form.querySelector("[data-reg-err]") as HTMLElement;
      const btn = form.querySelector("[data-reg-submit]") as HTMLButtonElement;
      errEl.textContent = "";

      const isStudent = this.boardRole === "Student";
      const elapsedSeconds = Math.max(4, Math.round((Date.now() - this.boardFormOpenedAt) / 1000));
      const portraitFile = (form.querySelector("#rg-portrait") as HTMLInputElement)?.files?.[0];
      const ig = String(fd.get("instagram") || "").trim().replace(/^@/, "");

      btn.disabled = true;
      btn.textContent = "Registering…";
      try {
        const res = await registerParticipant({
          name: String(fd.get("name") || "").trim(),
          participant_type: this.boardRole!,
          campus: String(fd.get("campus") || ""),
          level: isStudent ? String(fd.get("level") || "") : null,
          stream: isStudent ? String(fd.get("stream") || "") : null,
          cohort: isStudent ? String(fd.get("cohort") || "") : null,
          role: !isStudent ? String(fd.get("role") || "") : null,
          department: !isStudent ? String(fd.get("department") || "").trim() || null : null,
          instagram: ig || null,
          memory_password: String(fd.get("pin") || "").trim(),
          consent_participation: fd.get("consent_participation") === "on",
          consent_gallery: fd.get("consent_gallery") === "on",
          consent_common_gallery: fd.get("consent_common_gallery") === "on",
          consent_group: fd.get("consent_group") === "on",
          consent_social: fd.get("consent_social") === "on",
          consent_directory: fd.get("consent_directory") === "on",
          form_seconds: elapsedSeconds,
          website: String(fd.get("website") || ""),
        });

        const regName = String(fd.get("name") || "").trim();
        const regCampus = String(fd.get("campus") || "");
        const cat = isStudent
          ? [fd.get("level"), fd.get("stream"), fd.get("cohort")].filter(Boolean).join(" · ")
          : [fd.get("role"), fd.get("department")].filter(Boolean).join(" · ");

        // Persist auth immediately so the newly issued SAWA ID is never lost if portrait upload fails
        gameState.setAuth({
          participantCode: res.participant_code,
          manageToken: res.manage_token,
          participantType: this.boardRole!,
          name: regName,
          campus: regCampus,
          identityTitle: res.identity.title,
          identityMessage: res.identity.message,
        });

        this.lastRegResult = {
          code: res.participant_code,
          token: res.manage_token,
          name: regName,
          type: this.boardRole!,
          campus: regCampus,
          category: cat,
          identityTitle: res.identity.title,
        };

        // Optional portrait upload through real presign -> PUT -> confirm pipeline
        if (portraitFile) {
          btn.textContent = "Uploading portrait…";
          try {
            const pre = await presignParticipantUpload("portrait", res.participant_code, res.manage_token, [portraitFile]);
            const up = pre.uploads[0];
            await uploadFileToSignedUrl(up.upload_url, portraitFile, up.headers);
            await confirmParticipantUploads(res.participant_code, res.manage_token, [up.intent_id]);
          } catch (portraitErr) {
            this.toast(
              portraitErr instanceof Error
                ? `Registered as ${res.participant_code}, but portrait upload failed: ${portraitErr.message}`
                : `Registered as ${res.participant_code}, but portrait upload failed. Add it later via Add Memory.`,
              5200,
            );
          }
        }

        this.boardMode = "success";
        this.engine.audio.playUi("success");
        this.renderBoard();
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : "Registration failed.";
      } finally {
        btn.disabled = false;
        btn.textContent = "Complete Registration";
      }
    });

    this.overlayPanel.querySelector("[data-dl-pdf]")?.addEventListener("click", async () => {
      if (!this.lastRegResult) return;
      try {
        const cert = await fetchCertificateData(this.lastRegResult.code, this.lastRegResult.token);
        generateCertificatePDF(cert.certificate);
        this.toast("PDF certificate downloaded.");
      } catch {
        generateCertificatePDF({
          name: this.lastRegResult.name,
          registration_id: this.lastRegResult.code,
          campus: this.lastRegResult.campus,
          participant_type: this.lastRegResult.type,
          category: this.lastRegResult.category,
          identity_title: this.lastRegResult.identityTitle,
        });
      }
    });
  }

  /* ================== REPEATABLE BATCH UPLOADER ================== */
  openUpload(): void {
    const auth = gameState.state.auth;
    this.openOverlay(
      `
      <div class="ug-panel-head">
        <div>
          <p class="ug-panel-kicker">Community Memory Archive</p>
          <h2 class="ug-panel-title">Add Memory</h2>
        </div>
        <button type="button" class="ug-close-btn" data-close-overlay aria-label="Close">×</button>
      </div>
      <form data-upload-form>
        <p style="margin:0 0 12px;font-size:13px;color:var(--ug-ink-muted);">
          Upload up to 5 photos or videos per batch — send as many batches as you like. ${
            auth ? `Signed in as <strong>${esc(auth.participantCode)}</strong>.` : "Posting as a community guest."
          }
        </p>
        <div class="ug-grid-2">
          <div class="ug-field">
            <label class="ug-label" for="up-files">Photos or Videos (JPG, PNG, WebP, MP4, WebM, MOV)</label>
            <input class="ug-input" id="up-files" type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" required />
          </div>
          <div class="ug-field">
            <label class="ug-label" for="up-caption">Caption (optional)</label>
            <input class="ug-input" id="up-caption" maxlength="200" placeholder="Describe this moment…" />
          </div>
        </div>
        ${
          !auth
            ? `<div class="ug-field">
                <label class="ug-label" for="up-name">Your name (optional credit)</label>
                <input class="ug-input" id="up-name" maxlength="60" placeholder="Shown on exhibit plaque" />
              </div>`
            : ""
        }
        <label class="ug-consent-item">
          <input type="checkbox" name="consent_publish" required />
          <span>I confirm I have permission from everyone shown to publish these memories in the UNVI 2K26 gallery.</span>
        </label>
        <div data-up-previews class="ug-media-grid" style="margin:10px 0;"></div>
        <p class="ug-error" data-up-err role="alert"></p>
        <p class="ug-success" data-up-ok role="status"></p>
        <div style="display:flex;gap:10px;margin-top:8px;">
          <button type="submit" class="ug-btn" data-up-submit>Upload Batch</button>
          <button type="button" class="ug-btn ug-btn--secondary" data-close-overlay>Cancel</button>
        </div>
      </form>
      `,
      UIFocus.Upload,
    );

    const fileInput = this.overlayPanel.querySelector("#up-files") as HTMLInputElement;
    const previewBox = this.overlayPanel.querySelector("[data-up-previews]") as HTMLElement;
    const errEl = this.overlayPanel.querySelector("[data-up-err]") as HTMLElement;
    const okEl = this.overlayPanel.querySelector("[data-up-ok]") as HTMLElement;
    const submitBtn = this.overlayPanel.querySelector("[data-up-submit]") as HTMLButtonElement;

    fileInput.addEventListener("change", () => {
      this.revokePreviewUrls();
      const files = [...(fileInput.files || [])].slice(0, 5);
      previewBox.innerHTML = files
        .map((f, i) => {
          const url = URL.createObjectURL(f);
          this.previewUrls.push(url);
          const isVid = f.type.startsWith("video/");
          return `<div class="ug-media-tile">
            ${isVid ? `<video src="${url}" muted></video>` : `<img src="${url}" alt="${esc(f.name)}" />`}
            <div class="ug-media-tile-meta">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(f.name)}</span>
              <span data-file-pct="${i}">${fmtBytes(f.size)}</span>
            </div>
          </div>`;
        })
        .join("");
    });

    this.overlayPanel.querySelector("[data-upload-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      errEl.textContent = "";
      okEl.textContent = "";
      const files = [...(fileInput.files || [])];
      if (!files.length) { errEl.textContent = "Choose at least one file."; return; }
      if (files.length > 5) { errEl.textContent = "Choose up to 5 files per batch (you can upload another batch right after)."; return; }
      const caption = (this.overlayPanel.querySelector("#up-caption") as HTMLInputElement).value.trim();
      const guestName = (this.overlayPanel.querySelector("#up-name") as HTMLInputElement | null)?.value.trim() || "";

      submitBtn.disabled = true;
      submitBtn.textContent = "Uploading…";
      try {
        if (auth) {
          const pre = await presignParticipantUpload("gallery", auth.participantCode, auth.manageToken, files, caption);
          for (let i = 0; i < pre.uploads.length; i++) {
            const up = pre.uploads[i];
            const pctEl = previewBox.querySelector(`[data-file-pct="${i}"]`);
            await uploadFileToSignedUrl(up.upload_url, files[i], up.headers, (p) => {
              if (pctEl) pctEl.textContent = `${p}%`;
            });
          }
          const done = await confirmParticipantUploads(
            auth.participantCode,
            auth.manageToken,
            pre.uploads.map((u) => u.intent_id),
          );
          okEl.textContent = done.message || "Uploaded!";
        } else {
          const pre = await prepareCommunityUpload(files, caption, guestName, true);
          for (let i = 0; i < pre.uploads.length; i++) {
            const up = pre.uploads[i];
            const pctEl = previewBox.querySelector(`[data-file-pct="${i}"]`);
            await uploadFileToSignedUrl(up.upload_url, files[i], up.headers, (p) => {
              if (pctEl) pctEl.textContent = `${p}%`;
            });
          }
          const done = await confirmCommunityUpload(pre.uploads.map((u) => u.intent_id));
          okEl.textContent = done.message || "Published to the Memory Gallery!";
        }
        this.engine.audio.playUi("success");
        this.engine.refreshMuseumMedia().catch(() => {});
        fileInput.value = "";
      } catch (err) {
        errEl.textContent = err instanceof Error ? err.message : "Upload failed. Please retry.";
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Upload Batch";
      }
    });
  }

  /* ================== MY MEMORIES & SELECTABLE-TEXT PDF ================== */
  async openMyMemories(): Promise<void> {
    const auth = gameState.state.auth;
    if (!auth) {
      this.openBoard("signin");
      return;
    }

    this.openOverlay(
      `
      <div class="ug-panel-head">
        <div>
          <p class="ug-panel-kicker">Personal Collection</p>
          <h2 class="ug-panel-title">My Memories — ${esc(auth.participantCode)}</h2>
        </div>
        <button type="button" class="ug-close-btn" data-close-overlay aria-label="Close">×</button>
      </div>
      <p style="color:var(--ug-ink-muted);font-size:13px;">Loading your verified profile and uploads…</p>
      `,
      UIFocus.MyMemories,
    );

    try {
      const [profileRes, uploadsRes] = await Promise.all([
        lookupParticipant(auth.participantCode, auth.manageToken),
        listMyUploads(auth.participantCode, auth.manageToken),
      ]);
      const p = profileRes.profile;
      const items = uploadsRes.items || [];

      this.openOverlay(
        `
        <div class="ug-panel-head">
          <div>
            <p class="ug-panel-kicker">${esc(p.participant_type)} · ${esc(p.campus)}</p>
            <h2 class="ug-panel-title">${esc(p.name)}</h2>
          </div>
          <button type="button" class="ug-close-btn" data-close-overlay aria-label="Close">×</button>
        </div>

        <div class="ug-grid-2" style="margin-bottom:14px;">
          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:12px;">
            <p class="ug-label" style="margin:0 0 4px;">Participant ID</p>
            <p style="font-family:ui-monospace,monospace;font-size:18px;color:var(--ug-gold);margin:0 0 8px;">${esc(p.participant_code)}</p>
            <p style="margin:0;font-size:12.5px;color:var(--ug-ink-muted);">
              ${esc(p.identity?.title || "Memory Club Member")} · ${profileRes.gallery_counts.approved} published · ${profileRes.gallery_counts.pending} private
            </p>
            <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">
              <button type="button" class="ug-btn" data-mm-cert>Download PDF Certificate</button>
              <button type="button" class="ug-btn ug-btn--secondary" data-mm-upload>+ Add Memory</button>
              <button type="button" class="ug-btn ug-btn--danger" data-mm-signout>Sign Out</button>
            </div>
          </div>

          <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:12px;">
            <p class="ug-label" style="margin:0 0 6px;">Consent Preferences</p>
            <label class="ug-consent-item"><input type="checkbox" data-c="gallery" ${p.consents.gallery ? "checked" : ""}/><span>Fest Gallery uploads</span></label>
            <label class="ug-consent-item"><input type="checkbox" data-c="common_gallery" ${p.consents.common_gallery ? "checked" : ""}/><span>Common Gallery portrait</span></label>
            <label class="ug-consent-item"><input type="checkbox" data-c="group" ${p.consents.group ? "checked" : ""}/><span>Group-photo tagging</span></label>
            <label class="ug-consent-item"><input type="checkbox" data-c="social" ${p.consents.social ? "checked" : ""}/><span>Social attribution</span></label>
            <button type="button" class="ug-btn ug-btn--secondary" style="margin-top:6px;min-height:34px;font-size:12px;" data-mm-save-consents>Save Permissions</button>
          </div>
        </div>

        <p class="ug-label" style="margin-bottom:8px;">Your Uploaded Memories (${items.length})</p>
        ${
          items.length
            ? `<div class="ug-media-grid">
                ${items
                  .map(
                    (it) => `<div class="ug-media-tile">
                      ${
                        it.media_url
                          ? it.media_type === "video"
                            ? `<video src="${esc(it.media_url)}" muted></video>`
                            : `<img src="${esc(it.media_url)}" alt="${esc(it.caption || "Memory")}" />`
                          : `<div style="height:108px;display:grid;place-items:center;color:var(--ug-ink-muted);font-size:12px;">Stored</div>`
                      }
                      <div class="ug-media-tile-meta">
                        <span>${esc(it.moderation_status)}</span>
                        <button type="button" style="background:none;border:none;color:var(--ug-danger);cursor:pointer;font-size:11px;" data-rm-media="${esc(it.media_id)}">Remove</button>
                      </div>
                    </div>`,
                  )
                  .join("")}
              </div>`
            : `<p style="color:var(--ug-ink-muted);font-size:13px;">No uploads yet. Tap Add Memory to share photos or videos into the museum.</p>`
        }
        `,
        UIFocus.MyMemories,
      );

      this.overlayPanel.querySelector("[data-mm-cert]")?.addEventListener("click", async () => {
        try {
          const cert = await fetchCertificateData(auth.participantCode, auth.manageToken);
          generateCertificatePDF(cert.certificate);
          this.toast("Selectable-text PDF certificate downloaded.");
        } catch (err) {
          this.toast(err instanceof Error ? err.message : "Could not generate certificate.");
        }
      });
      this.overlayPanel.querySelector("[data-mm-upload]")?.addEventListener("click", () => this.openUpload());
      this.overlayPanel.querySelector("[data-mm-signout]")?.addEventListener("click", () => {
        gameState.setAuth(null);
        this.closeOverlay();
        this.toast("Signed out.");
      });
      this.overlayPanel.querySelector("[data-mm-save-consents]")?.addEventListener("click", async () => {
        const consents: Record<string, boolean> = {};
        this.overlayPanel.querySelectorAll("[data-c]").forEach((el) => {
          const cb = el as HTMLInputElement;
          consents[cb.dataset.c!] = cb.checked;
        });
        try {
          await updateParticipantConsents(auth.participantCode, auth.manageToken, consents);
          this.toast("Permissions updated.");
        } catch (err) {
          this.toast(err instanceof Error ? err.message : "Could not update permissions.");
        }
      });
      this.overlayPanel.querySelectorAll("[data-rm-media]").forEach((btn) =>
        btn.addEventListener("click", async () => {
          const id = (btn as HTMLElement).dataset.rmMedia!;
          try {
            await removeMyMedia(auth.participantCode, auth.manageToken, id);
            this.toast("Removed memory.");
            this.openMyMemories();
          } catch (err) {
            this.toast(err instanceof Error ? err.message : "Could not remove.");
          }
        }),
      );
    } catch (err) {
      this.toast(err instanceof Error ? err.message : "Session expired — please sign in again.");
      gameState.setAuth(null);
      this.closeOverlay();
    }
  }

  /* ================== FULLSCREEN LANDSCAPE EXHIBIT VIEWER ================== */
  openExhibitViewer(index: number): void {
    const items = gameState.state.exhibitItems;
    if (!items.length) {
      this.toast("No published exhibits yet — upload a memory to fill the gallery!");
      return;
    }
    const clamped = ((index % items.length) + items.length) % items.length;
    gameState.patch({ activeExhibitIndex: clamped });
    gameState.setUIFocus(UIFocus.Exhibit);
    this.viewerEl.classList.add("is-open");
    this.renderViewerItem();
  }

  private renderViewerItem(): void {
    const item = gameState.state.exhibitItems[gameState.state.activeExhibitIndex];
    if (!item) return;
    const src = item.media_url || item.photo_url || "";
    this.viewerTitle.textContent = item.caption || item.contributor_name || item.name || "Memory Exhibit";
    const metaParts = [
      item.contributor_name || item.name,
      item.campus,
      item.batch || item.role,
      item.instagram ? `@${item.instagram}` : null,
    ].filter(Boolean);
    this.viewerMeta.textContent = metaParts.join("  ·  ") || "UNVI 2K26 Archive";
    this.viewerLikeBtn.textContent = `${item.liked ? "♥" : "♡"} ${item.like_count || 0}`;
    this.viewerLikeBtn.disabled = !item.media_id || Boolean(item.liked);
    this.viewerReportSlot.innerHTML = "";

    if (item.media_type === "video") {
      this.viewerStage.innerHTML = `<video src="${esc(src)}" controls playsinline autoplay></video>`;
      const vid = this.viewerStage.querySelector("video");
      vid?.addEventListener("error", () => {
        this.viewerStage.innerHTML = `<p style="color:var(--ug-ink-muted);font-size:13px;">This video could not be played in your browser.</p>`;
      });
    } else {
      this.viewerStage.innerHTML = `<img src="${esc(src)}" alt="${esc(this.viewerTitle.textContent || "Exhibit")}" />`;
      const img = this.viewerStage.querySelector("img");
      img?.addEventListener("error", () => {
        this.viewerStage.innerHTML = `<p style="color:var(--ug-ink-muted);font-size:13px;">This image could not be loaded.</p>`;
      });
    }
  }

  private stepExhibit(delta: number): void {
    const len = gameState.state.exhibitItems.length;
    if (!len) return;
    const next = (gameState.state.activeExhibitIndex + delta + len) % len;
    gameState.patch({ activeExhibitIndex: next });
    this.renderViewerItem();
  }

  private async handleViewerLike(): Promise<void> {
    const item = gameState.state.exhibitItems[gameState.state.activeExhibitIndex];
    if (!item?.media_id) return;
    try {
      const res = await likeMedia(item.media_id);
      item.like_count = res.like_count;
      item.liked = true;
      this.viewerLikeBtn.textContent = `♥ ${res.like_count}`;
      this.viewerLikeBtn.disabled = true;
    } catch (err) {
      this.toast(err instanceof Error ? err.message : "Could not save like.");
    }
  }

  private toggleReportForm(): void {
    const item = gameState.state.exhibitItems[gameState.state.activeExhibitIndex];
    if (!item?.media_id) {
      this.toast("Reports apply to community media exhibits.");
      return;
    }
    if (this.viewerReportSlot.innerHTML) {
      this.viewerReportSlot.innerHTML = "";
      return;
    }
    this.viewerReportSlot.innerHTML = `
      <form data-report-form style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--ug-bg);padding:8px 12px;border-radius:8px;border:1px solid var(--ug-border);">
        <select class="ug-select" name="reason" style="width:auto;min-height:34px;font-size:12px;">
          ${REPORT_REASONS.map((r) => `<option value="${r.value}">${esc(r.label)}</option>`).join("")}
        </select>
        <input class="ug-input" name="details" placeholder="Optional note" style="flex:1;min-width:140px;min-height:34px;font-size:12px;" />
        <button type="submit" class="ug-btn" style="min-height:34px;font-size:12px;">Send Report</button>
      </form>
    `;
    this.viewerReportSlot.querySelector("[data-report-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      try {
        const res = await reportMedia(item.media_id!, String(fd.get("reason")), String(fd.get("details") || ""));
        this.viewerReportSlot.innerHTML = "";
        this.toast(res.message || "Report submitted.");
      } catch (err) {
        this.toast(err instanceof Error ? err.message : "Could not submit report.");
      }
    });
  }

  private closeViewer(): void {
    this.viewerStage.querySelectorAll("video").forEach((v) => { v.pause(); v.src = ""; });
    this.viewerStage.innerHTML = "";
    this.viewerEl.classList.remove("is-open");
    gameState.setUIFocus(UIFocus.None);
  }

  /* ================== WORLD-ACCURATE EXPANDED MAP ================== */
  openMap(): void {
    const isCampus = gameState.state.level === GameLevel.Campus;
    this.openOverlay(
      `
      <div class="ug-panel-head">
        <div>
          <p class="ug-panel-kicker">World-Accurate Coordinate Map</p>
          <h2 class="ug-panel-title">${isCampus ? "UNVI Heritage Campus" : "Heritage Memory Museum"}</h2>
        </div>
        <button type="button" class="ug-close-btn" data-close-overlay aria-label="Close">×</button>
      </div>
      <div class="ug-grid-2" style="align-items:start;">
        <canvas width="460" height="360" style="width:100%;height:auto;border-radius:10px;border:1px solid var(--ug-border);" data-expanded-map></canvas>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <p class="ug-label" style="margin:0;">Quick Travel</p>
          ${CAMPUS_LANDMARKS.map(
            (lm) => `<button type="button" class="ug-hud-btn" style="justify-content:space-between;width:100%;" data-tp="${lm.id}">
              <span>${esc(lm.name)}</span><span style="color:var(--ug-ink-muted);font-weight:400;">${esc(lm.subtitle)}</span>
            </button>`,
          ).join("")}
          <button type="button" class="ug-btn" style="margin-top:6px;" data-map-level>
            ${isCampus ? "Enter Memory Gallery" : "Return to Campus"}
          </button>
        </div>
      </div>
      `,
      UIFocus.Map,
    );
    this.expandedMapCanvas = this.overlayPanel.querySelector("[data-expanded-map]")!;
    this.engine.renderMap(this.expandedMapCanvas, true);
    this.overlayPanel.querySelectorAll("[data-tp]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = (btn as HTMLElement).dataset.tp!;
        this.closeOverlay();
        this.engine.teleportToLandmark(id);
      }),
    );
    this.overlayPanel.querySelector("[data-map-level]")?.addEventListener("click", () => {
      this.closeOverlay();
      if (isCampus) this.engine.enterMuseum();
      else this.engine.returnToCampus();
    });
  }

  /* ================== PAUSE / SETTINGS / AUDIO / QUALITY ================== */
  openPause(): void {
    const s = gameState.state.settings;
    const isCampus = gameState.state.level === GameLevel.Campus;
    this.openOverlay(
      `
      <div class="ug-panel-head">
        <div>
          <p class="ug-panel-kicker">Game Menu & Settings</p>
          <h2 class="ug-panel-title">Paused</h2>
        </div>
        <button type="button" class="ug-close-btn" data-close-overlay aria-label="Resume">×</button>
      </div>
      <div class="ug-grid-2">
        <div>
          <div class="ug-field">
            <label class="ug-label" for="set-quality">Graphics Quality</label>
            <select class="ug-select" id="set-quality">
              ${Object.values(QualityPreset).map((q) => `<option value="${q}" ${s.quality === q ? "selected" : ""}>${q[0].toUpperCase() + q.slice(1)}</option>`).join("")}
            </select>
          </div>
          <div class="ug-field">
            <label class="ug-label" for="set-sens">Camera Sensitivity (${s.cameraSensitivity.toFixed(1)}×)</label>
            <input type="range" id="set-sens" min="0.4" max="2.2" step="0.1" value="${s.cameraSensitivity}" />
          </div>
          <label class="ug-consent-item"><input type="checkbox" id="set-reduced" ${s.reducedMotion ? "checked" : ""}/><span>Reduced motion</span></label>
          <label class="ug-consent-item"><input type="checkbox" id="set-mute" ${s.audio.muted ? "checked" : ""}/><span>Mute all audio</span></label>
          <label class="ug-consent-item"><input type="checkbox" id="set-debug" ${s.showDebug ? "checked" : ""}/><span>Physics debug wireframes (F3)</span></label>
        </div>

        <div>
          <p class="ug-label" style="margin:0 0 8px;">Audio Channels</p>
          <div class="ug-field"><label class="ug-label">Master</label><input type="range" data-aud="master" min="0" max="1" step="0.05" value="${s.audio.master}" /></div>
          <div class="ug-field"><label class="ug-label">Music</label><input type="range" data-aud="music" min="0" max="1" step="0.05" value="${s.audio.music}" /></div>
          <div class="ug-field"><label class="ug-label">Environment</label><input type="range" data-aud="environment" min="0" max="1" step="0.05" value="${s.audio.environment}" /></div>
          <div class="ug-field"><label class="ug-label">UI Effects</label><input type="range" data-aud="ui" min="0" max="1" step="0.05" value="${s.audio.ui}" /></div>
        </div>
      </div>

      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.1);">
        <button type="button" class="ug-btn" data-close-overlay>Resume</button>
        <button type="button" class="ug-btn ug-btn--secondary" data-pause-level>${isCampus ? "Enter Memory Gallery" : "Return to Campus"}</button>
        <button type="button" class="ug-btn ug-btn--secondary" data-pause-fs>Toggle Fullscreen</button>
        <a class="ug-btn ug-btn--secondary" href="#/admin" style="text-decoration:none;">Admin Back-Office</a>
      </div>
      `,
      UIFocus.Pause,
    );

    this.overlayPanel.querySelector("#set-quality")?.addEventListener("change", (e) => {
      const q = (e.currentTarget as HTMLSelectElement).value as QualityPreset;
      gameState.updateSettings({ quality: q });
      this.engine.applyQualityPreset(q);
    });
    this.overlayPanel.querySelector("#set-sens")?.addEventListener("input", (e) => {
      const val = Number((e.currentTarget as HTMLInputElement).value);
      gameState.updateSettings({ cameraSensitivity: val });
      const label = this.overlayPanel.querySelector('label[for="set-sens"]');
      if (label) label.textContent = `Camera Sensitivity (${val.toFixed(1)}×)`;
    });
    this.overlayPanel.querySelector("#set-reduced")?.addEventListener("change", (e) => {
      gameState.updateSettings({ reducedMotion: (e.currentTarget as HTMLInputElement).checked });
    });
    this.overlayPanel.querySelector("#set-mute")?.addEventListener("change", (e) => {
      gameState.updateSettings({ audio: { ...gameState.state.settings.audio, muted: (e.currentTarget as HTMLInputElement).checked } });
      this.engine.audio.applySettings(gameState.state.settings.audio);
    });
    this.overlayPanel.querySelector("#set-debug")?.addEventListener("change", (e) => {
      const on = (e.currentTarget as HTMLInputElement).checked;
      this.engine.setDebugVisible(on);
    });
    this.overlayPanel.querySelectorAll("[data-aud]").forEach((slider) =>
      slider.addEventListener("input", (e) => {
        const el = e.currentTarget as HTMLInputElement;
        const ch = el.dataset.aud as "master" | "music" | "environment" | "ui";
        const next = { ...gameState.state.settings.audio, [ch]: Number(el.value) };
        gameState.updateSettings({ audio: next });
        this.engine.audio.applySettings(next);
      }),
    );
    this.overlayPanel.querySelector("[data-pause-level]")?.addEventListener("click", () => {
      this.closeOverlay();
      if (isCampus) this.engine.enterMuseum();
      else this.engine.returnToCampus();
    });
    this.overlayPanel.querySelector("[data-pause-fs]")?.addEventListener("click", async () => {
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
        else await document.exitFullscreen();
      } catch { /* unsupported */ }
    });
  }

  dispose(): void {
    this.revokePreviewUrls();
    window.clearInterval(this.activeMinimapTimer);
    window.clearTimeout(this.toastTimer);
    window.removeEventListener("resize", this.onResizeBound);
    window.removeEventListener("orientationchange", this.onResizeBound);
    window.visualViewport?.removeEventListener("resize", this.onResizeBound);
    window.removeEventListener("keydown", this.onViewerKeyDown);
    this.unsubState?.();
    this.unsubState = null;
  }
}
