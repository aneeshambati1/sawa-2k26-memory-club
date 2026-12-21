/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Reactive central state store with localStorage persistence for preferences,
   discoveries, and participant session token (never stores fake DB records).
   ========================================================================== */

import { INITIAL_OBJECTIVES, MOVEMENT } from "./constants";
import {
  AuthProfile,
  DistrictId,
  GameMode,
  GameState,
  InputMode,
  LocomotionState,
  QualityTier,
  SystemPanel,
  UnviAppState,
  UserSettings,
} from "./types";

const STORAGE_KEY = "unvi_2k26_v2_prefs";
const VISITOR_KEY = "unvi_2k26_visitor_key";
const AUTH_KEY = "unvi_2k26_auth_session"; // shares session cleanly with legacy if signed in

export function getVisitorKey(): string {
  try {
    let k = localStorage.getItem(VISITOR_KEY);
    if (!k || k.length < 8) {
      k = `vk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(VISITOR_KEY, k);
    }
    return k;
  } catch {
    return "vk_session_anon";
  }
}

function loadSavedPrefs(): Partial<{
  settings: Partial<UserSettings>;
  discoveredDistricts: DistrictId[];
  completedObjectives: string[];
  tutorialDismissed: boolean;
}> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function loadSavedAuth(): AuthProfile | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p?.participantCode && p?.manageToken) return p as AuthProfile;
    return null;
  } catch {
    return null;
  }
}

const DEFAULT_SETTINGS: UserSettings = {
  quality: QualityTier.Auto,
  cameraSensitivity: MOVEMENT.baseCameraSensitivity,
  reducedMotion:
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  showPerfHud: false,
  rotatedLandscapeFallback: false,
  audio: {
    muted: false,
    master: 0.72,
    ambience: 0.55,
    music: 0.36,
    sfx: 0.85,
  },
};

export function computeGameMode(state: GameState): GameMode {
  if (state === GameState.Boot || state === GameState.Loading || state === GameState.Error) {
    return GameMode.Loading;
  }
  if (state === GameState.Title) return GameMode.Opening;
  return GameMode.Playing;
}

export function resolvePanelTransition(
  currentGameState: GameState,
  targetPanel: SystemPanel,
): { allowed: boolean; nextGameState: GameState; nextPanel: SystemPanel } {
  if (
    targetPanel !== SystemPanel.None &&
    currentGameState !== GameState.Playing &&
    currentGameState !== GameState.Interacting &&
    currentGameState !== GameState.Paused
  ) {
    return { allowed: false, nextGameState: currentGameState, nextPanel: SystemPanel.None };
  }
  const nextGameState =
    targetPanel === SystemPanel.None
      ? GameState.Playing
      : targetPanel === SystemPanel.Pause
        ? GameState.Paused
        : GameState.Interacting;
  return { allowed: true, nextGameState, nextPanel: targetPanel };
}

type Listener = (state: UnviAppState) => void;

class UnviStateStore {
  public state: UnviAppState;
  private listeners = new Set<Listener>();

  constructor() {
    const saved = loadSavedPrefs();
    const completedSet = new Set(saved.completedObjectives || []);
    const settings: UserSettings = {
      ...DEFAULT_SETTINGS,
      ...(saved.settings || {}),
      audio: {
        ...DEFAULT_SETTINGS.audio,
        ...(saved.settings?.audio || {}),
      },
    };
    const auth = loadSavedAuth();
    if (auth) completedSet.add("register_or_signin");

    const initialInputMode =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window)
        ? "touch"
        : "desktop";

    this.state = {
      gameState: GameState.Boot,
      mode: GameMode.Loading,
      inputMode: initialInputMode,
      errorMessage: null,
      loadingProgress: 0,
      loadingMessage: "Preparing campus world…",
      activePanel: SystemPanel.None,
      memoryDetailReturnTo: SystemPanel.None,
      panelPayload: null,
      isSprinting: false,
      currentDistrict: "arrival_plaza",
      discoveredDistricts: saved.discoveredDistricts?.length
        ? saved.discoveredDistricts
        : ["arrival_plaza"],
      nearestInteractable: null,
      exhibitItems: [],
      activeExhibitIndex: 0,
      stats: { students: 0, staff: 0, total: 0, campuses: {} },
      auth,
      tutorialDismissed: Boolean(saved.tutorialDismissed),
      orientationBannerDismissed: false,
      objectives: INITIAL_OBJECTIVES.map((o) => ({
        ...o,
        completed: completedSet.has(o.id),
      })),
      settings,
      telemetry: {
        fps: 0,
        frameMs: 0,
        drawCalls: 0,
        triangles: 0,
        dpr: 1,
        devDpr: 1,
        bufW: 0,
        bufH: 0,
        cssW: 0,
        cssH: 0,
        adaptiveScale: 1,
        isSoftwareGl: false,
        playerX: 0,
        playerY: 0,
        playerZ: 28,
        playerSpeed: 0,
        playerYaw: 0,
        locomotion: LocomotionState.Idle,
        animClip: "idle",
        animTimeScale: 1,
        grounded: true,
        isSprinting: false,
        surface: "stone",
        district: "arrival_plaza",
      },
    };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    if (typeof document !== "undefined" && document.body) {
      document.body.dataset.state = this.state.gameState.toLowerCase();
      document.body.dataset.panel = this.state.activePanel;
    }
    for (const fn of this.listeners) fn(this.state);
  }

  private persist(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          settings: this.state.settings,
          discoveredDistricts: this.state.discoveredDistricts,
          completedObjectives: this.state.objectives
            .filter((o) => o.completed)
            .map((o) => o.id),
          tutorialDismissed: this.state.tutorialDismissed,
        }),
      );
    } catch {
      /* ignore quota */
    }
  }

  patch(partial: Partial<UnviAppState>): void {
    this.state = { ...this.state, ...partial };
    this.emit();
  }

  setGameState(next: GameState, errorMessage: string | null = null): void {
    const mode = computeGameMode(next);
    const clearPanel =
      next === GameState.Boot ||
      next === GameState.Loading ||
      next === GameState.Title ||
      next === GameState.Playing ||
      next === GameState.Transitioning ||
      next === GameState.Error;
    this.state = {
      ...this.state,
      gameState: next,
      mode,
      errorMessage: next === GameState.Error ? (errorMessage || "An unexpected error occurred.") : null,
      activePanel: clearPanel ? SystemPanel.None : this.state.activePanel,
      panelPayload: clearPanel ? null : this.state.panelPayload,
    };
    this.emit();
  }

  setPanel(panel: SystemPanel, payload: Record<string, unknown> | null = null): void {
    const tr = resolvePanelTransition(this.state.gameState, panel);
    if (!tr.allowed) return;
    this.state = {
      ...this.state,
      gameState: tr.nextGameState,
      activePanel: tr.nextPanel,
      panelPayload: tr.nextPanel === SystemPanel.None ? null : payload,
    };
    this.emit();
  }

  dismissOrientationBanner(): void {
    if (this.state.orientationBannerDismissed) return;
    this.state = { ...this.state, orientationBannerDismissed: true };
    this.emit();
  }

  setInputMode(inputMode: InputMode): void {
    if (this.state.inputMode === inputMode) return;
    this.state = { ...this.state, inputMode };
    this.emit();
  }

  setMemoryDetailReturnTo(panel: SystemPanel): void {
    this.state = { ...this.state, memoryDetailReturnTo: panel };
  }

  toggleSprint(): boolean {
    const next = !this.state.isSprinting;
    this.state = {
      ...this.state,
      isSprinting: next,
      telemetry: { ...this.state.telemetry, isSprinting: next },
    };
    this.emit();
    return next;
  }

  setSprinting(val: boolean): void {
    if (this.state.isSprinting === val) return;
    this.state = {
      ...this.state,
      isSprinting: val,
      telemetry: { ...this.state.telemetry, isSprinting: val },
    };
    this.emit();
  }

  markDistrictDiscovered(id: DistrictId): boolean {
    let added = false;
    let discovered = this.state.discoveredDistricts;
    if (!discovered.includes(id)) {
      discovered = [...discovered, id];
      added = true;
    }
    const objectives = this.state.objectives.map((o) => {
      if (o.id === "visit_wall" && id === "memory_wall") return { ...o, completed: true };
      if (o.id === "visit_museum" && id === "memory_museum") return { ...o, completed: true };
      if (o.id === "discover_districts") {
        const four = ["benz_circle", "ht_line", "novotel", "edupugallu"] as DistrictId[];
        if (four.every((d) => discovered.includes(d))) return { ...o, completed: true };
      }
      return o;
    });
    this.state = {
      ...this.state,
      currentDistrict: id,
      discoveredDistricts: discovered,
      objectives,
    };
    if (added) this.persist();
    this.emit();
    return added;
  }

  completeObjective(id: string): void {
    const objectives = this.state.objectives.map((o) =>
      o.id === id ? { ...o, completed: true } : o,
    );
    this.state = { ...this.state, objectives };
    this.persist();
    this.emit();
  }

  dismissTutorial(): void {
    this.state = { ...this.state, tutorialDismissed: true };
    this.persist();
    this.emit();
  }

  updateSettings(partial: Partial<UserSettings>): void {
    this.state = {
      ...this.state,
      settings: {
        ...this.state.settings,
        ...partial,
        audio: partial.audio
          ? { ...this.state.settings.audio, ...partial.audio }
          : this.state.settings.audio,
      },
    };
    this.persist();
    this.emit();
  }

  setAuth(auth: AuthProfile | null): void {
    this.state = { ...this.state, auth };
    try {
      if (auth) localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
      else localStorage.removeItem(AUTH_KEY);
    } catch {
      /* ignore */
    }
    if (auth) this.completeObjective("register_or_signin");
    else this.emit();
  }

  patchTelemetry(partial: Partial<UnviAppState["telemetry"]>): void {
    Object.assign(this.state.telemetry, partial);
  }
}

export const unviStore = new UnviStateStore();
