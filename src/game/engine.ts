/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Master Three.js WebGL Game Engine.
   Orchestrates:
     - Modular HiDPI WebGL2 rendering pipeline (GameRenderer, SceneManager,
       LightingManager, ShadowManager, MaterialManager, RenderPipeline,
       PerformanceManager, AnimationManager)
     - Real Mixamo-rigged GLTF student character (/models/student.glb) with
       THREE.AnimationMixer cross-fade state machine & stride-matched speeds
     - 60Hz deterministic physics with coyote time & jump buffering
     - visualViewport-aware multi-stage resize/orientation sync
     - Measured drawing-buffer & animation telemetry exposed to F3 debug HUD
   ========================================================================== */

import * as THREE from "three";
import { fetchAllMuseumExhibits, fetchPublicStats } from "./api";
import { AudioManager } from "./audio";
import { ThirdPersonCamera } from "./camera";
import { buildCampusLevel, BuiltCampusLevel } from "./campus";
import { PlayerCharacter } from "./character";
import { InputManager } from "./input";
import { buildMuseumLevel, BuiltMuseumLevel } from "./museum";
import { PhysicsWorld } from "./physics";
import {
  AnimationManager,
  GameRenderer,
  LightingManager,
  MaterialManager,
  PerformanceManager,
  RenderPipeline,
  SceneManager,
  ShadowManager,
} from "./render";
import { gameState } from "./state";
import { TextureLibrary } from "./textures";
import {
  CAMPUS_LANDMARKS,
  GameLevel,
  InteractionTarget,
  MUSEUM_ROOMS,
  QualityPreset,
  UIFocus,
  WORLD_COORDS,
} from "./types";

const _moveFwd = new THREE.Vector3();
const _moveRight = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _boardCamPos = new THREE.Vector3();
const _boardCamLook = new THREE.Vector3();

const COYOTE_TIME = 0.12;
const JUMP_BUFFER_TIME = 0.12;

// Calibrated to student.glb Mixamo walk (1.43 m/s) & run (3.00 m/s) stride lengths
const WALK_SPEED = 2.35; // brisk natural campus walk (~1.64x clip)
const RUN_SPEED = 4.75; // athletic natural run (~1.58x clip)

export class GameEngine {
  private container: HTMLElement;
  private gameRenderer!: GameRenderer;
  private sceneManager!: SceneManager;
  private lighting!: LightingManager;
  private shadows!: ShadowManager;
  private materials = new MaterialManager();
  private pipeline!: RenderPipeline;
  private perf = new PerformanceManager();
  private animMgr = new AnimationManager();
  private camera!: THREE.PerspectiveCamera;
  private textures!: TextureLibrary;
  private physics = new PhysicsWorld();
  private character!: PlayerCharacter;
  private camCtrl = new ThirdPersonCamera();
  public input = new InputManager();
  public audio = new AudioManager();

  private campusLevel: BuiltCampusLevel | null = null;
  private museumLevel: BuiltMuseumLevel | null = null;
  private playerPos = new THREE.Vector3(WORLD_COORDS.spawn.x, WORLD_COORDS.spawn.y, WORLD_COORDS.spawn.z);
  private playerVel = new THREE.Vector3();
  private playerYaw = WORLD_COORDS.spawn.yaw;
  private desiredFaceYaw: number | null = null;
  private prevYaw = WORLD_COORDS.spawn.yaw;
  private grounded = true;
  private wasGrounded = true;
  private sprinting = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;

  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private lastUiSync = 0;
  private currentDpr = 1;
  private switchingLevel = false;

