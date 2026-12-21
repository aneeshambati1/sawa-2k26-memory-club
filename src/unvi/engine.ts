/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Main Game Engine Coordinator:
   - Fixed-clamped THREE.Clock loop with software-WebGL afterDraw pacing
   - Responsive movement (~3.55 m/s walk, ~6.05 m/s run, smooth accel/decel,
     agile turning without snapping, crisp jump/gravity/landing)
   - Persistent Sprint TOGGLE (mobile RUN button & desktop Shift)
   - Real backend media loading for Grand Memory Wall + Museum Pavilion
   - Raycasting click/tap inspection on 3D Memory Wall frames
   - District discovery & objective tracking + live minimap canvas renderer
   ========================================================================== */

import * as THREE from "three";
import { DISTRICTS, DISTRICT_MAP, MOVEMENT, WORLD_POS } from "./constants";
import { unviStore } from "./state";
import { DistrictId, GalleryMediaItem, GameMode, GameState, QualityTier, SystemPanel } from "./types";
import { fetchApprovedMemoryItems, fetchPublicStats } from "./backend";
import { mergeGalleryItems, selectNearestInteractable } from "./interaction";
import { UnviTextureLibrary } from "./textures";
import { AtmosphereRig, createAtmosphere } from "./render/Atmosphere";
import { EngineRenderer } from "./render/EngineRenderer";
import { CampusWorld } from "./world/CampusWorld";
import { ProtagonistController } from "./world/Protagonist";
import { CameraRig } from "./world/CameraRig";
import { InputManager } from "./controls/InputManager";
import { SoundEngine } from "./audio/SoundEngine";

export class UnviGameEngine {
  public readonly renderer: EngineRenderer;
  public readonly textures: UnviTextureLibrary;
  public readonly atmosphere: AtmosphereRig;
  public readonly world: CampusWorld;
  public readonly protagonist: ProtagonistController;
  public readonly cameraRig = new CameraRig();
  public readonly audio = new SoundEngine();
  public readonly input: InputManager;

  private rafId = 0;
  private timerId = 0;
  private disposed = false;
  private lastFrameMs = 0;
  private elapsed = 0;

  // Player kinematic state
  private playerPos = new THREE.Vector3(WORLD_POS.spawn.x, WORLD_POS.spawn.y, WORLD_POS.spawn.z);
  private playerVel = new THREE.Vector3();
  private playerYaw: number = WORLD_POS.spawn.yaw; // faces -Z (straight at Memory Wall)
  private grounded = true;
  private coyoteTimer = 0;

  // Performance adaptive scaling
  private fpsSamples: number[] = [];
  private fpsClock = 0;
  private lowFpsStreak = 0;
  private adaptiveScale = 1.0;

  // Raycasting for intentional short-tap inspection on close Memory Wall frames only
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private tapStartX = 0;
  private tapStartY = 0;
  private tapStartMs = 0;
  private onDiscoveryCb?: (districtName: string, tagline: string) => void;
  private onInteractRequestCb?: () => void;
  private contextLostOverlayCb?: (lost: boolean) => void;

  // Throttled UI telemetry sync
  private telemetryTimer = 0;
  private lastInteractId: string | null = null;
  private lastDistrict: DistrictId = "arrival_plaza";
  private lastDiscoveryToastMs = 0;
  private transitionTimer = 0;
  private unsubStore: (() => void) | null = null;
  private targetTurnYaw: number | null = null;
  private lastWritePulseMs = 0;
  private notebookReturnTimer = 0;

