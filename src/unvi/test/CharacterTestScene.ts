/* ==========================================================================
   UNVI 2K26 — Isolated Protagonist Character Acceptance Test Scene
   Accessible via #/char-test without cluttering the main campus game UI.
   Demonstrates: Idle, Walk Forward, Walk Back, Run, Turn, Diagonal,
   Jump/Land, Interact, Skeleton Debug overlay, and Front/Side/Rear views.
   ========================================================================== */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { UnviTextureLibrary } from "../textures";
import { ProtagonistController } from "../world/Protagonist";

type TestAction = "idle" | "walk" | "back" | "run" | "turn" | "diag" | "jump" | "interact";
type CamPreset = "three_quarter" | "front" | "side" | "rear";

export class CharacterTestScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private textures: UnviTextureLibrary;
  private protagonist: ProtagonistController;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsed = 0;
  private mode: TestAction = "idle";
  private skeletonDebug = false;
  private posY = 0;
  private velY = 0;
  private grounded = true;
  private yaw = 0;
  private speed = 0;
  private readoutEl: HTMLElement;
  private uiEl: HTMLDivElement;
  private disposed = false;

  constructor(rootEl: HTMLElement) {
    rootEl.innerHTML = "";
    this.container = document.createElement("div");
    this.container.style.cssText = "position:fixed;inset:0;background:#1d1517;";
    rootEl.appendChild(this.container);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color("#2b2124");
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;

    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 80);
    this.camera.position.set(1.6, 1.55, 3.1);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.98, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.update();

    // Clean studio lighting matching golden-hour campus contrast
    const hemi = new THREE.HemisphereLight("#f6efe4", "#4a3338", 0.78);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight("#ffe6c7", 2.25);
    key.position.set(4, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 20;
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight("#c98c98", 0.9);
    rim.position.set(-4, 4, -4);
    this.scene.add(rim);

    // Calibrated flat floor + 1m grid
    const floorGeo = new THREE.PlaneGeometry(18, 18);
    const floorMat = new THREE.MeshStandardMaterial({ color: "#3d3235", roughness: 0.88, metalness: 0.05 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.scene.add(new THREE.GridHelper(18, 18, "#d6ba8a", "#5d4c50"));

    this.textures = new UnviTextureLibrary(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    this.protagonist = new ProtagonistController(this.textures);
    this.scene.add(this.protagonist.root);

    // Compact test controls bar
    this.uiEl = document.createElement("div");
    this.uiEl.style.cssText =
      "position:fixed;left:12px;right:12px;bottom:12px;z-index:20;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 14px;background:rgba(20,12,15,0.88);border:1px solid rgba(214,186,138,0.45);color:#f6efe4;font:500 12px 'DM Sans',sans-serif;";
    this.uiEl.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
        <button data-act="idle">Idle</button>
        <button data-act="walk">Walk (3.55 m/s)</button>
        <button data-act="back">Walk Back</button>
        <button data-act="run">Run (6.05 m/s)</button>
        <button data-act="turn">Turn In Place</button>
        <button data-act="diag">Diagonal</button>
        <button data-act="jump">Jump / Land</button>
        <button data-act="interact">Interact</button>
        <button data-act="nb_hold">Hold Notebook</button>
        <button data-act="nb_write">Write Notebook</button>
        <button data-act="nb_close">Close Notebook</button>
        <button data-act="mem_place">Place Memory</button>
        <span style="width:1px;height:20px;background:rgba(214,186,138,0.3);margin:0 2px;"></span>
        <button data-cam="three_quarter">3/4 View</button>
        <button data-cam="front">Front</button>
        <button data-cam="side">Side</button>
        <button data-cam="rear">Rear</button>
        <button data-skel>Skeleton Debug</button>
        <a href="#/" style="padding:6px 10px;border:1px solid rgba(214,186,138,0.4);color:#d6ba8a;text-decoration:none;">← Return to Game</a>
      </div>
      <span data-readout style="font-family:monospace;font-size:11px;color:#e6d7c3;">Loading protagonist.glb…</span>
    `;
    this.uiEl.querySelectorAll("button").forEach((b) => {
      b.style.cssText = "padding:6px 10px;border:1px solid #d6ba8a;background:#5c1f2e;color:#f6efe4;cursor:pointer;font-size:11.5px;";
    });
    this.uiEl.querySelectorAll("[data-act]").forEach((b) => {
      b.addEventListener("click", () => {
        const act = (b as HTMLElement).dataset.act as string;
        if (act === "nb_hold") {
          this.mode = "idle";
          this.protagonist.holdNotebookOpen();
          return;
        }
        if (act === "nb_write") {
          this.mode = "idle";
          this.protagonist.holdNotebookOpen();
          this.protagonist.pulseNotebookWrite(false);
          return;
        }
        if (act === "nb_close") {
          this.mode = "idle";
          this.protagonist.endNotebookSequence();
          return;
        }
        if (act === "mem_place") {
          this.mode = "idle";
          this.protagonist.triggerMemoryPlace();
          return;
        }
        this.mode = act as TestAction;
        if (act !== "idle") this.protagonist.endNotebookSequence();
        if (act === "jump" && this.grounded) {
          this.velY = 6.9;
          this.grounded = false;
        } else if (act === "interact") {
          this.protagonist.triggerInteract();
        }
      });
    });
    this.uiEl.querySelectorAll("[data-cam]").forEach((b) => {
      b.addEventListener("click", () => {
        const preset = (b as HTMLElement).dataset.cam as CamPreset;
        this.setCameraPreset(preset);
      });
    });
    this.uiEl.querySelector("[data-skel]")?.addEventListener("click", (e) => {
      this.skeletonDebug = !this.skeletonDebug;
      this.protagonist.setSkeletonDebug(this.skeletonDebug);
      (e.currentTarget as HTMLButtonElement).style.background = this.skeletonDebug ? "#8c3b4d" : "#5c1f2e";
    });
    rootEl.appendChild(this.uiEl);
    this.readoutEl = this.uiEl.querySelector("[data-readout]")!;

    window.addEventListener("resize", this.onResize);
    this.protagonist.load().then(() => {
      if (this.disposed) return;
      this.readoutEl.textContent = "Loaded protagonist.glb — drag to orbit, scroll to zoom.";
      this.lastFrameMs = performance.now();
      this.loop();
    }).catch((err) => {
      this.readoutEl.textContent = `Load error: ${err instanceof Error ? err.message : String(err)}`;
    });
  }

  private setCameraPreset(preset: CamPreset): void {
    this.controls.target.set(0, 0.98, 0);
    if (preset === "front") this.camera.position.set(0, 1.35, 3.15);
    else if (preset === "side") this.camera.position.set(3.2, 1.35, 0);
    else if (preset === "rear") this.camera.position.set(0, 1.4, -3.15);
    else this.camera.position.set(1.6, 1.55, 3.1);
    this.controls.update();
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private loop = (): void => {
    if (this.disposed) return;
    const nowMs = performance.now();
    const dt = Math.min(Math.max(0.001, (nowMs - (this.lastFrameMs || nowMs)) / 1000), 0.05);
    this.lastFrameMs = nowMs;
    this.elapsed += dt;

    let targetSpeed = 0;
    let turnRate = 0;
    if (this.mode === "walk") { targetSpeed = 3.55; this.yaw = 0; }
    else if (this.mode === "back") { targetSpeed = 3.1; this.yaw = Math.PI; }
    else if (this.mode === "run") { targetSpeed = 6.05; this.yaw = 0; }
    else if (this.mode === "diag") { targetSpeed = 3.55; this.yaw = Math.PI * 0.25; }
    else if (this.mode === "turn") { turnRate = 2.4; this.yaw += turnRate * dt; }
    else this.yaw = 0;

    this.speed = THREE.MathUtils.lerp(this.speed, targetSpeed, 1 - Math.exp(-10 * dt));
    if (!this.grounded) {
      this.velY -= 19.6 * dt;
      this.posY += this.velY * dt;
      if (this.posY <= 0) {
        this.posY = 0;
        this.velY = 0;
        this.grounded = true;
        if (this.mode === "jump") this.mode = "idle";
      }
    }

    this.protagonist.root.position.set(0, this.posY, 0);
    this.protagonist.root.rotation.y = this.yaw;
    const info = this.protagonist.update(
      dt,
      this.elapsed,
      this.speed,
      this.velY,
      this.grounded,
      this.mode === "run",
      turnRate,
    );
    this.readoutEl.textContent = `State: ${info.locomotion} | Clip: ${info.clip} (${info.timeScale.toFixed(2)}×) | Speed: ${this.speed.toFixed(2)} m/s | Y: ${this.posY.toFixed(2)}m | Skel: ${this.skeletonDebug ? "ON" : "OFF"}`;

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame(this.loop);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.onResize);
    this.controls.dispose();
    this.protagonist.dispose();
    this.textures.dispose();
    this.envRT.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