  public onInteract: ((target: InteractionTarget) => void) | null = null;
  public onTransitionBanner: ((visible: boolean, label: string) => void) | null = null;
  public onReady: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  async init(): Promise<void> {
    gameState.patch({ loadingProgress: 10, loadingLabel: "Initializing HiDPI WebGL2 renderer…" });

    this.gameRenderer = new GameRenderer(this.container);
    this.gameRenderer.setContextHandlers(this.handleContextLost, this.handleContextRestored);

    const { width, height } = this.gameRenderer.getSize();
    const initialFov = width < height ? 68 : 54;
    this.camera = new THREE.PerspectiveCamera(initialFov, width / Math.max(1, height), 0.2, 460);

    this.sceneManager = new SceneManager(this.gameRenderer.renderer);
    this.lighting = new LightingManager(this.sceneManager.scene, this.gameRenderer.isSoftwareGl);
    this.shadows = new ShadowManager(this.lighting.sunLight, this.lighting.sunDirection);
    this.pipeline = new RenderPipeline(
      this.gameRenderer,
      this.sceneManager,
      this.lighting,
      this.shadows,
      this.camera,
    );

    gameState.patch({ loadingProgress: 28, loadingLabel: "Synthesizing 1024px PBR materials…" });
    this.textures = new TextureLibrary(this.gameRenderer.maxAnisotropy);

    // Load real Mixamo-rigged PBR human character GLB (no fake primitive mannequin!)
    gameState.patch({ loadingProgress: 44, loadingLabel: "Loading rigged student character…" });
    this.character = new PlayerCharacter(this.textures.contactShadow());
    this.character.onFootstep = (sprinting) => {
      this.audio.playFootstep(this.physics.lastSurface, sprinting);
    };
    await this.character.load(this.gameRenderer.maxAnisotropy, (p) => {
      gameState.patch({
        loadingProgress: Math.round(44 + p * 26),
        loadingLabel: `Loading rigged student character… ${Math.round(p * 100)}%`,
      });
    });
    this.sceneManager.addPersistent(this.character.group);

    // Load Campus level first (Museum is lazily loaded on entry)
    gameState.patch({ loadingProgress: 78, loadingLabel: "Constructing UNVI heritage campus…" });
    await this.loadCampusWorld();

    // Wire inputs
    this.input.attach(this.gameRenderer.domElement);
    this.input.onFirstGesture = () => {
      this.audio.unlock();
      this.audio.applySettings(gameState.state.settings.audio);
    };
    this.input.onToggleDebug = () => {
      this.setDebugVisible(!gameState.state.settings.showDebug);
    };
    this.input.onInteractKey = () => {
      if (gameState.state.uiFocus !== UIFocus.None) return;
      const target = gameState.state.interactionTarget;
      if (target) {
        this.faceTarget(target);
        this.audio.playUi("click");
        this.onInteract?.(target);
      }
    };

    window.addEventListener("resize", this.handleResize);
    window.addEventListener("orientationchange", this.handleOrientationChange);
    window.visualViewport?.addEventListener("resize", this.handleResize);

    // Register active level animations
    this.animMgr.register("level_tick", (elapsed, dt) => {
      if (this.campusLevel) {
        this.campusLevel.update(elapsed, dt, gameState.state.uiFocus === UIFocus.Board);
      }
      if (this.museumLevel) {
        this.museumLevel.update(elapsed, dt);
      }
    });

    // Apply initial crisp HiDPI quality & pre-compile shaders on hardware GPU
    this.currentDpr = this.pipeline.applyQuality(gameState.state.settings.quality, this.perf.adaptiveScale);
    this.gameRenderer.precompile(this.sceneManager.scene, this.camera);

    // Fetch live public stats from backend asynchronously
    fetchPublicStats()
      .then((res) => {
        if (res.stats) gameState.patch({ stats: res.stats });
      })
      .catch(() => {});

    // Boot onto live animated 3D Title Screen so Enter Campus user gesture unlocks fullscreen & landscape
    this.character.triggerWakeUp(true);
    this.camCtrl.startOpeningCinematic(true);
    this.camCtrl.updateTitleOrbit(this.camera, 0, this.playerPos, 0.016);
    gameState.setUIFocus(UIFocus.Title);

    gameState.patch({ loadingProgress: 100, loadingLabel: "Welcome to UNVI 2K26" });
    this.onReady?.();

    this.lastTime = performance.now();
    this.tick();
  }

  /** Exposed for UI resize sync immediately after fullscreen / orientation lock settles */
  forceResize(): void {
    this.handleResize();
  }

  /** Exposed for telemetry / runtime verification */
  getResolutionInfo(): { cssW: number; cssH: number; bufW: number; bufH: number; dpr: number; devDpr: number } {
    const css = this.gameRenderer.getSize();
    const buf = this.gameRenderer.getDrawingBufferSize();
    return {
      cssW: css.width,
      cssH: css.height,
      bufW: buf.width,
      bufH: buf.height,
      dpr: this.currentDpr,
      devDpr: window.devicePixelRatio || 1,
    };
  }

