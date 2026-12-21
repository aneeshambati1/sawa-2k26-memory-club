/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Rock-solid Multi-Touch & Desktop Input Manager:
   - Strictly isolated pointerId channels: joystick drag NEVER interferes
     with camera look or action buttons, and vice versa.
   - Persistent Sprint TOGGLE (both mobile RUN/WALK button and desktop Shift).
     Releasing screen or pointercancel NEVER resets sprint mode.
   - Optional rotated-touch coordinate transform when CSS-rotated landscape
     fallback is active on portrait-reported viewports!
   ========================================================================== */

export interface InputCallbacks {
  onToggleSprint: () => void;
  onJump: () => void;
  onInteract: () => void;
  onTogglePause: () => void;
  onToggleMap: () => void;
  onTogglePerfHud: () => void;
  onCameraDelta: (dx: number, dy: number) => void;
  onInputModeChange?: (mode: "touch" | "desktop") => void;
}

export function transformRotatedDelta(
  dx: number,
  dy: number,
  rotatedLandscape: boolean,
): [number, number] {
  if (!rotatedLandscape) return [dx, dy];
  // When game root is rotated +90deg clockwise (portrait phone forced landscape):
  // screen right (+dx) = logical down (+y), screen down (+dy) = logical left (-x)
  return [dy, -dx];
}

export function combineAndNormalizeAxes(
  moveX: number,
  moveY: number,
  keys: ReadonlySet<string>,
): { x: number; y: number } {
  let kx = 0;
  let ky = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) ky += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) ky -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) kx += 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) kx -= 1;

  const x = Math.abs(moveX) > Math.abs(kx) ? moveX : kx;
  const y = Math.abs(moveY) > Math.abs(ky) ? moveY : ky;
  const len = Math.hypot(x, y);
  if (len > 1) return { x: x / len, y: y / len };
  return { x, y };
}

export class InputManager {
  public moveX = 0; // -1..1 screen right
  public moveY = 0; // -1..1 screen forward (up on stick = +1)
  public rotatedLandscape = false;

  private keys = new Set<string>();
  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyRadius = 46;
  private joyKnobEl: HTMLElement | null = null;

  private camPointerId: number | null = null;
  private camLastX = 0;
  private camLastY = 0;

  private joyZoneEl: HTMLElement | null = null;
  private camZoneEl: HTMLElement | null = null;
  private callbacks: InputCallbacks;
  private enabled = false;
  private shiftHeldGuard = false;

  constructor(callbacks: InputCallbacks) {
    this.callbacks = callbacks;
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    if (!on) this.resetAll();
  }

  resetAll(): void {
    this.keys.clear();
    this.shiftHeldGuard = false;
    this.resetJoystick();
    this.camPointerId = null;
  }