  constructor(
    container: HTMLElement,
    callbacks: {
      onDiscovery?: (name: string, tagline: string) => void;
      onInteract?: () => void;
      onContextLost?: (lost: boolean) => void;
    } = {},
  ) {
    this.onDiscoveryCb = callbacks.onDiscovery;
    this.onInteractRequestCb = callbacks.onInteract;
    this.contextLostOverlayCb = callbacks.onContextLost;

    this.renderer = new EngineRenderer(container);
    this.textures = new UnviTextureLibrary(this.renderer.maxAnisotropy);
    this.atmosphere = createAtmosphere(this.renderer.sunDir);
    this.renderer.scene.add(this.atmosphere.skyMesh);
    this.renderer.scene.add(this.atmosphere.pollenPoints);

    this.world = new CampusWorld(this.textures, this.atmosphere, this.renderer.sunDir);
    this.world.build();
    this.renderer.scene.add(this.world.group);

    this.protagonist = new ProtagonistController(this.textures, () => {
      const surf = this.world.physics.surfaceAt(this.playerPos.x, this.playerPos.z);
      this.audio.playFootstep(surf, unviStore.state.isSprinting);
    });
    this.protagonist.root.position.copy(this.playerPos);
    this.protagonist.root.rotation.y = Math.PI; // model faces +Z local, so PI faces north (-Z) toward Memory Wall!
    this.renderer.scene.add(this.protagonist.root);

    this.input = new InputManager({
      onToggleSprint: () => {
        const on = unviStore.toggleSprint();
        this.audio.playUi("toggle");
        return on;
      },
      onJump: () => this.requestJump(),
      onInteract: () => this.onInteractRequestCb?.(),
      onTogglePause: () => {
        const gs = unviStore.state.gameState;
        if (gs === GameState.Interacting || gs === GameState.Paused) {
          unviStore.setPanel(SystemPanel.None);
          this.audio.playUi("panel_close");
        } else if (gs === GameState.Playing) {
          unviStore.setPanel(SystemPanel.Pause);
          this.audio.playUi("panel_open");
        }
      },
      onToggleMap: () => {
        const gs = unviStore.state.gameState;
        if (gs !== GameState.Playing && unviStore.state.activePanel !== SystemPanel.Map) return;
        const next =
          unviStore.state.activePanel === SystemPanel.Map ? SystemPanel.None : SystemPanel.Map;
        unviStore.setPanel(next);
        this.audio.playUi(next === SystemPanel.None ? "panel_close" : "panel_open");
      },
      onTogglePerfHud: () => {
        unviStore.updateSettings({ showPerfHud: !unviStore.state.settings.showPerfHud });
      },
      onCameraDelta: (dx, dy) => {
        if (unviStore.state.gameState !== GameState.Playing) return;
        this.cameraRig.addInput(dx, dy, unviStore.state.settings.cameraSensitivity);
      },
      onInputModeChange: (mode) => {
        unviStore.setInputMode(mode);
      },
    });
    this.input.attachKeyboard();
    this.unsubStore = unviStore.subscribe((s) => this.input.setEnabled(s.gameState === GameState.Playing));

    this.renderer.setContextHandlers(
      (e) => {
        e.preventDefault();
        this.input.resetAll();
        this.contextLostOverlayCb?.(true);
      },
      () => {
        this.contextLostOverlayCb?.(false);
        this.renderer.resize();
      },
    );

    window.addEventListener("resize", this.handleResize);
    window.addEventListener("orientationchange", this.handleOrientationChange);
    window.visualViewport?.addEventListener("resize", this.handleResize);
    const dom = this.renderer.renderer.domElement;
    dom.addEventListener("pointerdown", this.handleCanvasPointerDown);
    dom.addEventListener("pointerup", this.handleCanvasPointerUp);
  }

  async init(): Promise<void> {
    unviStore.setGameState(GameState.Loading);
    unviStore.patch({ loadingProgress: 20, loadingMessage: "Loading protagonist rig…" });
    this.renderer.applyQuality(unviStore.state.settings.quality, 1.0);
    this.audio.applySettings(unviStore.state.settings.audio);

    try {
      await this.protagonist.load();
    } catch (err) {
      unviStore.setGameState(
        GameState.Error,
        err instanceof Error ? err.message : "Could not load protagonist 3D model.",
      );
      throw err;
    }
    unviStore.patch({ loadingProgress: 58, loadingMessage: "Populating campus life & Memory Wall…" });

    // Load ambient rigged NPCs and real backend gallery media in parallel
    const [, statsRes, mediaRes] = await Promise.allSettled([
      this.world.loadAmbientNpcs(),
      fetchPublicStats(),
      fetchApprovedMemoryItems(),
    ]);

    if (statsRes.status === "fulfilled" && statsRes.value?.stats) {
      unviStore.patch({ stats: statsRes.value.stats });
    }
    if (mediaRes.status === "fulfilled") {
      unviStore.patch({ exhibitItems: mediaRes.value });
      this.world.applyGalleryMedia(mediaRes.value);
    }

    unviStore.patch({ loadingProgress: 92, loadingMessage: "Warming shaders…" });
    this.renderer.precompile();
    this.renderer.followShadows(this.playerPos);

    unviStore.patch({ loadingProgress: 100, loadingMessage: "Ready" });
    unviStore.setGameState(GameState.Title);

    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("autostart") === "1") {
      this.enterPlay();
    }