  /** Called by the Play / Enter Campus button user gesture */
  startPlay(skipIntro = false): void {
    this.audio.unlock();
    this.audio.applySettings(gameState.state.settings.audio);
    this.audio.playUi("click");
    this.handleResize();

    const shouldSkip = skipIntro || gameState.state.settings.hasSeenIntro || gameState.state.settings.reducedMotion;
    if (shouldSkip) {
      this.camCtrl.startOpeningCinematic(true);
      this.camCtrl.snapBehindPlayer(this.playerPos, WORLD_COORDS.spawn.yaw, 0.22);
      this.character.triggerWakeUp(true);
      gameState.updateSettings({ hasSeenIntro: true });
      gameState.setUIFocus(UIFocus.None);
    } else {
      this.camCtrl.startOpeningCinematic(false);
      this.character.triggerWakeUp(false);
      gameState.setUIFocus(UIFocus.Cinematic);
    }
  }

  /** Smoothly turns character to face an interactable object */
  faceTarget(target: InteractionTarget): void {
    const dx = target.x - this.playerPos.x;
    const dz = target.z - this.playerPos.z;
    if (dx * dx + dz * dz > 0.04) {
      this.desiredFaceYaw = Math.atan2(dx, dz);
    }
    this.character.triggerInteract();
  }

  applyQualityPreset(preset: QualityPreset): void {
    this.perf.adaptiveScale = 1.0;
    this.currentDpr = this.pipeline.applyQuality(preset, 1.0);
  }

  private getShadowQuality(preset: QualityPreset): "low" | "med" | "high" {
    if (preset === QualityPreset.Performance) return "low";
    if (preset === QualityPreset.Quality) return "high";
    if (preset === QualityPreset.Balanced) return "med";
    const isMobile = window.innerWidth < 960 || navigator.maxTouchPoints > 1;
    return isMobile || this.gameRenderer.isSoftwareGl ? "med" : "high";
  }

  private async loadCampusWorld(): Promise<void> {
    this.physics.clear();
    if (this.museumLevel) {
      this.museumLevel.dispose();
      this.museumLevel = null;
    }
    if (this.campusLevel) {
      this.campusLevel.dispose();
      this.campusLevel = null;
    }

    this.pipeline.setMood(false, gameState.state.settings.quality);

    const sq = this.getShadowQuality(gameState.state.settings.quality);
    this.campusLevel = buildCampusLevel(
      this.textures,
      this.physics,
      sq,
      this.lighting.sunDirection,
      this.materials,
    );
    this.sceneManager.setLevelRoot(this.campusLevel.group);

    if (gameState.state.settings.showDebug) {
      this.physics.setDebugVisible(this.sceneManager.scene, true);
    }

    const saved = gameState.state.savedCampusTransform;
    if (saved) {
      this.playerPos.set(saved.x, saved.y, saved.z);
      this.playerYaw = saved.yaw;
      this.camCtrl.snapBehindPlayer(this.playerPos, saved.camYaw, saved.camPitch);
    } else {
      this.playerPos.set(WORLD_COORDS.spawn.x, WORLD_COORDS.spawn.y, WORLD_COORDS.spawn.z);
      this.playerYaw = WORLD_COORDS.spawn.yaw;
      this.camCtrl.snapBehindPlayer(this.playerPos, WORLD_COORDS.spawn.yaw, 0.22);
    }
    this.playerVel.set(0, 0, 0);
    this.grounded = true;
    this.coyoteTimer = COYOTE_TIME;
    this.jumpBufferTimer = 0;
    this.desiredFaceYaw = null;
    this.character.group.position.copy(this.playerPos);
    this.character.group.rotation.y = this.playerYaw;
    this.audio.setLevel(GameLevel.Campus);

    gameState.patch({
      level: GameLevel.Campus,
      locationLabel: this.campusLevel.locationAt(this.playerPos.x, this.playerPos.z),
      interactionTarget: null,
    });
  }