  attachKeyboard(): void {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  attachTouchZones(joyZone: HTMLElement, joyKnob: HTMLElement, camZone: HTMLElement): void {
    this.detachTouchZones();
    this.joyZoneEl = joyZone;
    this.joyKnobEl = joyKnob;
    this.camZoneEl = camZone;

    joyZone.addEventListener("pointerdown", this.onJoyDown, { passive: false });
    joyZone.addEventListener("pointermove", this.onJoyMove, { passive: false });
    joyZone.addEventListener("pointerup", this.onJoyUp);
    joyZone.addEventListener("pointercancel", this.onJoyUp);
    joyZone.addEventListener("lostpointercapture", this.onJoyUp);

    camZone.addEventListener("pointerdown", this.onCamDown, { passive: false });
    camZone.addEventListener("pointermove", this.onCamMove, { passive: false });
    camZone.addEventListener("pointerup", this.onCamUp);
    camZone.addEventListener("pointercancel", this.onCamUp);
    camZone.addEventListener("lostpointercapture", this.onCamUp);
  }

  private detachTouchZones(): void {
    if (this.joyZoneEl) {
      this.joyZoneEl.removeEventListener("pointerdown", this.onJoyDown);
      this.joyZoneEl.removeEventListener("pointermove", this.onJoyMove);
      this.joyZoneEl.removeEventListener("pointerup", this.onJoyUp);
      this.joyZoneEl.removeEventListener("pointercancel", this.onJoyUp);
      this.joyZoneEl.removeEventListener("lostpointercapture", this.onJoyUp);
    }
    if (this.camZoneEl) {
      this.camZoneEl.removeEventListener("pointerdown", this.onCamDown);
      this.camZoneEl.removeEventListener("pointermove", this.onCamMove);
      this.camZoneEl.removeEventListener("pointerup", this.onCamUp);
      this.camZoneEl.removeEventListener("pointercancel", this.onCamUp);
      this.camZoneEl.removeEventListener("lostpointercapture", this.onCamUp);
    }
  }

  private transformDelta(dx: number, dy: number): [number, number] {
    return transformRotatedDelta(dx, dy, this.rotatedLandscape);
  }

  private onJoyDown = (e: PointerEvent): void => {
    this.callbacks.onInputModeChange?.(e.pointerType === "mouse" ? "desktop" : "touch");
    if (!this.enabled || this.joyPointerId !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    this.joyPointerId = e.pointerId;
    try { this.joyZoneEl?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const rect = this.joyZoneEl!.getBoundingClientRect();
    this.joyOriginX = rect.left + rect.width * 0.5;
    this.joyOriginY = rect.top + rect.height * 0.5;
    this.joyRadius = Math.max(36, Math.min(rect.width, rect.height) * 0.36);
    this.updateJoystickFromEvent(e);
  };

  private onJoyMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return;
    e.preventDefault();
    e.stopPropagation();
    this.updateJoystickFromEvent(e);
  };

  private onJoyUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return;
    this.resetJoystick();
  };

  private updateJoystickFromEvent(e: PointerEvent): void {
    const rawDx = e.clientX - this.joyOriginX;
    const rawDy = e.clientY - this.joyOriginY;
    const [dx, dy] = this.transformDelta(rawDx, rawDy);
    const len = Math.hypot(dx, dy);
    const clamped = Math.min(len, this.joyRadius);
    const nx = len > 0.001 ? (dx / len) * (clamped / this.joyRadius) : 0;
    const ny = len > 0.001 ? (dy / len) * (clamped / this.joyRadius) : 0;

    // Deadzone 0.08
    this.moveX = Math.abs(nx) < 0.08 ? 0 : nx;
    this.moveY = Math.abs(ny) < 0.08 ? 0 : -ny; // up on stick = forward (+1)

    if (this.joyKnobEl) {
      const kx = nx * this.joyRadius * 0.85;
      const ky = ny * this.joyRadius * 0.85;
      this.joyKnobEl.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
    }
  }

  private resetJoystick(): void {
    this.joyPointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    if (this.joyKnobEl) this.joyKnobEl.style.transform = "translate(0px, 0px)";
  }

  private onCamDown = (e: PointerEvent): void => {
    this.callbacks.onInputModeChange?.(e.pointerType === "mouse" ? "desktop" : "touch");
    if (!this.enabled || this.camPointerId !== null) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.button === 2) return;
    // Ignore taps targeting actual buttons/links/inputs anywhere in the HUD
    if ((e.target as HTMLElement)?.closest("button, a, input, select, textarea, .us-panel, .us-joy-zone")) return;
    e.preventDefault();
    this.camPointerId = e.pointerId;
    try { this.camZoneEl?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this.camLastX = e.clientX;
    this.camLastY = e.clientY;
  };

  private onCamMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.camPointerId) return;
    e.preventDefault();
    const rawDx = e.clientX - this.camLastX;
    const rawDy = e.clientY - this.camLastY;
    this.camLastX = e.clientX;
    this.camLastY = e.clientY;
    const [dx, dy] = this.transformDelta(rawDx, rawDy);
    this.callbacks.onCameraDelta(dx, dy);
  };

  private onCamUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.camPointerId) return;
    this.camPointerId = null;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    this.callbacks.onInputModeChange?.("desktop");
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.code === "F3") {
      e.preventDefault();
      this.callbacks.onTogglePerfHud();
      return;
    }
    if (e.code === "Escape") {
      e.preventDefault();
      this.callbacks.onTogglePause();
      return;
    }
    if (!this.enabled) return;

    // Persistent Sprint TOGGLE on Shift tap (NOT hold-only!)
    if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && !e.repeat && !this.shiftHeldGuard) {
      this.shiftHeldGuard = true;
      this.callbacks.onToggleSprint();
      return;
    }
    if (e.code === "Space" && !e.repeat) {
      e.preventDefault();
      this.callbacks.onJump();
      return;
    }
    if (e.code === "KeyE" && !e.repeat) {
      e.preventDefault();
      this.callbacks.onInteract();
      return;
    }
    if (e.code === "KeyM" && !e.repeat) {
      e.preventDefault();
      this.callbacks.onToggleMap();
      return;
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      this.shiftHeldGuard = false;
    }
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.resetAll();
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) this.resetAll();
  };

  /** Combines analogue joystick + WASD/arrow keys into normalized input vector */
  getMovementAxes(): { x: number; y: number } {
    return combineAndNormalizeAxes(this.moveX, this.moveY, this.keys);
  }

  dispose(): void {
    this.detachTouchZones();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }
}
