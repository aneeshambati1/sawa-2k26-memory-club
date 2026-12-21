/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   RenderPipeline: Coordinates crisp scene mood, shadow frustum, MSAA
   post-processing, resize/orientation updates, and frame telemetry.
   ========================================================================== */

import * as THREE from "three";
import { QualityPreset } from "../types";
import { GameRenderer } from "./GameRenderer";
import { LightingManager } from "./LightingManager";
import { PostProcessingManager } from "./PostProcessingManager";
import { SceneManager } from "./SceneManager";
import { ShadowManager } from "./ShadowManager";

export class RenderPipeline {
  public readonly post: PostProcessingManager;
  public lastRenderMs = 0;
  public lastDrawCalls = 0;
  public lastTriangles = 0;
  private isIndoor = false;

  constructor(
    private gameRenderer: GameRenderer,
    private sceneManager: SceneManager,
    private lighting: LightingManager,
    private shadows: ShadowManager,
    private camera: THREE.PerspectiveCamera,
  ) {
    this.post = new PostProcessingManager(
      gameRenderer.renderer,
      sceneManager.scene,
      camera,
      gameRenderer.isSoftwareGl,
    );
  }

  setMood(indoor: boolean, preset: QualityPreset): void {
    this.isIndoor = indoor;
    if (indoor) {
      this.sceneManager.setIndoorAtmosphere();
      this.lighting.setIndoorMode();
      this.gameRenderer.setExposure(1.04);
    } else {
      this.sceneManager.setOutdoorAtmosphere();
      this.lighting.setOutdoorMode();
      this.gameRenderer.setExposure(0.98);
    }
    this.applyQuality(preset, 1.0);
  }

  applyQuality(preset: QualityPreset, adaptiveScale: number): number {
    const dpr = this.gameRenderer.applyQuality(preset, adaptiveScale);
    this.shadows.applyQuality(preset, this.gameRenderer.isSoftwareGl, this.isIndoor);
    // Keep EffectComposer with 4x MSAA strictly for Quality desktop mode;
    // mobile & Auto/Balanced use direct hardware MSAA default framebuffer for max sharpness & FPS
    const isMobile = window.innerWidth < 960 || navigator.maxTouchPoints > 1;
    const useComposer =
      !this.gameRenderer.isSoftwareGl &&
      !isMobile &&
      preset === QualityPreset.Quality;
    this.post.setMode(useComposer, this.isIndoor);
    const { width, height } = this.gameRenderer.getSize();
    this.post.resize(width, height, dpr);
    return dpr;
  }

  resize(): { width: number; height: number } {
    const { width, height } = this.gameRenderer.resize();
    this.camera.aspect = width / height;
    // Adapt vertical FOV on narrow portrait viewports so character & horizon never feel cropped
    const targetFov = width < height ? 68 : 54;
    if (Math.abs(this.camera.fov - targetFov) > 0.5) {
      this.camera.fov = targetFov;
    }
    this.camera.updateProjectionMatrix();
    this.post.resize(width, height, this.gameRenderer.renderer.getPixelRatio());
    return { width, height };
  }

  renderFrame(elapsed: number, focusPos: THREE.Vector3): void {
    const t0 = performance.now();
    this.gameRenderer.renderer.info.reset();
    this.lighting.update(elapsed, focusPos);
    this.shadows.follow(focusPos);

    if (!this.post.render()) {
      this.gameRenderer.renderer.render(this.sceneManager.scene, this.camera);
    }

    this.lastRenderMs = performance.now() - t0;
    this.lastDrawCalls = this.gameRenderer.renderer.info.render.calls;
    this.lastTriangles = this.gameRenderer.renderer.info.render.triangles;
  }

  dispose(): void {
    this.post.dispose();
  }
}