  async enterMuseum(): Promise<void> {
    if (this.switchingLevel || gameState.state.level === GameLevel.Museum) return;
    this.switchingLevel = true;
    this.audio.playUi("portal");
    this.onTransitionBanner?.(true, "Entering the Heritage Memory Museum…");

    gameState.saveCampusTransform({
      x: this.playerPos.x,
      y: this.playerPos.y,
      z: this.playerPos.z + 2.8,
      yaw: 0,
      camYaw: this.camCtrl.yaw,
      camPitch: this.camCtrl.pitch,
    });

    await new Promise((r) => setTimeout(r, 320));

    this.physics.clear();
    if (this.campusLevel) {
      this.campusLevel.dispose();
      this.campusLevel = null;
    }

    this.pipeline.setMood(true, gameState.state.settings.quality);

    this.museumLevel = buildMuseumLevel(this.textures, this.physics, this.materials);
    this.sceneManager.setLevelRoot(this.museumLevel.group);

    if (gameState.state.settings.showDebug) {
      this.physics.setDebugVisible(this.sceneManager.scene, true);
    }

    this.playerPos.set(WORLD_COORDS.museumSpawn.x, WORLD_COORDS.museumSpawn.y, WORLD_COORDS.museumSpawn.z);
    this.playerYaw = WORLD_COORDS.museumSpawn.yaw;
    this.playerVel.set(0, 0, 0);
    this.grounded = true;
    this.coyoteTimer = COYOTE_TIME;
    this.jumpBufferTimer = 0;
    this.desiredFaceYaw = null;
    this.character.group.position.copy(this.playerPos);
    this.character.group.rotation.y = this.playerYaw;
    this.camCtrl.setFocusOverride(null, null);
    this.camCtrl.snapBehindPlayer(this.playerPos, WORLD_COORDS.museumSpawn.yaw, 0.22);
    this.audio.setLevel(GameLevel.Museum);

    gameState.patch({
      level: GameLevel.Museum,
      locationLabel: "Grand Reception Hall",
      interactionTarget: null,
    });
    gameState.setUIFocus(UIFocus.None);

    fetchAllMuseumExhibits()
      .then((items) => {
        gameState.patch({ exhibitItems: items });
        this.museumLevel?.populateExhibits(items);
      })
      .catch(() => {});

    await new Promise((r) => setTimeout(r, 260));
    this.onTransitionBanner?.(false, "");
    this.switchingLevel = false;
  }

  async returnToCampus(): Promise<void> {
    if (this.switchingLevel || gameState.state.level === GameLevel.Campus) return;
    this.switchingLevel = true;
    this.audio.playUi("portal");
    this.onTransitionBanner?.(true, "Returning to UNVI Heritage Campus…");
    await new Promise((r) => setTimeout(r, 260));
    this.camCtrl.setFocusOverride(null, null);
    await this.loadCampusWorld();
    gameState.setUIFocus(UIFocus.None);
    await new Promise((r) => setTimeout(r, 220));
    this.onTransitionBanner?.(false, "");
    this.switchingLevel = false;
  }

  async refreshMuseumMedia(): Promise<void> {
    if (!this.museumLevel) return;
    const items = await fetchAllMuseumExhibits();
    gameState.patch({ exhibitItems: items });
    this.museumLevel.populateExhibits(items);
  }

  skipCinematic(): void {
    this.camCtrl.startOpeningCinematic(true);
    this.camCtrl.snapBehindPlayer(this.playerPos, WORLD_COORDS.spawn.yaw, 0.22);
    this.character.triggerWakeUp(true);
    gameState.updateSettings({ hasSeenIntro: true });
    gameState.setUIFocus(UIFocus.None);
  }

  focusNoticeBoard(active: boolean): void {
    if (active && gameState.state.level === GameLevel.Campus) {
      _boardCamPos.set(WORLD_COORDS.board.x + 2.2, 2.55, WORLD_COORDS.board.z + 9.2);
      _boardCamLook.set(WORLD_COORDS.board.x, 2.35, WORLD_COORDS.board.z);
      this.camCtrl.setFocusOverride(_boardCamPos, _boardCamLook, 48);
    } else {
      this.camCtrl.setFocusOverride(null, null);
    }
  }

  setDebugVisible(on: boolean): void {
    gameState.updateSettings({ showDebug: on });
    this.physics.setDebugVisible(this.sceneManager.scene, on);
  }