    this.lastFrameMs = performance.now();
    this.loop();
  }

  enterPlay(): void {
    if (unviStore.state.gameState !== GameState.Title) return;
    this.audio.unlock();
    this.audio.playUi("confirm");
    this.input.resetAll();
    unviStore.setGameState(GameState.Playing);
    this.input.setEnabled(true);
    this.forceResize();
  }

  async refreshMemoryWall(): Promise<void> {
    try {
      const [statsRes, mediaRes] = await Promise.allSettled([
        fetchPublicStats(),
        fetchApprovedMemoryItems(),
      ]);
      if (statsRes.status === "fulfilled" && statsRes.value?.stats) {
        unviStore.patch({ stats: statsRes.value.stats });
      }
      if (mediaRes.status === "fulfilled") {
        const merged = mergeGalleryItems(mediaRes.value, unviStore.state.exhibitItems);
        unviStore.patch({ exhibitItems: merged });
        this.world.applyGalleryMedia(merged);
      }
    } catch {
      /* ignore transient refresh error */
    }
  }

  appendGalleryItems(incoming: GalleryMediaItem[]): GalleryMediaItem[] {
    const merged = mergeGalleryItems(unviStore.state.exhibitItems, incoming);
    unviStore.patch({ exhibitItems: merged });
    this.world.applyGalleryMedia(merged);
    return merged;
  }

  beginNotebookInteraction(): void {
    if (this.notebookReturnTimer) {
      window.clearTimeout(this.notebookReturnTimer);
      this.notebookReturnTimer = 0;
    }
    const board = this.world.interactables.find((i) => i.kind === "registration_board");
    if (board) {
      this.targetTurnYaw = Math.atan2(-(board.position.x - this.playerPos.x), -(board.position.z - this.playerPos.z));
    }
    this.world.setBoardNotebookVisible(false);
    this.protagonist.startNotebookSequence();
  }

  notifyNotebookTyping(): void {
    const now = performance.now();
    if (now - this.lastWritePulseMs < 180) return;
    this.lastWritePulseMs = now;
    this.protagonist.pulseNotebookWrite(unviStore.state.settings.reducedMotion);
  }

  endNotebookInteraction(): void {
    this.targetTurnYaw = null;
    this.protagonist.endNotebookSequence();

    // Let the character finish closing and lowering the held notebook before
    // restoring the physical notebook on the registration board.
    if (this.notebookReturnTimer) window.clearTimeout(this.notebookReturnTimer);
    this.notebookReturnTimer = window.setTimeout(() => {
      this.notebookReturnTimer = 0;
      if (!this.disposed) this.world.setBoardNotebookVisible(true);
    }, 620);
  }

  triggerMemoryCardPlacement(): void {
    const kiosk = this.world.interactables.find((i) => i.kind === "add_memory_kiosk");
    if (kiosk) {
      const d = Math.hypot(kiosk.position.x - this.playerPos.x, kiosk.position.z - this.playerPos.z);
      if (d <= 7.5) {
        this.targetTurnYaw = Math.atan2(-(kiosk.position.x - this.playerPos.x), -(kiosk.position.z - this.playerPos.z));
      }
    }
    this.protagonist.triggerMemoryPlace();
  }

  applyQualityPreset(preset: QualityTier): void {
    this.adaptiveScale = 1.0;
    this.lowFpsStreak = 0;
    this.renderer.applyQuality(preset, 1.0);
  }

  setRotatedLandscapeFallback(active: boolean, logicalW: number, logicalH: number): void {
    this.input.rotatedLandscape = active;
    if (active) {
      this.renderer.setViewportOverride({ width: logicalW, height: logicalH });
    } else {
      this.renderer.setViewportOverride(null);
    }
  }

  teleportToDistrict(id: DistrictId): void {
    const def = DISTRICT_MAP[id];
    if (!def) return;
    unviStore.setGameState(GameState.Transitioning);
    this.input.resetAll();
    const gy = this.world.physics.groundHeightAt(def.spawn.x, def.spawn.z);
    this.playerPos.set(def.spawn.x, gy, def.spawn.z);
    this.playerVel.set(0, 0, 0);
    this.playerYaw = def.spawn.yaw;
    this.cameraRig.yaw = def.spawn.yaw;
    this.cameraRig.snap();
    this.grounded = true;
    this.protagonist.root.position.copy(this.playerPos);
    this.protagonist.root.rotation.y = this.playerYaw + Math.PI;
    this.renderer.followShadows(this.playerPos);
    this.lastDistrict = id;
    const added = unviStore.markDistrictDiscovered(id);
    window.clearTimeout(this.transitionTimer);
    this.transitionTimer = window.setTimeout(() => {
      if (!this.disposed && unviStore.state.gameState === GameState.Transitioning) {
        unviStore.setGameState(GameState.Playing);
        if (added) {
          this.lastDiscoveryToastMs = performance.now();
          this.onDiscoveryCb?.(def.name, def.tagline);
        }
      }
    }, 120);
    this.audio.playUi("confirm");
  }

  requestJump(): void {
    if (unviStore.state.gameState !== GameState.Playing) return;
    if (this.grounded || this.coyoteTimer > 0) {
      this.playerVel.y = MOVEMENT.jumpSpeed;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.audio.playUi("jump");
    }
  }

  triggerInteractAnim(): void {
    this.protagonist.triggerInteract();
  }

  forceResize(): void {
    this.renderer.resize();
  }

  private handleResize = (): void => {
    if (!unviStore.state.settings.rotatedLandscapeFallback) {
      this.renderer.resize();
    }
  };

  private handleOrientationChange = (): void => {
    this.handleResize();
    window.setTimeout(this.handleResize, 120);
    window.setTimeout(this.handleResize, 320);
  };

  private handleCanvasPointerDown = (e: PointerEvent): void => {
    this.tapStartX = e.clientX;
    this.tapStartY = e.clientY;
    this.tapStartMs = performance.now();
  };

  private handleCanvasPointerUp = (e: PointerEvent): void => {
    // STRICT accidental-popup guard: only a deliberate short tap (<8px drift, <320ms)
    // within close physical range (<= 9.5m) of a Memory Wall frame opens Memory Detail!
    if (unviStore.state.gameState !== GameState.Playing) return;
    const drift = Math.hypot(e.clientX - this.tapStartX, e.clientY - this.tapStartY);
    const heldMs = performance.now() - this.tapStartMs;
    if (drift > 8 || heldMs > 320) return;

    const rect = this.renderer.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.renderer.camera);
    const hits = this.raycaster.intersectObjects(this.world.frameMeshesForRaycast, false);
    if (hits.length > 0 && hits[0].distance <= 9.5) {
      const playerDist = hits[0].point.distanceTo(this.playerPos);
      if (playerDist > 9.5) return;
      const idx = Number(hits[0].object.userData?.exhibitIndex ?? 0);
      unviStore.patch({ activeExhibitIndex: idx, memoryDetailReturnTo: SystemPanel.None });
      this.triggerInteractAnim();
      this.audio.playUi("panel_open");
      unviStore.setPanel(SystemPanel.MemoryDetail);
    }
  };

  /* ================== MAIN PER-FRAME GAME LOOP ================== */
  private loop = (): void => {
    if (this.disposed) return;

    const nowMs = performance.now();
    const rawDt = Math.max(0.0001, (nowMs - (this.lastFrameMs || nowMs)) / 1000);
    this.lastFrameMs = nowMs;
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    const state = unviStore.state;
    const isPlaying = state.gameState === GameState.Playing;
    const panelOpen = state.gameState === GameState.Interacting || state.gameState === GameState.Paused;
    this.input.setEnabled(isPlaying);

    if (isPlaying) {
      this.targetTurnYaw = null;
      this.stepPhysics(dt, state.isSprinting);
    } else if (state.mode === GameMode.Opening) {
      this.protagonist.update(dt, this.elapsed, 0, 0, true, false, 0);
      this.cameraRig.updateOpening(this.renderer.camera, this.elapsed, dt);
    } else if (panelOpen || state.gameState === GameState.Transitioning) {
      // Gently turn toward active landmark/board if requested, zero movement drift
      this.playerVel.x = 0;
      this.playerVel.z = 0;
      if (this.targetTurnYaw !== null) {
        let diff = this.targetTurnYaw - this.playerYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) < 0.02) {
          this.playerYaw = this.targetTurnYaw;
          this.targetTurnYaw = null;
        } else {
          this.playerYaw += diff * (1 - Math.exp(-12 * dt));
        }
        this.protagonist.root.rotation.y = this.playerYaw + Math.PI;
      }
      this.protagonist.update(dt, this.elapsed, 0, 0, this.grounded, false, 0);
    }

    // Update world animations (fountain jets, waving banners, collision-aware ambient NPCs) & sky atmosphere
    this.atmosphere.update(this.elapsed);
    this.world.update(dt, this.elapsed, this.playerPos);

    if (state.mode === GameMode.Playing) {
      const hSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
      this.cameraRig.updateFollow(
        this.renderer.camera,
        this.playerPos,
        state.isSprinting,
        hSpeed,
        this.world.physics,
        dt,
        panelOpen,
      );
      this.scanInteractionsAndDistricts(panelOpen);
    }

    this.renderer.followShadows(this.playerPos);
    this.renderer.render();

    // Update adaptive quality & telemetry at low cadence
    this.updateTelemetry(rawDt, dt);

    if (this.renderer.isSoftwareGl) {
      this.renderer.afterDraw(this.loop, (id) => {
        this.timerId = id;
      });
    } else {
      this.rafId = requestAnimationFrame(this.loop);
    }
  };

  private stepPhysics(dt: number, sprintActive: boolean): void {
    const axes = this.input.getMovementAxes();
    const mag = Math.hypot(axes.x, axes.y);

    // Camera-relative horizontal desired direction (yaw=0 looks north -Z)
    const sinY = Math.sin(this.cameraRig.yaw);
    const cosY = Math.cos(this.cameraRig.yaw);
    const moveDirX = axes.x * cosY - axes.y * sinY;
    const moveDirZ = -axes.x * sinY - axes.y * cosY;

    const maxSpeed = sprintActive ? MOVEMENT.runSpeed : MOVEMENT.walkSpeed;
    const targetVx = moveDirX * maxSpeed * Math.min(1, mag);
    const targetVz = moveDirZ * maxSpeed * Math.min(1, mag);

    const hasInput = mag > 0.05;
    const rate = this.grounded
      ? hasInput ? MOVEMENT.accelGround : MOVEMENT.decelGround
      : hasInput ? MOVEMENT.accelAir : MOVEMENT.decelAir;

    const blend = 1 - Math.exp(-rate * dt);
    this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, targetVx, blend);
    this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, targetVz, blend);
    if (!hasInput && Math.hypot(this.playerVel.x, this.playerVel.z) < 0.06) {
      this.playerVel.x = 0;
      this.playerVel.z = 0;
    }

    // Smooth agile facing turn toward velocity (zero awkward snapping!)
    let turnRate = 0;
    const hSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (hSpeed > 0.18) {
      const targetYaw = Math.atan2(-this.playerVel.x, -this.playerVel.z);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const step = diff * (1 - Math.exp(-MOVEMENT.turnRate * dt));
      turnRate = step / Math.max(0.001, dt);
      this.playerYaw += step;
    }

    // Integrate horizontal + resolve sliding collisions
    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.z += this.playerVel.z * dt;
    this.world.physics.resolveHorizontal(this.playerPos, MOVEMENT.playerRadius);

    // Vertical gravity + coyote time + crisp ground snap
    if (this.grounded) this.coyoteTimer = 0.11;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    this.playerVel.y -= MOVEMENT.gravity * dt;
    this.playerPos.y += this.playerVel.y * dt;

    const groundY = this.world.physics.groundHeightAt(this.playerPos.x, this.playerPos.z);
    if (this.playerPos.y <= groundY) {
      this.playerPos.y = groundY;
      this.playerVel.y = 0;
      this.grounded = true;
    } else if (this.playerPos.y - groundY > 0.12) {
      this.grounded = false;
    }

    // Update protagonist model position & facing (GLB faces +Z locally, so +PI aligns forward to -Z!)
    this.protagonist.root.position.copy(this.playerPos);
    this.protagonist.root.rotation.y = this.playerYaw + Math.PI;

    // Grounded contact shadow fades slightly when jumping high
    const airGap = Math.max(0, this.playerPos.y - groundY);
    const shMat = this.protagonist.contactShadow.material as THREE.MeshBasicMaterial;
    this.protagonist.contactShadow.position.y = -airGap + 0.025;
    shMat.opacity = Math.max(0.14, 0.56 - airGap * 0.22);

    const animInfo = this.protagonist.update(
      dt,
      this.elapsed,
      hSpeed,
      this.playerVel.y,
      this.grounded,
      sprintActive,
      turnRate,
    );

    unviStore.patchTelemetry({
      playerX: this.playerPos.x,
      playerY: this.playerPos.y,
      playerZ: this.playerPos.z,
      playerSpeed: hSpeed,
      playerYaw: this.playerYaw,
      locomotion: animInfo.locomotion,
      animClip: animInfo.clip,
      animTimeScale: animInfo.timeScale,
      grounded: this.grounded,
      surface: this.world.physics.surfaceAt(this.playerPos.x, this.playerPos.z),
    });
  }

  private scanInteractionsAndDistricts(panelOpen: boolean): void {
    // Nearest interactable via shared pure rule (hidden immediately while panelOpen)
    const best = selectNearestInteractable(
      this.playerPos,
      this.playerYaw,
      this.world.interactables,
      panelOpen,
    );
    const nextId = best?.id || null;
    if (nextId !== this.lastInteractId) {
      this.lastInteractId = nextId;
      unviStore.patch({ nearestInteractable: best });
    }
    if (panelOpen) return;

    // Current district discovery
    let curDistrict: DistrictId = "arrival_plaza";
    let dBest = Infinity;
    for (const d of DISTRICTS) {
      const dist = Math.hypot(this.playerPos.x - d.center.x, this.playerPos.z - d.center.z);
      if (dist <= d.radius && dist < dBest) {
        curDistrict = d.id;
        dBest = dist;
      }
    }
    if (curDistrict !== this.lastDistrict) {
      this.lastDistrict = curDistrict;
      const isNew = unviStore.markDistrictDiscovered(curDistrict);
      const def = DISTRICT_MAP[curDistrict];
      const now = performance.now();
      if (isNew && def && unviStore.state.gameState === GameState.Playing && now - this.lastDiscoveryToastMs > 6000) {
        this.lastDiscoveryToastMs = now;
        this.audio.playUi("discover");
        this.onDiscoveryCb?.(def.name, def.tagline);
      }
      unviStore.patchTelemetry({ district: curDistrict });
    }
  }

  private updateTelemetry(rawDt: number, dt: number): void {
    if (rawDt > 0.001) {
      this.fpsSamples.push(1 / rawDt);
      if (this.fpsSamples.length > 24) this.fpsSamples.shift();
    }
    this.fpsClock += dt;
    this.telemetryTimer += dt;

    if (this.fpsClock >= 1.2) {
      this.fpsClock = 0;
      const avgFps =
        this.fpsSamples.length > 0
          ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
          : 60;
      if (!this.renderer.isSoftwareGl && unviStore.state.settings.quality === QualityTier.Auto) {
        if (avgFps < 26) {
          this.lowFpsStreak++;
          if (this.lowFpsStreak >= 3 && this.adaptiveScale > 0.85) {
            this.adaptiveScale = Math.max(0.85, this.adaptiveScale - 0.08);
            this.renderer.applyQuality(QualityTier.Auto, this.adaptiveScale);
            this.lowFpsStreak = 0;
          }
        } else {
          this.lowFpsStreak = 0;
        }
      }
    }

    if (this.telemetryTimer >= 0.25) {
      this.telemetryTimer = 0;
      const m = this.renderer.getMetrics();
      const fps =
        this.fpsSamples.length > 0
          ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
          : 0;
      unviStore.patchTelemetry({
        fps: Math.round(fps),
        frameMs: fps > 0 ? Math.round((1000 / fps) * 10) / 10 : 0,
        drawCalls: m.drawCalls,
        triangles: m.triangles,
        dpr: m.dpr,
        devDpr: m.devDpr,
        bufW: m.bufW,
        bufH: m.bufH,
        cssW: m.cssW,
        cssH: m.cssH,
        adaptiveScale: this.adaptiveScale,
        isSoftwareGl: this.renderer.isSoftwareGl,
      });
    }
  }

  /* ================== WORLD-ACCURATE MAP RENDERER ================== */
  renderMap(canvas: HTMLCanvasElement, detailed = false): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;

    ctx.fillStyle = "#1b1215";
    ctx.fillRect(0, 0, W, H);

    // Subtle champagne architectural grid
    ctx.strokeStyle = "rgba(214,186,138,0.08)";
    ctx.lineWidth = 1;
    const step = detailed ? 32 : 24;
    for (let x = 0; x < W; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    const scale = detailed ? Math.min(W, H) / 128 : Math.min(W, H) / 138;
    const cx = W * 0.5;
    const cy = H * 0.52;
    const toX = (wx: number) => cx + wx * scale;
    const toY = (wz: number) => cy + wz * scale;

    // Roads
    ctx.strokeStyle = "rgba(235,224,206,0.22)";
    ctx.lineWidth = detailed ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(toX(0), toY(38));
    ctx.lineTo(toX(0), toY(-30));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(toX(-46), toY(2));
    ctx.lineTo(toX(46), toY(2));
    ctx.stroke();

    // Districts & Memory Wall landmark
    for (const d of DISTRICTS) {
      const mx = toX(d.center.x);
      const my = toY(d.center.z);
      const discovered = unviStore.state.discoveredDistricts.includes(d.id);
      ctx.fillStyle = d.id === "memory_wall" ? "#c98c98" : discovered ? d.colorHex : "rgba(180,140,146,0.35)";
      ctx.beginPath();
      ctx.arc(mx, my, d.id === "memory_wall" ? (detailed ? 9 : 6) : detailed ? 6.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();

      if (d.id === "memory_wall") {
        ctx.strokeStyle = "#f6efe4";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (detailed) {
        ctx.fillStyle = "#f6efe4";
        ctx.font = "500 11px 'DM Sans', sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(d.mapLabel, mx, my - 11);
      }
    }

    // Player directional chevron
    const px = toX(this.playerPos.x);
    const py = toY(this.playerPos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-this.playerYaw);
    ctx.fillStyle = "#f6efe4";
    ctx.strokeStyle = "#5c1f2e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, detailed ? -8 : -6);
    ctx.lineTo(detailed ? 5.5 : 4.5, detailed ? 6 : 4.5);
    ctx.lineTo(0, detailed ? 3 : 2);
    ctx.lineTo(detailed ? -5.5 : -4.5, detailed ? 6 : 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.timerId);
    window.clearTimeout(this.transitionTimer);
    window.clearTimeout(this.notebookReturnTimer);
    this.notebookReturnTimer = 0;
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("orientationchange", this.handleOrientationChange);
    window.visualViewport?.removeEventListener("resize", this.handleResize);
    const dom = this.renderer.renderer.domElement;
    dom.removeEventListener("pointerdown", this.handleCanvasPointerDown);
    dom.removeEventListener("pointerup", this.handleCanvasPointerUp);
    this.unsubStore?.();
    this.unsubStore = null;
    this.input.dispose();
    this.audio.dispose();
    this.protagonist.dispose();
    this.world.dispose();
    this.atmosphere.dispose();
    this.textures.dispose();
    this.renderer.dispose();
  }
}
