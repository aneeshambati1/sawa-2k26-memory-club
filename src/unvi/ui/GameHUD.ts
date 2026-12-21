/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE
   Modular HUD Coordinator:
   - Consistent single-tap / single-click activation across desktop & mobile
     (click + stopPropagation + touch-action: manipulation; zero pointerdown stalls)
   - Device-specific single prompt (TAP TO INTERACT vs PRESS E TO INTERACT)
   - Clean separation of Notebook Registration, Add Memory, Memory Wall,
     Memory Details, My Memories, and Certificate
   ========================================================================== */

import { DISTRICTS, DISTRICT_MAP } from "../constants";
import { formatInteractionPrompt } from "../interaction";
import { unviStore } from "../state";
import { GameMode, GameState, QualityTier, SystemPanel, UnviAppState } from "../types";
import { UnviGameEngine } from "../engine";
import { NotebookRegistrationController } from "./NotebookRegistration";
import { AddMemoryFlowController } from "./AddMemoryFlow";
import { MemoryGalleryController } from "./MemoryGalleryPanels";

function esc(v: unknown): string {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c] || c,
  );
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export class GameHUD {
  private mountEl: HTMLElement;
  private engine: UnviGameEngine;
  private root!: HTMLDivElement;
  private canvasSlot!: HTMLDivElement;
  private loadingEl!: HTMLDivElement;
  private loadingFill!: HTMLDivElement;
  private loadingMsg!: HTMLParagraphElement;
  private openingEl!: HTMLDivElement;
  private orientBanner!: HTMLDivElement;
  private hudEl!: HTMLDivElement;
  private minimapCanvas!: HTMLCanvasElement;
  private locNameEl!: HTMLElement;
  private locSubEl!: HTMLElement;
  private authHudBtn!: HTMLButtonElement;
  private sprintBtn!: HTMLButtonElement;
  private jumpBtn!: HTMLButtonElement;
  private interactBtn!: HTMLButtonElement;
  private interactKeyEl!: HTMLElement;
  private interactTitleEl!: HTMLElement;
  private interactSubEl!: HTMLElement;
  private tutorialEl!: HTMLDivElement;
  private discoveryEl!: HTMLDivElement;
  private discoveryTitleEl!: HTMLElement;
  private discoverySubEl!: HTMLElement;
  private perfHudEl!: HTMLDivElement;
  private backdropEl!: HTMLDivElement;
  private panelEl!: HTMLDivElement;
  private toastEl!: HTMLDivElement;

  private unsub: (() => void) | null = null;
  private minimapTimer = 0;
  private toastTimer = 0;
  private discoveryTimer = 0;
  private lastPanel: SystemPanel = SystemPanel.None;
  private lastMode: GameMode = GameMode.Loading;
  private lastGameState: GameState = GameState.Boot;
  private panelOpenSeq = 0;
  private playInFlight = false;
  private registrationOrientationSeq = 0;
  private focusedPanelField: HTMLElement | null = null;

  private notebookCtrl: NotebookRegistrationController;
  private addMemoryCtrl: AddMemoryFlowController;
  private galleryCtrl: MemoryGalleryController;

  // PWA install prompt
  private deferredInstall: BeforeInstallPromptEvent | null = null;
  private isIos = false;
  private isStandalone = false;
  private pwaBtnEl: HTMLButtonElement | null = null;

  constructor(mountEl: HTMLElement, engine: UnviGameEngine) {
    this.mountEl = mountEl;
    this.engine = engine;
    const ua = navigator.userAgent.toLowerCase();
    this.isIos = /iphone|ipad|ipod/.test(ua);
    this.isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      window.matchMedia?.("(display-mode: fullscreen)").matches ||
      Boolean((navigator as unknown as { standalone?: boolean }).standalone);

    this.notebookCtrl = new NotebookRegistrationController({
      onClose: () => this.closePanel(),
      onOpenPanel: (p, payload) => this.openPanel(p, payload),
      onTyping: () => this.engine.notifyNotebookTyping(),
      onFinishWriting: () => this.engine.endNotebookInteraction(),
      onToast: (msg, ms) => this.toast(msg, ms),
      onPlayUi: (k) => this.engine.audio.playUi(k),
      onRefreshWall: () => {
        this.engine.refreshMemoryWall().catch(() => {});
      },
    });

    this.addMemoryCtrl = new AddMemoryFlowController({
      onClose: () => this.closePanel(),
      onOpenPanel: (p, payload) => this.openPanel(p, payload),
      onToast: (msg, ms) => this.toast(msg, ms),
      onPlayUi: (k) => this.engine.audio.playUi(k),
      onMemoryPlaced: () => this.engine.triggerMemoryCardPlacement(),
      onRefreshWall: () => {
        this.engine.refreshMemoryWall().catch(() => {});
      },
    });

    this.galleryCtrl = new MemoryGalleryController({
      onClose: () => this.closePanel(),
      onOpenPanel: (p, payload) => this.openPanel(p, payload),
      onOpenCertificateFromMyMemories: () => {
        this.notebookCtrl.setCertificateReturnPanel(SystemPanel.MyMemories);
        this.openPanel(SystemPanel.Certificate);
      },
      onAppendGalleryItems: (items) => this.engine.appendGalleryItems(items),
      onRefreshWall: () => {
        this.engine.refreshMemoryWall().catch(() => {});
      },
      onToast: (msg, ms) => this.toast(msg, ms),
      onPlayUi: (k) => this.engine.audio.playUi(k),
    });
  }

  mount(): HTMLDivElement {
    this.mountEl.innerHTML = `
      <div class="us-root" data-us-root>
        <div class="us-canvas-layer" data-canvas-slot></div>

        <!-- Non-blocking orientation helper banner (dismissible) -->
        <div class="us-orient-banner" data-orient-banner role="status">
          <span>Best played in landscape.</span>
          <button type="button" data-btn-rotate-fallback>Rotated View</button>
          <button type="button" data-btn-try-landscape>Fullscreen</button>
          <button type="button" data-btn-dismiss-orient aria-label="Dismiss orientation hint">×</button>
        </div>

        <!-- Loading Screen -->
        <div class="us-loading" data-loading>
          <div class="us-loading-card">
            <p class="us-loading-kicker">UNVI 2K26 · The Memory Club</p>
            <h1 class="us-loading-title">Memory Chronicle</h1>
            <div class="us-loading-track"><div class="us-loading-fill" data-loading-fill></div></div>
            <p class="us-loading-msg" data-loading-msg>Initializing world…</p>
          </div>
        </div>

        <!-- Opening Title Screen -->
        <div class="us-opening is-hidden" data-opening>
          <div class="us-opening-top">
            <div class="us-brand-line">UNVI 2K26 · Memory Club</div>
            <div class="us-opening-links">
              <button type="button" class="us-quiet-link" data-pwa-install style="display:none;">Install App</button>
              <a class="us-quiet-link" href="#/admin">Admin</a>
              <a class="us-quiet-link" href="#/legacy">Classic View</a>
            </div>
          </div>

          <div class="us-opening-bottom">
            <div class="us-hero-copy">
              <p class="us-hero-kicker">Benz Circle · HT Line · Novotel · Edupugallu</p>
              <h1 class="us-hero-title">Four campuses. One living archive.</h1>
              <p class="us-hero-sub">Walk the ceremonial promenade, visit the Memory Wall, open the Registry Notebook, and preserve your stories together.</p>
            </div>
            <div class="us-play-cluster">
              <button type="button" class="us-play-btn" data-btn-play>PLAY</button>
            </div>
          </div>
        </div>

        <!-- Landscape Gameplay HUD -->
        <div class="us-hud" data-hud>
          <div class="us-cam-zone" data-cam-zone></div>

          <div class="us-hud-top">
            <button type="button" class="us-loc-card" data-open-panel="map" aria-label="Open campus map">
              <canvas class="us-minimap-canvas" width="96" height="96" data-minimap></canvas>
              <div class="us-loc-meta">
                <span class="us-loc-name" data-loc-name>Arrival Promenade</span>
                <span class="us-loc-sub" data-loc-sub>Grand Heritage Entrance</span>
                <span class="us-loc-hint">Campus Map</span>
              </div>
            </button>

            <div class="us-top-actions">
              <button type="button" class="us-hud-btn" data-open-panel="memory_wall">Memory Wall</button>
              <button type="button" class="us-hud-btn" data-open-panel="add_memory">ADD MEMORY</button>
              <button type="button" class="us-hud-btn" data-auth-hud-btn>REGISTER</button>
              <button type="button" class="us-hud-btn" data-open-panel="pause" aria-label="Menu and settings">Menu</button>
            </div>
          </div>

          <!-- Bottom-left Analogue Joystick -->
          <div class="us-joy-zone" data-joy-zone aria-label="Movement joystick">
            <div class="us-joy-knob" data-joy-knob></div>
          </div>

          <!-- Compact First-Time Control Guide -->
          <div class="us-tutorial" data-tutorial>
            <span>Move: Stick / WASD · Look: Drag right · Run/Walk: Toggle · Jump: Space · Interact: Tap / E</span>
            <button type="button" data-dismiss-tutorial>Got it</button>
          </div>

          <!-- Bottom-right Single-Tap Action Controls -->
          <div class="us-action-cluster">
            <button type="button" class="us-interact-prompt" data-btn-interact aria-label="INTERACT">
              <span class="us-interact-key" data-interact-key>E</span>
              <span class="us-interact-copy">
                <strong data-interact-title>PRESS E TO INTERACT</strong>
                <span data-interact-sub>Open</span>
              </span>
            </button>
            <div class="us-action-row">
              <button type="button" class="us-ctrl-btn us-ctrl-btn--sprint" data-btn-sprint aria-pressed="false">
                <span data-sprint-label>WALK</span>
              </button>
              <button type="button" class="us-ctrl-btn us-ctrl-btn--jump" data-btn-jump>
                <span>JUMP</span>
              </button>
            </div>
          </div>
        </div>

        <!-- District Discovery Arrival Banner -->
        <div class="us-discovery" data-discovery>
          <p data-disc-sub>District Discovered</p>
          <h3 data-disc-title>The Memory Wall</h3>
        </div>

        <!-- F3 Performance / Resolution Readout -->
        <div class="us-perf-hud" data-perf-hud></div>

        <!-- System Panel Backdrop & Frame -->
        <div class="us-backdrop" data-backdrop>
          <div class="us-panel" data-panel role="dialog" aria-modal="true"></div>
        </div>

        <div class="us-toast" data-toast role="status" aria-live="polite"></div>
      </div>
    `;

    this.root = this.mountEl.querySelector("[data-us-root]")!;
    this.canvasSlot = this.mountEl.querySelector("[data-canvas-slot]")!;
    this.loadingEl = this.mountEl.querySelector("[data-loading]")!;
    this.loadingFill = this.mountEl.querySelector("[data-loading-fill]")!;
    this.loadingMsg = this.mountEl.querySelector("[data-loading-msg]")!;
    this.openingEl = this.mountEl.querySelector("[data-opening]")!;
    this.orientBanner = this.mountEl.querySelector("[data-orient-banner]")!;
    this.hudEl = this.mountEl.querySelector("[data-hud]")!;
    this.minimapCanvas = this.mountEl.querySelector("[data-minimap]")!;
    this.locNameEl = this.mountEl.querySelector("[data-loc-name]")!;
    this.locSubEl = this.mountEl.querySelector("[data-loc-sub]")!;
    this.authHudBtn = this.mountEl.querySelector("[data-auth-hud-btn]")!;
    this.sprintBtn = this.mountEl.querySelector("[data-btn-sprint]")!;
    this.jumpBtn = this.mountEl.querySelector("[data-btn-jump]")!;
    this.interactBtn = this.mountEl.querySelector("[data-btn-interact]")!;
    this.interactKeyEl = this.mountEl.querySelector("[data-interact-key]")!;
    this.interactTitleEl = this.mountEl.querySelector("[data-interact-title]")!;
    this.interactSubEl = this.mountEl.querySelector("[data-interact-sub]")!;
    this.tutorialEl = this.mountEl.querySelector("[data-tutorial]")!;
    this.discoveryEl = this.mountEl.querySelector("[data-discovery]")!;
    this.discoveryTitleEl = this.mountEl.querySelector("[data-disc-title]")!;
    this.discoverySubEl = this.mountEl.querySelector("[data-disc-sub]")!;
    this.perfHudEl = this.mountEl.querySelector("[data-perf-hud]")!;
    this.backdropEl = this.mountEl.querySelector("[data-backdrop]")!;
    this.panelEl = this.mountEl.querySelector("[data-panel]")!;
    this.toastEl = this.mountEl.querySelector("[data-toast]")!;
    this.syncVisualViewportHeight();
    this.panelEl.addEventListener("focusin", this.onPanelFocusIn);
    this.panelEl.addEventListener("focusout", this.onPanelFocusOut);
    this.pwaBtnEl = this.mountEl.querySelector("[data-pwa-install]");

    const joyZone = this.mountEl.querySelector("[data-joy-zone]") as HTMLElement;
    const joyKnob = this.mountEl.querySelector("[data-joy-knob]") as HTMLElement;
    const camZone = this.mountEl.querySelector("[data-cam-zone]") as HTMLElement;
    this.engine.input.attachTouchZones(joyZone, joyKnob, camZone);

    this.bindCoreEvents();
    this.setupPwaListeners();

    this.unsub = unviStore.subscribe((st) => this.sync(st));
    this.sync(unviStore.state);

    this.minimapTimer = window.setInterval(() => {
      if (unviStore.state.mode === GameMode.Playing) {
        this.engine.renderMap(this.minimapCanvas, false);
        if (unviStore.state.settings.showPerfHud) {
          this.refreshPerfHudText();
        }
      }
    }, 150);

    window.addEventListener("resize", this.onViewportChange);
    window.addEventListener("orientationchange", this.onViewportChange);
    window.visualViewport?.addEventListener("resize", this.onViewportChange);
    window.visualViewport?.addEventListener("scroll", this.onViewportChange);
    this.updateOrientationBanner();

    return this.canvasSlot;
  }

  private bindCoreEvents(): void {
    // PLAY launch button (single tap/click)
    this.mountEl.querySelector("[data-btn-play]")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (this.playInFlight || unviStore.state.gameState !== GameState.Title) return;
      this.playInFlight = true;
      try {
        await this.requestLandscapeFullscreen();
        this.engine.enterPlay();
        this.updateOrientationBanner();
      } finally {
        this.playInFlight = false;
      }
    });

    this.mountEl.querySelector("[data-btn-try-landscape]")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      const res = await this.requestLandscapeFullscreen();
      if (res.landscape) this.toast("Landscape mode active.");
      else this.toast("Browser declined orientation lock — rotate your phone or use Rotated View.", 4000);
      this.updateOrientationBanner();
    });

    this.mountEl.querySelector("[data-btn-rotate-fallback]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      const next = !unviStore.state.settings.rotatedLandscapeFallback;
      this.applyRotatedFallback(next);
      unviStore.updateSettings({ rotatedLandscapeFallback: next });
      this.updateOrientationBanner();
    });

    this.mountEl.querySelector("[data-btn-dismiss-orient]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      unviStore.dismissOrientationBanner();
      this.updateOrientationBanner();
    });

    // Top HUD buttons — strictly single click + stopPropagation
    this.mountEl.querySelectorAll("[data-open-panel]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (unviStore.state.gameState !== GameState.Playing) return;
        const p = (btn as HTMLElement).dataset.openPanel as SystemPanel;
        this.openPanel(p);
      });
    });

    // Context-aware top Auth shortcut (REGISTER when guest, MY MEMORIES when signed in)
    this.authHudBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (unviStore.state.gameState !== GameState.Playing) return;
      if (unviStore.state.auth) {
        this.openPanel(SystemPanel.MyMemories);
      } else {
        this.engine.beginNotebookInteraction();
        this.notebookCtrl.reset("role");
        this.openPanel(SystemPanel.Registration);
      }
    });

    // Action Buttons: Consistent single-tap click architecture (ZERO pointerdown preventDefault!)
    this.sprintBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (unviStore.state.gameState !== GameState.Playing) return;
      unviStore.setInputMode("touch");
      unviStore.toggleSprint();
      this.engine.audio.playUi("toggle");
    });

    this.jumpBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (unviStore.state.gameState !== GameState.Playing) return;
      this.engine.requestJump();
    });

    this.interactBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (unviStore.state.gameState !== GameState.Playing) return;
      this.handleInteract();
    });

    this.mountEl.querySelector("[data-dismiss-tutorial]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      unviStore.dismissTutorial();
    });

    this.backdropEl.addEventListener("click", (e) => {
      if (e.target === this.backdropEl && unviStore.state.activePanel !== SystemPanel.None) {
        this.closePanel();
      }
    });
  }

  private setupPwaListeners(): void {
    if (this.isStandalone) return;
    if (this.isIos && this.pwaBtnEl) {
      this.pwaBtnEl.style.display = "inline-block";
    }
    window.addEventListener("beforeinstallprompt", this.onBeforeInstall);
    window.addEventListener("appinstalled", this.onAppInstalled);
    this.pwaBtnEl?.addEventListener("click", () => this.triggerPwaInstall());
  }

  private onBeforeInstall = (e: Event): void => {
    e.preventDefault();
    this.deferredInstall = e as BeforeInstallPromptEvent;
    if (this.pwaBtnEl && !this.isStandalone) this.pwaBtnEl.style.display = "inline-block";
  };

  private onAppInstalled = (): void => {
    this.isStandalone = true;
    this.deferredInstall = null;
    if (this.pwaBtnEl) this.pwaBtnEl.style.display = "none";
    this.toast("UNVI 2K26 installed on your home screen!");
  };

  private async triggerPwaInstall(): Promise<void> {
    if (this.deferredInstall) {
      await this.deferredInstall.prompt();
      const choice = await this.deferredInstall.userChoice;
      if (choice.outcome === "accepted") {
        this.isStandalone = true;
        this.deferredInstall = null;
        if (this.pwaBtnEl) this.pwaBtnEl.style.display = "none";
      }
    } else if (this.isIos) {
      this.toast("On iOS Safari: tap Share → Add to Home Screen.", 5200);
    } else {
      this.toast("Use your browser menu → Install App / Add to Home Screen.", 4200);
    }
  }

  /* ================== FULLSCREEN + LANDSCAPE VERIFICATION ================== */
  private async requestLandscapeFullscreen(): Promise<{ fullscreen: boolean; landscape: boolean }> {
    let fsOk = Boolean(document.fullscreenElement);
    try {
      if (!fsOk && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: "hide" });
        fsOk = Boolean(document.fullscreenElement);
      }
    } catch {
      fsOk = false;
    }

    try {
      const ori = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      if (ori && typeof ori.lock === "function") {
        await ori.lock("landscape");
      }
    } catch {
      /* unsupported or declined */
    }

    await new Promise((r) => window.setTimeout(r, 180));
    const vv = window.visualViewport;
    const w = vv?.width || window.innerWidth;
    const h = vv?.height || window.innerHeight;
    const landscape = w >= h || (screen.orientation?.type || "").startsWith("landscape");
    if (landscape && unviStore.state.settings.rotatedLandscapeFallback) {
      this.applyRotatedFallback(false);
      unviStore.updateSettings({ rotatedLandscapeFallback: false });
    }
    this.engine.forceResize();
    return { fullscreen: fsOk, landscape };
  }

  private applyRotatedFallback(enabled: boolean): void {
    const isPortraitNow = window.innerWidth < window.innerHeight;
    const active = enabled && isPortraitNow;
    this.root.classList.toggle("is-rotated-fallback", active);
    const logicalW = window.visualViewport?.height || window.innerHeight;
    const logicalH = window.visualViewport?.width || window.innerWidth;
    this.engine.setRotatedLandscapeFallback(active, Math.round(logicalW), Math.round(logicalH));
  }

  private syncVisualViewportHeight(): void {
    const vv = window.visualViewport;
    const width = Math.max(1, Math.round(vv?.width || window.innerWidth));
    const height = Math.max(1, Math.round(vv?.height || window.innerHeight));
    this.root.style.setProperty("--us-visual-width", `${width}px`);
    this.root.style.setProperty("--us-visual-height", `${height}px`);
    const keyboardOpen = Boolean(vv && window.innerHeight - vv.height > 120);
    this.root.classList.toggle("is-keyboard-open", keyboardOpen);
  }

  private setRegistrationOrientation(active: boolean): void {
    const seq = ++this.registrationOrientationSeq;
    const isTouch = Boolean(
      window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window,
    );
    this.root.classList.toggle("is-registration-entry", active && isTouch);
    this.backdropEl.classList.toggle("is-registration", active);
    this.syncVisualViewportHeight();

    // Mobile browsers may reject orientation locks outside eligible fullscreen/PWA
    // contexts. Request portrait for the form and restore landscape when it closes.
    const orientation = screen.orientation as unknown as {
      lock?: (mode: "portrait" | "landscape") => Promise<void>;
    };
    if (isTouch && typeof orientation?.lock === "function") {
      try {
        void orientation.lock(active ? "portrait" : "landscape").catch(() => {});
      } catch {
        // Keep the responsive one-column form even when the browser denies locking.
      }
    }

    this.engine.forceResize();
    window.requestAnimationFrame(() => {
      if (seq !== this.registrationOrientationSeq) return;
      this.syncVisualViewportHeight();
      this.engine.forceResize();
    });
  }

  private onPanelFocusIn = (event: FocusEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches("input, select, textarea")) return;
    this.focusedPanelField = target;
    window.requestAnimationFrame(() => this.keepFocusedFieldVisible());
  };

  private onPanelFocusOut = (event: FocusEvent): void => {
    const next = event.relatedTarget;
    if (!(next instanceof HTMLElement) || !this.panelEl.contains(next) || !next.matches("input, select, textarea")) {
      this.focusedPanelField = null;
    }
  };

  private keepFocusedFieldVisible(): void {
    const target = this.focusedPanelField;
    if (!target?.isConnected || document.activeElement !== target) return;
    const panelRect = this.panelEl.getBoundingClientRect();
    const fieldRect = target.getBoundingClientRect();
    const viewportTop = window.visualViewport?.offsetTop ?? 0;
    const viewportBottom = viewportTop + (window.visualViewport?.height ?? window.innerHeight);
    const visibleTop = Math.max(panelRect.top, viewportTop);
    const visibleBottom = Math.min(panelRect.bottom, viewportBottom);
    if (fieldRect.bottom > visibleBottom - 16) {
      this.panelEl.scrollTop += fieldRect.bottom - visibleBottom + 24;
    } else if (fieldRect.top < visibleTop + 12) {
      this.panelEl.scrollTop -= visibleTop - fieldRect.top + 16;
    }
  }

  private onViewportChange = (): void => {
    this.syncVisualViewportHeight();
    this.updateOrientationBanner();
    if (unviStore.state.settings.rotatedLandscapeFallback) {
      this.applyRotatedFallback(window.innerWidth < window.innerHeight);
    }
    this.engine.forceResize();
    window.requestAnimationFrame(() => this.keepFocusedFieldVisible());
  };

  private updateOrientationBanner(): void {
    const isCoarsePortrait =
      window.innerWidth < window.innerHeight &&
      window.innerWidth <= 920 &&
      (window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window);
    const fallbackOn = unviStore.state.settings.rotatedLandscapeFallback;
    const show =
      unviStore.state.gameState === GameState.Playing &&
      !unviStore.state.orientationBannerDismissed &&
      isCoarsePortrait;
    this.orientBanner.classList.toggle("is-visible", show);
    const rotBtn = this.orientBanner.querySelector("[data-btn-rotate-fallback]") as HTMLButtonElement | null;
    if (rotBtn) rotBtn.textContent = fallbackOn ? "Exit Rotated" : "Rotated View";
  }

  /* ================== INTERACTION & DISCOVERY ================== */
  handleInteract(): void {
    if (unviStore.state.gameState !== GameState.Playing) return;
    const it = unviStore.state.nearestInteractable;
    if (!it) return;

    if (it.kind === "registration_board") {
      this.engine.beginNotebookInteraction();
      this.notebookCtrl.reset("role");
      this.openPanel(SystemPanel.Registration);
    } else if (it.kind === "add_memory_kiosk") {
      this.engine.triggerInteractAnim();
      this.addMemoryCtrl.reset();
      this.openPanel(SystemPanel.AddMemory);
    } else if (it.kind === "memory_wall_plaque") {
      this.engine.triggerInteractAnim();
      this.openPanel(SystemPanel.MemoryWall);
    } else if (it.kind === "memory_wall_frame" || it.kind === "museum_exhibit") {
      this.engine.triggerInteractAnim();
      const idx = it.exhibitIndex ?? 0;
      unviStore.patch({ activeExhibitIndex: idx, memoryDetailReturnTo: SystemPanel.None });
      this.openPanel(SystemPanel.MemoryDetail);
    } else if (it.kind === "district_pylon" && it.districtId) {
      this.engine.triggerInteractAnim();
      this.openPanel(SystemPanel.DistrictInfo, { districtId: it.districtId });
    }
  }

  showDiscovery(name: string, tagline: string): void {
    this.discoverySubEl.textContent = tagline;
    this.discoveryTitleEl.textContent = name;
    this.discoveryEl.classList.add("is-visible");
    window.clearTimeout(this.discoveryTimer);
    this.discoveryTimer = window.setTimeout(() => this.discoveryEl.classList.remove("is-visible"), 3400);
  }

  toast(msg: string, ms = 3200): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add("is-visible");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove("is-visible"), ms);
  }

  setContextLost(lost: boolean): void {
    if (lost) this.toast("Graphics context paused — waiting for GPU restore…", 8000);
    else this.toast("Graphics context restored.");
  }

  /* ================== REACTIVE SYNC ================== */
  private sync(st: UnviAppState): void {
    const isError = st.gameState === GameState.Error;
    const isPlaying = st.gameState === GameState.Playing;
    const isTitle = st.gameState === GameState.Title;
    const isLoading = st.gameState === GameState.Boot || st.gameState === GameState.Loading || isError;

    this.loadingFill.style.width = isError ? "100%" : `${st.loadingProgress}%`;
    this.loadingMsg.textContent = isError
      ? st.errorMessage || "WebGL could not initialize. Please refresh."
      : st.loadingMessage;
    this.loadingEl.classList.toggle("is-hidden", !isLoading);
    this.openingEl.classList.toggle("is-hidden", !isTitle);
    this.hudEl.classList.toggle("is-active", st.mode === GameMode.Playing);
    const showPerf = st.settings.showPerfHud && st.mode === GameMode.Playing;
    this.perfHudEl.classList.toggle("is-visible", showPerf);
    if (showPerf) this.refreshPerfHudText();
    this.tutorialEl.classList.toggle("is-visible", isPlaying && !st.tutorialDismissed);

    // Sync top Auth shortcut label cleanly
    this.authHudBtn.textContent = st.auth ? "MY MEMORIES" : "REGISTER";

    const d = DISTRICT_MAP[st.currentDistrict];
    if (d) {
      this.locNameEl.textContent = d.name;
      this.locSubEl.textContent = d.tagline;
    }

    this.sprintBtn.classList.toggle("is-sprinting", st.isSprinting);
    this.sprintBtn.setAttribute("aria-pressed", String(st.isSprinting));
    const lbl = this.sprintBtn.querySelector("[data-sprint-label]");
    if (lbl) lbl.textContent = st.isSprinting ? "RUN" : "WALK";

    // Strictly ONE device-specific contextual prompt, hidden whenever a panel is open
    const it = st.nearestInteractable;
    if (it && isPlaying && st.activePanel === SystemPanel.None) {
      const prompt = formatInteractionPrompt(it, st.inputMode);
      this.interactBtn.classList.add("is-visible");
      this.interactKeyEl.textContent = prompt.badge;
      this.interactTitleEl.textContent = prompt.title;
      this.interactSubEl.textContent = prompt.subtitle;
    } else {
      this.interactBtn.classList.remove("is-visible");
    }

    if (st.mode !== this.lastMode || st.gameState !== this.lastGameState) {
      this.lastMode = st.mode;
      this.lastGameState = st.gameState;
      this.updateOrientationBanner();
    }

    if (st.activePanel !== this.lastPanel) {
      const prevPanel = this.lastPanel;
      this.lastPanel = st.activePanel;
      this.panelOpenSeq++;
      if (st.activePanel === SystemPanel.MemoryWall) {
        const wallOpenSeq = this.panelOpenSeq;
        // Refresh short-lived signed URLs on entry; ignore stale completion after closing/navigating.
        void this.engine.refreshMemoryWall().then(() => {
          if (
            unviStore.state.activePanel === SystemPanel.MemoryWall &&
            this.panelOpenSeq === wallOpenSeq
          ) {
            this.galleryCtrl.renderMemoryWall(this.panelEl, true);
          }
        });
      }

      if (prevPanel === SystemPanel.AddMemory && st.activePanel !== SystemPanel.AddMemory) {
        this.addMemoryCtrl.stopCamera();
      }
      if (prevPanel === SystemPanel.Registration && st.activePanel !== SystemPanel.Registration) {
        this.engine.endNotebookInteraction();
      }

      if (st.activePanel === SystemPanel.None) {
        this.backdropEl.classList.remove("is-open");
        this.panelEl.classList.remove("us-panel--detail", "us-panel--compact", "us-panel--notebook");
      } else {
        this.panelEl.classList.toggle(
          "us-panel--detail",
          st.activePanel === SystemPanel.MemoryDetail ||
            st.activePanel === SystemPanel.MemoryWall ||
            st.activePanel === SystemPanel.Certificate,
        );
        this.panelEl.classList.toggle(
          "us-panel--compact",
          st.activePanel === SystemPanel.DistrictInfo || st.activePanel === SystemPanel.Objectives,
        );
        this.panelEl.classList.toggle("us-panel--notebook", st.activePanel === SystemPanel.Registration);
        this.backdropEl.classList.add("is-open");
        this.renderActivePanel(st.activePanel, st.panelPayload || undefined);
      }
    }
  }

  private refreshPerfHudText(): void {
    const t = unviStore.state.telemetry;
    const orient = screen.orientation?.type || (window.innerWidth >= window.innerHeight ? "landscape" : "portrait");
    this.perfHudEl.textContent = [
      `FPS: ${t.fps} (${t.frameMs}ms)  Draws: ${t.drawCalls}  Tris: ${t.triangles}`,
      `Buf: ${t.bufW}×${t.bufH}  CSS: ${t.cssW}×${t.cssH}  DPR: ${t.dpr.toFixed(2)}/${t.devDpr.toFixed(2)}`,
      `Scale: ${t.adaptiveScale.toFixed(2)}  SW-GL: ${t.isSoftwareGl}  Orient: ${orient}`,
      `Pos: ${t.playerX.toFixed(1)}, ${t.playerY.toFixed(1)}, ${t.playerZ.toFixed(1)}  Spd: ${t.playerSpeed.toFixed(2)} m/s`,
      `Clip: ${t.animClip} (${t.animTimeScale.toFixed(2)}×)  Sprint: ${t.isSprinting ? "RUN" : "WALK"}`,
    ].join("\n");
  }

  openPanel(panel: SystemPanel, payload?: Record<string, unknown>): void {
    const gs = unviStore.state.gameState;
    if (gs !== GameState.Playing && gs !== GameState.Interacting && gs !== GameState.Paused) return;
    const wasRegistration = unviStore.state.activePanel === SystemPanel.Registration;
    if (panel === SystemPanel.Registration && !wasRegistration) this.setRegistrationOrientation(true);
    else if (wasRegistration && panel !== SystemPanel.Registration) this.setRegistrationOrientation(false);
    if (panel === SystemPanel.AddMemory) this.addMemoryCtrl.reset();
    if (panel === SystemPanel.Registration && payload?.regMode) {
      this.notebookCtrl.reset(payload.regMode as "role" | "action" | "register" | "signin" | "success");
    }
    this.engine.audio.playUi("panel_open");
    unviStore.setPanel(panel, payload || null);
  }

  closePanel(): void {
    this.addMemoryCtrl.stopCamera();
    if (unviStore.state.activePanel === SystemPanel.None) return;
    if (unviStore.state.activePanel === SystemPanel.Registration) this.setRegistrationOrientation(false);
    this.panelOpenSeq++;
    this.engine.audio.playUi("panel_close");
    unviStore.setPanel(SystemPanel.None);
  }

  private renderActivePanel(panel: SystemPanel, payload?: Record<string, unknown>): void {
    const seq = this.panelOpenSeq;
    const seqCheck = () => seq === this.panelOpenSeq;

    switch (panel) {
      case SystemPanel.Status:
        this.renderStatusPanel();
        break;
      case SystemPanel.Map:
        this.renderMapPanel();
        break;
      case SystemPanel.Objectives:
        this.renderObjectivesPanel();
        break;
      case SystemPanel.DistrictInfo:
        this.renderDistrictPanel(String(payload?.districtId || unviStore.state.currentDistrict));
        break;
      case SystemPanel.Registration:
        this.notebookCtrl.renderNotebook(this.panelEl);
        break;
      case SystemPanel.Certificate:
        this.notebookCtrl.renderCertificatePanel(this.panelEl, seqCheck);
        break;
      case SystemPanel.AddMemory:
        this.addMemoryCtrl.render(this.panelEl);
        break;
      case SystemPanel.MemoryWall:
        this.galleryCtrl.renderMemoryWall(this.panelEl, true);
        break;
      case SystemPanel.MemoryDetail:
        this.galleryCtrl.renderMemoryDetail(this.panelEl);
        break;
      case SystemPanel.MyMemories:
        this.galleryCtrl.renderMyMemories(this.panelEl, seqCheck);
        break;
      case SystemPanel.Pause:
        this.renderPausePanel();
        break;
    }
  }

  private head(kicker: string, title: string): string {
    return `
      <div class="us-panel-head">
        <div>
          <p class="us-panel-kicker">${esc(kicker)}</p>
          <h2 class="us-panel-title">${esc(title)}</h2>
        </div>
        <button type="button" class="us-close-btn" data-close-panel aria-label="Close panel">CLOSE</button>
      </div>
    `;
  }

  private bindClose(): void {
    this.panelEl.querySelectorAll("[data-close-panel]").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        this.closePanel();
      }),
    );
  }

  private renderStatusPanel(): void {
    const { auth, stats, discoveredDistricts, objectives, exhibitItems } = unviStore.state;
    const completedObj = objectives.filter((o) => o.completed).length;
    this.panelEl.innerHTML = `
      ${this.head("Member Status", auth ? auth.name : "Visiting Explorer")}
      <div class="us-grid-2 us-stagger">
        <div class="us-card-box">
          <p class="us-label">Identity &amp; Affiliation</p>
          ${
            auth
              ? `<p style="font-family:var(--us-font-mono);font-size:20px;color:var(--us-champagne);margin:4px 0 8px;">${esc(auth.participantCode)}</p>
                 <p style="margin:0;font-size:13px;color:var(--us-beige);">${esc(auth.participantType)} · ${esc(auth.campus)}<br>${esc(auth.identityTitle || "Memory Club Member")}</p>`
              : `<p style="margin:4px 0 12px;font-size:13.5px;color:var(--us-muted);">Exploring as a guest. Register or sign in to claim your SAWA/UNVI ID and certificate.</p>`
          }
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
            ${
              auth
                ? `<button type="button" class="us-btn" data-st-mm>MY MEMORIES</button>
                   <button type="button" class="us-btn us-btn--secondary" data-st-cert>OPEN CERTIFICATE</button>`
                : `<button type="button" class="us-btn" data-st-reg>REGISTER / SIGN IN</button>`
            }
            <button type="button" class="us-btn us-btn--secondary" data-st-add>ADD MEMORY</button>
          </div>
        </div>
        <div class="us-card-box">
          <p class="us-label">Campus Archive Progress</p>
          <p style="margin:6px 0;font-size:13.5px;color:var(--us-ivory);">Districts discovered: <strong style="color:var(--us-champagne);">${discoveredDistricts.length} / ${DISTRICTS.length}</strong></p>
          <p style="margin:6px 0;font-size:13.5px;color:var(--us-ivory);">Exploration goals: <strong style="color:var(--us-champagne);">${completedObj} / ${objectives.length}</strong></p>
          <p style="margin:6px 0;font-size:13.5px;color:var(--us-ivory);">Memory Wall items: <strong style="color:var(--us-champagne);">${exhibitItems.length}</strong></p>
          <p style="margin:6px 0;font-size:13px;color:var(--us-muted);">${stats.total > 0 ? `${stats.students} students · ${stats.staff} faculty registered` : "Registry live and ready."}</p>
        </div>
      </div>
    `;
    this.bindClose();
    this.panelEl.querySelector("[data-st-reg]")?.addEventListener("click", () => {
      this.engine.beginNotebookInteraction();
      this.notebookCtrl.reset("role");
      this.openPanel(SystemPanel.Registration);
    });
    this.panelEl.querySelector("[data-st-mm]")?.addEventListener("click", () => this.openPanel(SystemPanel.MyMemories));
    this.panelEl.querySelector("[data-st-cert]")?.addEventListener("click", () => this.openPanel(SystemPanel.Certificate));
    this.panelEl.querySelector("[data-st-add]")?.addEventListener("click", () => this.openPanel(SystemPanel.AddMemory));
  }

  private renderMapPanel(): void {
    this.panelEl.innerHTML = `
      ${this.head("Navigation Chart", "UNVI 2K26 Campus Districts")}
      <div class="us-grid-2 us-stagger" style="align-items:start;">
        <canvas width="460" height="360" style="width:100%;height:auto;border:1px solid var(--us-champagne-line);" data-big-map></canvas>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <p class="us-label" style="margin:0;">Fast Travel</p>
          ${DISTRICTS.map((d) => {
            const seen = unviStore.state.discoveredDistricts.includes(d.id);
            return `<button type="button" class="us-choice-card" style="padding:10px 14px;" data-tp="${d.id}">
              <span style="font-weight:600;font-size:13.5px;color:var(--us-ivory);">${esc(d.name)} ${seen ? "· Visited" : ""}</span>
              <span style="font-size:11.5px;color:var(--us-muted);">${esc(d.tagline)}</span>
            </button>`;
          }).join("")}
        </div>
      </div>
    `;
    this.bindClose();
    const mapCanvas = this.panelEl.querySelector("[data-big-map]") as HTMLCanvasElement;
    this.engine.renderMap(mapCanvas, true);
    this.panelEl.querySelectorAll("[data-tp]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = (btn as HTMLElement).dataset.tp as Parameters<UnviGameEngine["teleportToDistrict"]>[0];
        this.closePanel();
        this.engine.teleportToDistrict(id);
      }),
    );
  }

  private renderObjectivesPanel(): void {
    const list = unviStore.state.objectives;
    this.panelEl.innerHTML = `
      ${this.head("Chronicle Objectives", "Campus Exploration Goals")}
      <div class="us-stagger">
        ${list
          .map(
            (o) => `
          <div class="us-obj-row ${o.completed ? "is-done" : ""}">
            <div>
              <strong>${esc(o.title)}</strong>
              <span>${esc(o.detail)}</span>
            </div>
            <span class="us-obj-state">${o.completed ? "COMPLETE" : "ACTIVE"}</span>
          </div>
        `,
          )
          .join("")}
      </div>
    `;
    this.bindClose();
  }

  private renderDistrictPanel(id: string): void {
    const d = DISTRICT_MAP[id] || DISTRICTS[0];
    this.panelEl.innerHTML = `
      ${this.head("District Landmark", d.name)}
      <p class="us-stagger" style="margin:0 0 12px;color:var(--us-rose);font-size:13px;letter-spacing:0.06em;">${esc(d.tagline)}</p>
      <p class="us-stagger us-stagger-2" style="margin:0 0 18px;font-size:14.5px;line-height:1.6;color:var(--us-beige);">${esc(d.description)}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;" class="us-stagger us-stagger-3">
        <button type="button" class="us-btn" data-close-panel>CLOSE</button>
        <button type="button" class="us-btn us-btn--secondary" data-dist-wall>Memory Wall</button>
      </div>
    `;
    this.bindClose();
    this.panelEl.querySelector("[data-dist-wall]")?.addEventListener("click", () => {
      this.openPanel(SystemPanel.MemoryWall);
    });
  }

  private renderPausePanel(): void {
    const s = unviStore.state.settings;
    this.panelEl.innerHTML = `
      ${this.head("Menu & Settings", "Paused")}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
        <button type="button" class="us-btn us-btn--secondary" data-ps-status>Status</button>
        <button type="button" class="us-btn us-btn--secondary" data-ps-goals>Goals</button>
        <button type="button" class="us-btn us-btn--secondary" data-ps-map>Campus Map</button>
      </div>
      <div class="us-grid-2 us-stagger">
        <div>
          <div class="us-field">
            <label class="us-label" for="ps-qual">Graphics Quality</label>
            <select class="us-select" id="ps-qual">
              ${Object.values(QualityTier).map((q) => `<option value="${q}" ${s.quality === q ? "selected" : ""}>${q[0].toUpperCase() + q.slice(1)}</option>`).join("")}
            </select>
          </div>
          <div class="us-field">
            <label class="us-label" for="ps-sens">Camera Sensitivity (${s.cameraSensitivity.toFixed(2)}×)</label>
            <input type="range" id="ps-sens" min="0.5" max="2.5" step="0.05" value="${s.cameraSensitivity}" style="width:100%;" />
          </div>
          <label class="us-check"><input type="checkbox" id="ps-mute" ${s.audio.muted ? "checked" : ""} /><span>Mute all audio</span></label>
          <label class="us-check"><input type="checkbox" id="ps-perf" ${s.showPerfHud ? "checked" : ""} /><span>Show resolution &amp; FPS readout (F3)</span></label>
          <label class="us-check"><input type="checkbox" id="ps-rot" ${s.rotatedLandscapeFallback ? "checked" : ""} /><span>Rotated landscape fallback (portrait phones)</span></label>
        </div>
        <div>
          <p class="us-label">Audio Channels</p>
          <div class="us-field"><label class="us-label">Master</label><input type="range" data-aud="master" min="0" max="1" step="0.05" value="${s.audio.master}" style="width:100%;" /></div>
          <div class="us-field"><label class="us-label">Ambience</label><input type="range" data-aud="ambience" min="0" max="1" step="0.05" value="${s.audio.ambience}" style="width:100%;" /></div>
          <div class="us-field"><label class="us-label">Music Pad</label><input type="range" data-aud="music" min="0" max="1" step="0.05" value="${s.audio.music}" style="width:100%;" /></div>
          <div class="us-field"><label class="us-label">UI &amp; Footsteps</label><input type="range" data-aud="sfx" min="0" max="1" step="0.05" value="${s.audio.sfx}" style="width:100%;" /></div>
        </div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid rgba(214,186,138,0.2);">
        <button type="button" class="us-btn" data-close-panel>CLOSE</button>
        <button type="button" class="us-btn us-btn--secondary" data-ps-fs>Landscape Fullscreen</button>
        ${!this.isStandalone ? `<button type="button" class="us-btn us-btn--secondary" data-ps-pwa>Install App</button>` : ""}
        <a class="us-btn us-btn--secondary" href="#/admin" style="text-decoration:none;">Admin Back-Office</a>
        <a class="us-btn us-btn--secondary" href="#/legacy" style="text-decoration:none;">Legacy View</a>
      </div>
    `;
    this.bindClose();

    this.panelEl.querySelector("[data-ps-status]")?.addEventListener("click", () => this.openPanel(SystemPanel.Status));
    this.panelEl.querySelector("[data-ps-goals]")?.addEventListener("click", () => this.openPanel(SystemPanel.Objectives));
    this.panelEl.querySelector("[data-ps-map]")?.addEventListener("click", () => this.openPanel(SystemPanel.Map));

    this.panelEl.querySelector("#ps-qual")?.addEventListener("change", (e) => {
      const q = (e.currentTarget as HTMLSelectElement).value as QualityTier;
      unviStore.updateSettings({ quality: q });
      this.engine.applyQualityPreset(q);
    });
    this.panelEl.querySelector("#ps-sens")?.addEventListener("input", (e) => {
      const v = Number((e.currentTarget as HTMLInputElement).value);
      unviStore.updateSettings({ cameraSensitivity: v });
      const l = this.panelEl.querySelector('label[for="ps-sens"]');
      if (l) l.textContent = `Camera Sensitivity (${v.toFixed(2)}×)`;
    });
    this.panelEl.querySelector("#ps-mute")?.addEventListener("change", (e) => {
      const next = { ...unviStore.state.settings.audio, muted: (e.currentTarget as HTMLInputElement).checked };
      unviStore.updateSettings({ audio: next });
      this.engine.audio.applySettings(next);
    });
    this.panelEl.querySelector("#ps-perf")?.addEventListener("change", (e) => {
      unviStore.updateSettings({ showPerfHud: (e.currentTarget as HTMLInputElement).checked });
    });
    this.panelEl.querySelector("#ps-rot")?.addEventListener("change", (e) => {
      const on = (e.currentTarget as HTMLInputElement).checked;
      unviStore.updateSettings({ rotatedLandscapeFallback: on });
      this.applyRotatedFallback(on);
      this.updateOrientationBanner();
    });
    this.panelEl.querySelectorAll("[data-aud]").forEach((sl) =>
      sl.addEventListener("input", (e) => {
        const el = e.currentTarget as HTMLInputElement;
        const ch = el.dataset.aud as "master" | "ambience" | "music" | "sfx";
        const next = { ...unviStore.state.settings.audio, [ch]: Number(el.value) };
        unviStore.updateSettings({ audio: next });
        this.engine.audio.applySettings(next);
      }),
    );
    this.panelEl.querySelector("[data-ps-fs]")?.addEventListener("click", async () => {
      const res = await this.requestLandscapeFullscreen();
      if (res.landscape) this.toast("Landscape fullscreen enabled.");
      else this.toast("Landscape lock unavailable here — use Rotated View if needed.");
    });
    this.panelEl.querySelector("[data-ps-pwa]")?.addEventListener("click", () => this.triggerPwaInstall());
  }

  dispose(): void {
    this.addMemoryCtrl.clearQueue();
    window.clearInterval(this.minimapTimer);
    window.clearTimeout(this.toastTimer);
    window.clearTimeout(this.discoveryTimer);
    window.removeEventListener("resize", this.onViewportChange);
    window.removeEventListener("orientationchange", this.onViewportChange);
    window.visualViewport?.removeEventListener("resize", this.onViewportChange);
    this.panelEl.removeEventListener("focusin", this.onPanelFocusIn);
    this.panelEl.removeEventListener("focusout", this.onPanelFocusOut);
    window.visualViewport?.removeEventListener("scroll", this.onViewportChange);
    window.removeEventListener("beforeinstallprompt", this.onBeforeInstall);
    window.removeEventListener("appinstalled", this.onAppInstalled);
    this.unsub?.();
    this.unsub = null;
  }
}