  teleportToLandmark(landmarkId: string): void {
    const lm = CAMPUS_LANDMARKS.find((l) => l.id === landmarkId);
    if (!lm) return;
    if (gameState.state.level !== GameLevel.Campus) {
      this.returnToCampus().then(() => this.teleportToLandmark(landmarkId));
      return;
    }
    const sin = Math.sin(lm.facingYaw);
    const cos = Math.cos(lm.facingYaw);
    this.playerPos.set(lm.doorX + sin * 4.5, 0.0, lm.doorZ + cos * 4.5);
    this.playerYaw = lm.facingYaw + Math.PI;
    this.desiredFaceYaw = null;
    this.camCtrl.snapBehindPlayer(this.playerPos, this.playerYaw, 0.22);
  }

  renderMap(canvas: HTMLCanvasElement, expanded: boolean): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const isCampus = gameState.state.level === GameLevel.Campus;
    const worldSpan = isCampus ? 185 : 82;
    const toX = (wx: number) => w / 2 + (wx / worldSpan) * (w * 0.92);
    const toY = (wz: number) => h / 2 + (wz / worldSpan) * (h * 0.92);
    const toS = (v: number) => (v / worldSpan) * (w * 0.92);

    ctx.fillStyle = isCampus ? "#253129" : "#1c2228";
    ctx.fillRect(0, 0, w, h);

