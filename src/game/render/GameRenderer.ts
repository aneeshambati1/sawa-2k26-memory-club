/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   GameRenderer: Sharp, HiDPI WebGL2 renderer wrapper.
   - Uses visualViewport dimensions on mobile so rotating never leaves a
     portrait-sized canvas inside a landscape screen.
   - Applies crisp HiDPI pixel ratios (never silently crushed to blurry 0.5x).
   - Exposes exact drawingBufferWidth x drawingBufferHeight for verification.
   ========================================================================== */

import * as THREE from "three";
import { QualityPreset } from "../types";

export function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class GameRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isSoftwareGl: boolean;
  private container: HTMLElement;
  private onLost: ((e: Event) => void) | null = null;
  private onRestored: (() => void) | null = null;
  private adaptiveScale = 1.0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      stencil: false,
      depth: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;

    const el = this.renderer.domElement;
    el.style.display = "block";
    el.style.width = "100%";
    el.style.height = "100%";
    el.style.touchAction = "none";
    container.innerHTML = "";
    container.appendChild(el);

    // Apply native HiDPI immediately BEFORE the first resize/render so the initial frame is sharp
    const initialDpr = this.computeTargetDpr(QualityPreset.Auto, 1.0);
    this.renderer.setPixelRatio(initialDpr);
    this.resize();
  }

  get domElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  get maxAnisotropy(): number {
    return Math.min(16, Math.max(1, this.renderer.capabilities.getMaxAnisotropy()));
  }

  getDrawingBufferSize(): { width: number; height: number } {
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    return { width: Math.round(size.x), height: Math.round(size.y) };
  }

  setContextHandlers(onLost: (e: Event) => void, onRestored: () => void): void {
    this.onLost = onLost;
    this.onRestored = onRestored;
    this.domElement.addEventListener("webglcontextlost", onLost);
    this.domElement.addEventListener("webglcontextrestored", onRestored);
  }

  private computeTargetDpr(preset: QualityPreset, adaptiveScale: number): number {
    const devDpr = Math.max(1, window.devicePixelRatio || 1);
    if (this.isSoftwareGl) {
      // Keep software fallback crisp at native 1x without extreme GPU stall
      return Math.min(devDpr, 1.0);
    }

    const scale = THREE.MathUtils.clamp(adaptiveScale, 0.85, 1.0);
    const minHiDpiFloor = devDpr >= 2 ? 1.5 : 1.0;

    let cap = 2.0;
    if (preset === QualityPreset.Performance) cap = Math.min(devDpr, 1.25);
    else if (preset === QualityPreset.Balanced) cap = Math.min(devDpr, 1.75);
    else if (preset === QualityPreset.Quality) cap = Math.min(devDpr, 2.5);
    else cap = Math.min(devDpr, 2.0); // Auto stays crisp up to 2x native!

    const target = preset === QualityPreset.Auto ? cap * scale : cap;
    return Math.max(preset === QualityPreset.Performance ? 1.0 : minHiDpiFloor, Math.min(devDpr, target));
  }

  applyQuality(preset: QualityPreset, adaptiveScale = 1.0): number {
    this.adaptiveScale = THREE.MathUtils.clamp(adaptiveScale, 0.85, 1.0);
    const dpr = this.computeTargetDpr(preset, this.adaptiveScale);
    const { width, height } = this.getSize();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && preset !== QualityPreset.Performance;
    return this.renderer.getPixelRatio();
  }

  /** Uses visualViewport on mobile so Android Chrome address bar / rotation stay exact */
  getSize(): { width: number; height: number } {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const width = Math.max(1, Math.round(vv?.width || this.container.clientWidth || window.innerWidth));
    const height = Math.max(1, Math.round(vv?.height || this.container.clientHeight || window.innerHeight));
    return { width, height };
  }

  resize(): { width: number; height: number } {
    const { width, height } = this.getSize();
    this.renderer.setSize(width, height, false);
    return { width, height };
  }

  setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = exposure;
  }

  precompile(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.isSoftwareGl) {
      this.renderer.compile(scene, camera);
    }
  }

  afterDraw(cb: () => void, setTimer: (id: number) => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== "function") {
      setTimer(window.setTimeout(cb, 65));
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        setTimer(window.setTimeout(poll, 5));
      } else {
        if (sync) gl.deleteSync(sync);
        setTimer(window.setTimeout(cb, 65));
      }
    };
    setTimer(window.setTimeout(poll, 5));
  }

  dispose(): void {
    if (this.onLost) this.domElement.removeEventListener("webglcontextlost", this.onLost);
    if (this.onRestored) this.domElement.removeEventListener("webglcontextrestored", this.onRestored);
    this.renderer.dispose();
  }
}
