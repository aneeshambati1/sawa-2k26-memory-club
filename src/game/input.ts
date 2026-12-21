/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Central Input Manager (Desktop Keyboard/Mouse + Landscape Touch Controls).
   Guarantees sprint NEVER gets stuck on blur, pointercancel, or release.
   ========================================================================== */

export interface InputSnapshot {
  moveX: number; // -1 left, +1 right
  moveZ: number; // -1 forward, +1 back
  sprint: boolean;
  jumpPressed: boolean;
  interactPressed: boolean;
  camDeltaX: number;
  camDeltaY: number;
}

export class InputManager {
  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprintActive = false;
  private pendingJump = false;
  private pendingInteract = false;
  private camDeltaX = 0;
  private camDeltaY = 0;

  private dragPointerId: number | null = null;
  private lastDragX = 0;
  private lastDragY = 0;
  private canvasEl: HTMLElement | null = null;

  public onToggleMap: (() => void) | null = null;
  public onEscape: (() => void) | null = null;
  public onToggleDebug: (() => void) | null = null;
  public onInteractKey: (() => void) | null = null;
  public onFirstGesture: (() => void) | null = null;

  private enabled = true;
  private gestureFired = false;

  attach(canvas: HTMLElement): void {
    this.canvasEl = canvas;
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.resetHeldInputs);
    document.addEventListener("visibilitychange", this.handleVisibility);

    canvas.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerUp);
    canvas.addEventListener("mousemove", this.handlePointerLockMove);
  }

  detach(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.resetHeldInputs);
    document.removeEventListener("visibilitychange", this.handleVisibility);

    if (this.canvasEl) {
      this.canvasEl.removeEventListener("pointerdown", this.handlePointerDown);
      this.canvasEl.removeEventListener("mousemove", this.handlePointerLockMove);
    }
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handlePointerUp);
  }

  setMovementEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.resetHeldInputs();
    }
  }

  resetHeldInputs = (): void => {
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchSprintActive = false;
    this.pendingJump = false;
    this.pendingInteract = false;
    this.dragPointerId = null;
  };

  setTouchJoystick(x: number, z: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveZ = Math.max(-1, Math.min(1, z));
  }

  setTouchSprint(active: boolean): void {
    this.touchSprintActive = active;
  }

  triggerJump(): void {
    if (this.enabled) {
      this.fireGesture();
      this.pendingJump = true;
    }
  }

  triggerInteract(): void {
    this.fireGesture();
    this.pendingInteract = true;
    this.onInteractKey?.();
  }

  addCameraDrag(dx: number, dy: number): void {
    this.camDeltaX += dx;
    this.camDeltaY += dy;
  }

  consume(): InputSnapshot {
    let moveX = this.touchMoveX;
    let moveZ = this.touchMoveZ;
    if (this.enabled) {
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) moveX -= 1;
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) moveX += 1;
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) moveZ -= 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) moveZ += 1;
    } else {
      moveX = 0;
      moveZ = 0;
    }

    const mag = Math.hypot(moveX, moveZ);
    if (mag > 1) {
      moveX /= mag;
      moveZ /= mag;
    }

    const kbSprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
    const sprint = this.enabled && (kbSprint || this.touchSprintActive);
    const jumpPressed = this.enabled && this.pendingJump;
    const interactPressed = this.pendingInteract;

    const out: InputSnapshot = {
      moveX,
      moveZ,
      sprint,
      jumpPressed,
      interactPressed,
      camDeltaX: this.camDeltaX,
      camDeltaY: this.camDeltaY,
    };

    this.pendingJump = false;
    this.pendingInteract = false;
    this.camDeltaX = 0;
    this.camDeltaY = 0;
    return out;
  }

  private fireGesture(): void {
    if (!this.gestureFired) {
      this.gestureFired = true;
      this.onFirstGesture?.();
    }
  }

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  private handleVisibility = (): void => {
    if (document.hidden) this.resetHeldInputs();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.fireGesture();
    if (e.code === "F3") {
      e.preventDefault();
      this.onToggleDebug?.();
      return;
    }
    if (e.code === "Escape") {
      this.onEscape?.();
      return;
    }
    if (this.isTypingTarget(e.target)) return;

    if (e.code === "KeyM" && !e.repeat) {
      this.onToggleMap?.();
      return;
    }
    if (e.code === "KeyE" && !e.repeat) {
      this.pendingInteract = true;
      this.onInteractKey?.();
      return;
    }
    if (e.code === "Space" && !e.repeat) {
      e.preventDefault();
      if (this.enabled) this.pendingJump = true;
      return;
    }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.fireGesture();
    if (e.target !== this.canvasEl) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!this.enabled) return;
    this.dragPointerId = e.pointerId;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.dragPointerId !== e.pointerId) return;
    if (!this.enabled) {
      this.dragPointerId = null;
      return;
    }
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.camDeltaX += dx;
    this.camDeltaY += dy;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.dragPointerId === e.pointerId) {
      this.dragPointerId = null;
    }
  };

  private handlePointerLockMove = (e: MouseEvent): void => {
    if (document.pointerLockElement === this.canvasEl && this.enabled) {
      this.camDeltaX += e.movementX;
      this.camDeltaY += e.movementY;
    }
  };
}