    if (isCampus) {
      ctx.fillStyle = "#5c5a52";
      ctx.fillRect(toX(-6.5), toY(-74), toS(13), toS(130));
      ctx.fillRect(toX(-56), toY(-18), toS(112), toS(12));

      ctx.beginPath();
      ctx.arc(toX(0), toY(-12), toS(19), 0, Math.PI * 2);
      ctx.fillStyle = "#7a7567";
      ctx.fill();

      for (const lm of CAMPUS_LANDMARKS) {
        const bw = Math.abs(Math.sin(lm.facingYaw)) > 0.7 ? lm.footprintD : lm.footprintW;
        const bd = Math.abs(Math.sin(lm.facingYaw)) > 0.7 ? lm.footprintW : lm.footprintD;
        ctx.fillStyle = lm.color;
        ctx.fillRect(toX(lm.x - bw / 2), toY(lm.z - bd / 2), toS(bw), toS(bd));
        ctx.strokeStyle = "#dfd4bc";
        ctx.lineWidth = expanded ? 1.5 : 1;
        ctx.strokeRect(toX(lm.x - bw / 2), toY(lm.z - bd / 2), toS(bw), toS(bd));
        if (expanded) {
          ctx.fillStyle = "#f4ecdc";
          ctx.font = "600 12px 'DM Sans', sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(lm.name, toX(lm.x), toY(lm.z) + 4);
        }
      }

      ctx.fillStyle = "#f0c96f";
      ctx.beginPath();
      ctx.arc(toX(WORLD_COORDS.board.x), toY(WORLD_COORDS.board.z), expanded ? 7 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      if (expanded) {
        ctx.fillStyle = "#f0c96f";
        ctx.font = "600 11px 'DM Sans', sans-serif";
        ctx.fillText("Registration Board", toX(WORLD_COORDS.board.x), toY(WORLD_COORDS.board.z) + 18);
      }

      ctx.fillStyle = "#72d6c5";
      ctx.beginPath();
      ctx.arc(toX(WORLD_COORDS.museumPortal.x), toY(WORLD_COORDS.museumPortal.z), expanded ? 7 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      if (expanded) {
        ctx.fillText("Memory Gallery Gate", toX(WORLD_COORDS.museumPortal.x), toY(WORLD_COORDS.museumPortal.z) - 12);
      }
    } else {
      for (const rm of MUSEUM_ROOMS) {
        if ("y" in rm) continue;
        ctx.fillStyle = "#313b44";
        ctx.fillRect(toX(rm.x - rm.w / 2), toY(rm.z - rm.d / 2), toS(rm.w), toS(rm.d));
        ctx.strokeStyle = "#c8a45e";
        ctx.lineWidth = expanded ? 1.5 : 1;
        ctx.strokeRect(toX(rm.x - rm.w / 2), toY(rm.z - rm.d / 2), toS(rm.w), toS(rm.d));
        if (expanded) {
          ctx.fillStyle = "#f2ead9";
          ctx.font = "600 11px 'DM Sans', sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(rm.name, toX(rm.x), toY(rm.z) + 4);
        }
      }
      ctx.fillStyle = "#72d6c5";
      ctx.beginPath();
      ctx.arc(toX(WORLD_COORDS.museumReturnPortal.x), toY(WORLD_COORDS.museumReturnPortal.z), expanded ? 6 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const px = toX(this.playerPos.x);
    const py = toY(this.playerPos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-this.playerYaw + Math.PI);
    ctx.fillStyle = "rgba(255, 224, 150, 0.25)";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, expanded ? 28 : 16, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, expanded ? -9 : -6);
    ctx.lineTo(expanded ? 6 : 4, expanded ? 7 : 5);
    ctx.lineTo(0, expanded ? 4 : 2.5);
    ctx.lineTo(expanded ? -6 : -4, expanded ? 7 : 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private findClosestInteractable(): InteractionTarget | null {
    const list =
      gameState.state.level === GameLevel.Campus
        ? this.campusLevel?.interactables || []
        : this.museumLevel?.interactables || [];
    let best: InteractionTarget | null = null;
    let bestDist = Infinity;
    for (const item of list) {
      const dist = Math.hypot(this.playerPos.x - item.x, this.playerPos.z - item.z);
      if (dist <= item.radius && dist < bestDist) {
        best = item;
        bestDist = dist;
      }
    }
    return best;
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += rawDt;

    const shouldRescale = this.perf.sample(
      rawDt,
      gameState.state.settings.quality,
      this.gameRenderer.isSoftwareGl,
    );
    if (shouldRescale) {
      this.currentDpr = this.pipeline.applyQuality(gameState.state.settings.quality, this.perf.adaptiveScale);
    }

    const focus = gameState.state.uiFocus;
    const canMove = gameState.canMovePlayer();
    this.input.setMovementEnabled(canMove);
    const inp = this.input.consume();

    if (canMove && (inp.camDeltaX !== 0 || inp.camDeltaY !== 0)) {
      this.camCtrl.applyLookInput(inp.camDeltaX, inp.camDeltaY, gameState.state.settings.cameraSensitivity);
    }

    const physStart = performance.now();
    this.prevYaw = this.playerYaw;
    const targetSpeed = inp.sprint ? RUN_SPEED : WALK_SPEED;

    _moveFwd.set(-Math.sin(this.camCtrl.yaw), 0, -Math.cos(this.camCtrl.yaw));
    _moveRight.set(Math.cos(this.camCtrl.yaw), 0, -Math.sin(this.camCtrl.yaw));
    _moveDir.set(0, 0, 0);
    if (canMove) {
      _moveDir.addScaledVector(_moveFwd, -inp.moveZ);
      _moveDir.addScaledVector(_moveRight, inp.moveX);
      if (_moveDir.lengthSq() > 0.0001) {
        _moveDir.normalize();
        this.desiredFaceYaw = null;
      }
    }

    const moving = _moveDir.lengthSq() > 0.01;
    this.sprinting = moving && inp.sprint;

    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - rawDt);
    }
    if (canMove && inp.jumpPressed) {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - rawDt);
    }

    const gState = { grounded: this.grounded };
    this.physics.step(rawDt, this.playerPos, this.playerVel, gState, (dt) => {
      const accel = gState.grounded ? (moving ? 11.5 : 15.0) : 4.6;
      const targetVx = _moveDir.x * targetSpeed;
      const targetVz = _moveDir.z * targetSpeed;
      this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, targetVx, accel, dt);
      this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, targetVz, accel, dt);

      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
        this.playerVel.y = this.physics.jumpVelocity;
        gState.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.audio.playUi("jump");
      }
    });

    this.wasGrounded = this.grounded;
    this.grounded = gState.grounded;
    if (!this.wasGrounded && this.grounded) {
      this.character.triggerLand();
      this.audio.playUi("land");
    }

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (moving && canMove) {
      const targetYaw = Math.atan2(_moveDir.x, _moveDir.z);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * (1 - Math.exp(-11.5 * rawDt));
    } else if (this.desiredFaceYaw !== null) {
      let diff = this.desiredFaceYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.03) {
        this.playerYaw = this.desiredFaceYaw;
        this.desiredFaceYaw = null;
      } else {
        this.playerYaw += diff * (1 - Math.exp(-11 * rawDt));
      }
    }

    let yawDelta = this.playerYaw - this.prevYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    const turnRate = yawDelta / rawDt;

    const groundY = this.physics.sampleGround(this.playerPos.x, this.playerPos.z, this.playerPos.y).y;
    const heightAboveGround = Math.max(0, this.playerPos.y - groundY);

    this.character.group.position.copy(this.playerPos);
    this.character.group.rotation.y = this.playerYaw;
    this.character.update(
      rawDt,
      horizSpeed,
      this.playerVel.y,
      this.grounded,
      this.sprinting,
      turnRate,
      focus === UIFocus.Exhibit,
      heightAboveGround,
    );

    this.animMgr.update(this.elapsed, rawDt);

    if (focus === UIFocus.Title) {
      this.camCtrl.updateTitleOrbit(this.camera, this.elapsed, this.playerPos, rawDt);
    } else {
      const finishedIntro = this.camCtrl.update(
        this.camera,
        this.playerPos,
        this.physics,
        this.sprinting,
        gameState.state.level === GameLevel.Museum,
        rawDt,
      );
      if (finishedIntro) {
        gameState.updateSettings({ hasSeenIntro: true });
        gameState.setUIFocus(UIFocus.None);
      }
    }

    const physStepMs = performance.now() - physStart;

    this.pipeline.renderFrame(this.elapsed, this.playerPos);

    if (now - this.lastUiSync > 95) {
      this.lastUiSync = now;
      const closest = canMove ? this.findClosestInteractable() : null;
      const loc =
        gameState.state.level === GameLevel.Campus
          ? this.campusLevel?.locationAt(this.playerPos.x, this.playerPos.z) || "UNVI Heritage Campus"
          : this.museumLevel?.locationAt(this.playerPos.x, this.playerPos.z, this.playerPos.y) || "Heritage Museum";
      const res = this.getResolutionInfo();

      gameState.patch({
        playerPos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
        playerYaw: this.playerYaw,
        playerVel: { x: this.playerVel.x, y: this.playerVel.y, z: this.playerVel.z },
        grounded: this.grounded,
        sprinting: this.sprinting,
        animState: this.character.state,
        camYaw: this.camCtrl.yaw,
        camPitch: this.camCtrl.pitch,
        interactionTarget: closest,
        locationLabel: loc,
        telemetry: {
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
          vx: this.playerVel.x,
          vy: this.playerVel.y,
          vz: this.playerVel.z,
          grounded: this.grounded,
          sprinting: this.sprinting,
          animState: this.character.state,
          surface: this.physics.lastSurface,
          contacts: this.physics.contactsThisStep,
          fps: this.perf.fps,
          stepMs: physStepMs,
          renderMs: this.pipeline.lastRenderMs,
          drawCalls: this.pipeline.lastDrawCalls,
          triangles: this.pipeline.lastTriangles,
          dpr: res.dpr,
          devDpr: res.devDpr,
          bufW: res.bufW,
          bufH: res.bufH,
          cssW: res.cssW,
          cssH: res.cssH,
          animClip: this.character.activeClipName,
          animTimeScale: this.character.activeTimeScale,
          colliders: this.physics.colliderCount,
        },
      });
    }

    if (this.gameRenderer.isSoftwareGl) {
      this.gameRenderer.afterDraw(this.tick, (id) => {
        if (!this.disposed) this.frameId = id;
      });
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private handleOrientationChange = (): void => {
    this.handleResize();
    window.setTimeout(() => this.handleResize(), 100);
    window.setTimeout(() => this.handleResize(), 300);
  };

  private handleResize = (): void => {
    this.pipeline.resize();
    this.currentDpr = this.pipeline.applyQuality(gameState.state.settings.quality, this.perf.adaptiveScale);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
  };

  private handleContextRestored = (): void => {
    this.lastTime = performance.now();
    this.tick();
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("orientationchange", this.handleOrientationChange);
    window.visualViewport?.removeEventListener("resize", this.handleResize);
    this.input.detach();
    this.audio.dispose();
    this.animMgr.clear();
    this.campusLevel?.dispose();
    this.museumLevel?.dispose();
    this.character?.dispose();
    this.textures?.dispose();
    this.materials.disposeAll();
    this.lighting?.dispose();
    this.pipeline?.dispose();
    this.sceneManager?.dispose();
    this.gameRenderer?.dispose();
  }
}
