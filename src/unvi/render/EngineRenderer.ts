/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Dedicated WebGL2 Renderer Architecture:
   - Software-WebGL probe (renders identical scene, lowers cost only)
   - Native HiDPI resolution with 1.5x floor on high-DPR phones
   - RoomEnvironment PMREM studio reflections for metals & glass
   - Texel-snapped 2048x2048 PCFSoft shadows
   - Optional 4x MSAA EffectComposer with subtle high-threshold bloom (NO FXAA blur!)
   - visualViewport-aware sizing & afterDraw pacing on software WebGL
   ========================================================================== */

import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { QualityTier } from "../types";

export interface RendererMetrics {
  dpr: number;
  devDpr: number;
  bufW: number;
  bufH: number;
  cssW: number;
  cssH: number;
  drawCalls: number;
  triangles: number;
}

export class EngineRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly sunDir = new THREE.Vector3(46, 56, 48).normalize();
  public readonly isSoftwareGl: boolean;
  public readonly maxAnisotropy: number;

  private container: HTMLElement;
  private pmremEnv: THREE.WebGLRenderTarget;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private currentQuality: QualityTier = QualityTier.Auto;
  private adaptiveScale = 1.0;
  private shadowMapSize = 2048;
  private shadowFrustum = 52;
  private onLost?: (e: Event) => void;
  private onRestored?: () => void;

  // Dynamic viewport override for rotated landscape CSS fallback
  private viewportOverride: { width: number; height: number } | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = EngineRenderer.probeSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";

    this.maxAnisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy() || 4);
    container.appendChild(this.renderer.domElement);

    /* Scene + subtle warm ivory-rose horizon fog */
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#e8cfc0");
    this.scene.fog = new THREE.FogExp2("#e8cfc0", 0.0024);

    /* Studio environment reflections for crisp brass, bronze, glass & boots */
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmremEnv = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.pmremEnv.texture;
    this.scene.environmentIntensity = 0.52;
    pmrem.dispose();

    /* Warm golden-hour key + cool sky / warm stone hemisphere fill + subtle rim */
    this.sunLight = new THREE.DirectionalLight("#fff1d6", 2.75);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(92);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.025;
    this.updateShadowFrustum(52);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight("#c9d4e8", "#8d7263", 0.78);
    this.scene.add(this.hemiLight);

    const rimLight = new THREE.DirectionalLight("#e6b6bc", 0.55);
    rimLight.position.set(-40, 28, -55);
    this.scene.add(rimLight);

    /* Camera */
    const { width, height } = this.getViewportSize();
    const aspect = width / Math.max(1, height);
    this.camera = new THREE.PerspectiveCamera(aspect < 1 ? 66 : 54, aspect, 0.15, 360);

    // Apply HiDPI before first render
    this.applyQuality(QualityTier.Auto, 1.0);
  }

  private static probeSoftwareGl(): boolean {
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2");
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

  setContextHandlers(onLost: (e: Event) => void, onRestored: () => void): void {
    this.onLost = onLost;
    this.onRestored = onRestored;
    this.renderer.domElement.addEventListener("webglcontextlost", onLost);
    this.renderer.domElement.addEventListener("webglcontextrestored", onRestored);
  }

  setViewportOverride(size: { width: number; height: number } | null): void {
    this.viewportOverride = size;
    this.resize();
  }

  getViewportSize(): { width: number; height: number } {
    if (this.viewportOverride) return this.viewportOverride;
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const width = Math.max(1, Math.round(vv?.width || this.container.clientWidth || window.innerWidth));
    const height = Math.max(1, Math.round(vv?.height || this.container.clientHeight || window.innerHeight));
    return { width, height };
  }

  private computeTargetDpr(preset: QualityTier, scale: number): number {
    const devDpr = Math.max(1, window.devicePixelRatio || 1);
    if (this.isSoftwareGl) return Math.min(devDpr, 1.0);
    const clampedScale = THREE.MathUtils.clamp(scale, 0.85, 1.0);
    const hiDpiFloor = devDpr >= 2 ? 1.5 : 1.0;

    let cap = 2.0;
    if (preset === QualityTier.Performance) cap = Math.min(devDpr, 1.25);
    else if (preset === QualityTier.Balanced) cap = Math.min(devDpr, 1.75);
    else if (preset === QualityTier.Quality) cap = Math.min(devDpr, 2.5);
    else cap = Math.min(devDpr, 2.0);

    const target = preset === QualityTier.Auto ? cap * clampedScale : cap;
    return Math.max(preset === QualityTier.Performance ? 1.0 : hiDpiFloor, Math.min(devDpr, target));
  }

  private updateShadowFrustum(half: number): void {
    this.shadowFrustum = half;
    const c = this.sunLight.shadow.camera;
    c.near = 12;
    c.far = 230;
    c.left = -half;
    c.right = half;
    c.top = half;
    c.bottom = -half;
    c.updateProjectionMatrix();
  }

  applyQuality(preset: QualityTier, adaptiveScale = 1.0): void {
    this.currentQuality = preset;
    this.adaptiveScale = THREE.MathUtils.clamp(adaptiveScale, 0.85, 1.0);
    const dpr = this.computeTargetDpr(preset, this.adaptiveScale);
    const { width, height } = this.getViewportSize();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();

    // Shadows
    const shadowsOn = !this.isSoftwareGl && preset !== QualityTier.Performance;
    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;
    if (shadowsOn) {
      this.updateShadowFrustum(preset === QualityTier.Quality ? 56 : 48);
    }

    // Use 4x MSAA EffectComposer ONLY on Quality desktop; direct hardware MSAA elsewhere for razor sharpness
    const useComposer =
      !this.isSoftwareGl &&
      preset === QualityTier.Quality &&
      typeof WebGL2RenderingContext !== "undefined" &&
      this.renderer.capabilities.isWebGL2;

    if (useComposer && !this.composer) {
      const rt = new THREE.WebGLRenderTarget(
        Math.max(1, Math.round(width * dpr)),
        Math.max(1, Math.round(height * dpr)),
        {
          type: THREE.HalfFloatType,
          samples: 4,
        },
      );
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.round(width * dpr), Math.round(height * dpr)),
        0.09,
        0.35,
        1.24,
      );
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(new OutputPass());
    } else if (!useComposer && this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloomPass = null;
    } else if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
      this.bloomPass?.resolution.set(Math.round(width * dpr), Math.round(height * dpr));
    }
  }

  resize(): { width: number; height: number } {
    const { width, height } = this.getViewportSize();
    const dpr = this.computeTargetDpr(this.currentQuality, this.adaptiveScale);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
      this.bloomPass?.resolution.set(Math.round(width * dpr), Math.round(height * dpr));
    }
    return { width, height };
  }

  followShadows(focus: THREE.Vector3): void {
    if (!this.sunLight.castShadow) return;
    const texel = (this.shadowFrustum * 2) / this.shadowMapSize;
    const sx = Math.round(focus.x / texel) * texel;
    const sz = Math.round(focus.z / texel) * texel;
    this.sunLight.target.position.set(sx, 0, sz);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.position.set(
      sx + this.sunDir.x * 92,
      this.sunDir.y * 92,
      sz + this.sunDir.z * 92,
    );
  }

  precompile(): void {
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  afterDraw(cb: () => void, scheduleTimer: (id: number) => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== "function") {
      scheduleTimer(window.setTimeout(cb, 75));
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        scheduleTimer(window.setTimeout(poll, 5));
      } else {
        if (sync) gl.deleteSync(sync);
        scheduleTimer(window.setTimeout(cb, 75));
      }
    };
    scheduleTimer(window.setTimeout(poll, 5));
  }

  getMetrics(): RendererMetrics {
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    const { width, height } = this.getViewportSize();
    return {
      dpr: this.renderer.getPixelRatio(),
      devDpr: Math.max(1, window.devicePixelRatio || 1),
      bufW: Math.round(size.x),
      bufH: Math.round(size.y),
      cssW: width,
      cssH: height,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  dispose(): void {
    if (this.onLost) this.renderer.domElement.removeEventListener("webglcontextlost", this.onLost);
    if (this.onRestored) this.renderer.domElement.removeEventListener("webglcontextrestored", this.onRestored);
    this.composer?.dispose();
    this.pmremEnv.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
