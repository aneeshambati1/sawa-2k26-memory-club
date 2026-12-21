/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Central Game State Manager.
   Preserves player world position, rotation, and camera state across UI
   overlays, exhibit inspections, and Campus <-> Museum level transitions.
   ========================================================================== */

import {
  AnimState,
  AuthSession,
  GameLevel,
  GameStateSnapshot,
  QualityPreset,
  SavedTransform,
  UIFocus,
  UserSettings,
  WORLD_COORDS,
} from "./types";

const SETTINGS_KEY = "unvi_game_settings_v2";
const SESSION_KEY = "unvi_memory_session_v1";
const VISITOR_KEY = "unvi_visitor_key_v1";

function loadSettings(): UserSettings {
  const prefersReduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const defaults: UserSettings = {
    quality: QualityPreset.Auto,
    cameraSensitivity: 1.0,
    reducedMotion: Boolean(prefersReduced),
    showDebug: false,
    showControlsHint: true,
    hasSeenIntro: false,
    hasSeenTutorial: false,
    audio: {
      master: 0.72,
      music: 0.35,
      environment: 0.55,
      ui: 0.65,
      muted: false,
    },
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      ...defaults,
      ...parsed,
      audio: { ...defaults.audio, ...(parsed.audio || {}) },
    };
  } catch {
    return defaults;
  }
}

export function loadAuthSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.participantCode && parsed?.manageToken) return parsed as AuthSession;
  } catch {
    /* ignore */
  }
  return null;
}

export function saveAuthSession(session: AuthSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
      return;
    }
    const serialized = JSON.stringify(session);
    sessionStorage.setItem(SESSION_KEY, serialized);
    localStorage.setItem(SESSION_KEY, serialized);
  } catch {
    /* ignore */
  }
}

export function getVisitorKey(): string {
  try {
    let key = localStorage.getItem(VISITOR_KEY);
    if (!key) {
      key = "v_" + Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(VISITOR_KEY, key);
    }
    return key;
  } catch {
    return "v_ephemeral_browser";
  }
}

type Listener = (snapshot: GameStateSnapshot) => void;

class GameStateManager {
  public state: GameStateSnapshot;
  private listeners = new Set<Listener>();
  private notifyQueued = false;

  constructor() {
    this.state = {
      level: GameLevel.Campus,
      playerPos: { x: WORLD_COORDS.spawn.x, y: WORLD_COORDS.spawn.y, z: WORLD_COORDS.spawn.z },
      playerYaw: WORLD_COORDS.spawn.yaw,
      playerVel: { x: 0, y: 0, z: 0 },
      grounded: true,
      sprinting: false,
      animState: AnimState.WakeUp,
      interactionTarget: null,
      isInteracting: false,
      uiFocus: UIFocus.Cinematic,
      activeExhibitIndex: 0,
      exhibitItems: [],
      auth: loadAuthSession(),
      savedCampusTransform: null,
      camYaw: WORLD_COORDS.spawn.yaw,
      camPitch: 0.24,
      loadingProgress: 0,
      loadingLabel: "Preparing the campus…",
      paused: false,
      locationLabel: "Arrival Terrace",
      settings: loadSettings(),
      telemetry: {
        x: WORLD_COORDS.spawn.x,
        y: WORLD_COORDS.spawn.y,
        z: WORLD_COORDS.spawn.z,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        sprinting: false,
        animState: AnimState.WakeUp,
        surface: "stone",
        contacts: 0,
        fps: 60,
        stepMs: 0,
        renderMs: 0,
        drawCalls: 0,
        triangles: 0,
        dpr: 1,
        devDpr: 1,
        bufW: 0,
        bufH: 0,
        cssW: 0,
        cssH: 0,
        animClip: "loading",
        animTimeScale: 1,
        colliders: 0,
      },
      stats: { students: 0, staff: 0, total: 0, campuses: {} },
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  emit(): void {
    if (this.notifyQueued) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      for (const listener of this.listeners) {
        listener(this.state);
      }
    });
  }

  patch(partial: Partial<GameStateSnapshot>): void {
    Object.assign(this.state, partial);
    this.emit();
  }

  updateSettings(partial: Partial<UserSettings>): void {
    this.state.settings = {
      ...this.state.settings,
      ...partial,
      audio: {
        ...this.state.settings.audio,
        ...(partial.audio || {}),
      },
    };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.state.settings));
    } catch {
      /* ignore */
    }
    this.emit();
  }

  setAuth(session: AuthSession | null): void {
    this.state.auth = session;
    saveAuthSession(session);
    this.emit();
  }

  setUIFocus(focus: UIFocus): void {
    this.state.uiFocus = focus;
    this.state.paused = focus === UIFocus.Pause;
    this.state.isInteracting =
      focus === UIFocus.Board ||
      focus === UIFocus.Exhibit ||
      focus === UIFocus.Upload ||
      focus === UIFocus.MyMemories;
    this.emit();
  }

  saveCampusTransform(transform: SavedTransform): void {
    this.state.savedCampusTransform = { ...transform };
  }

  canMovePlayer(): boolean {
    return (
      this.state.uiFocus === UIFocus.None &&
      !this.state.paused
    );
  }
}

export const gameState = new GameStateManager();
