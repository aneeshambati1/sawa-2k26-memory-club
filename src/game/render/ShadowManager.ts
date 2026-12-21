/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   ShadowManager: Tight player-following shadow frustum snapped to texel
   increments to eliminate shadow swimming and deliver crisp soft contact
   shadows across campus and interior halls.
   ========================================================================== */

import * as THREE from "three";
import { QualityPreset } from "../types";

export class ShadowManager {
  private sun: THREE.DirectionalLight;
  private sunDir: THREE.Vector3;
  private frustumHalf = 64;
  private mapSize = 2048;

  constructor(sunLight: THREE.DirectionalLight, sunDirection: THREE.Vector3) {
    this.sun = sunLight;
    this.sunDir = sunDirection.clone().normalize();
    this.configureCamera();
  }

  private configureCamera(): void {
    const cam = this.sun.shadow.camera;
    cam.near = 10;
    cam.far = 220;
    cam.left = -this.frustumHalf;
    cam.right = this.frustumHalf;
    cam.top = this.frustumHalf;
    cam.bottom = -this.frustumHalf;
    cam.updateProjectionMatrix();
  }

  applyQuality(preset: QualityPreset, isSoftwareGl: boolean, isIndoor: boolean): void {
    if (isSoftwareGl || preset === QualityPreset.Performance) {
      this.sun.castShadow = false;
      return;
    }
    this.sun.castShadow = true;
    const nextSize = 2048;

    this.frustumHalf = isIndoor ? 36 : preset === QualityPreset.Quality ? 48 : 44;
    this.configureCamera();

    if (this.mapSize !== nextSize) {
      this.mapSize = nextSize;
      this.sun.shadow.mapSize.set(nextSize, nextSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /** Snaps shadow camera target to texel grid around the player to stop edge shimmer */
  follow(focusPos: THREE.Vector3): void {
    if (!this.sun.castShadow) return;
    const texelWorld = (this.frustumHalf * 2) / this.mapSize;
    const sx = Math.round(focusPos.x / texelWorld) * texelWorld;
    const sz = Math.round(focusPos.z / texelWorld) * texelWorld;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.target.updateMatrixWorld();
    this.sun.position.set(
      sx + this.sunDir.x * 86,
      this.sunDir.y * 86,
      sz + this.sunDir.z * 86,
    );
  }
}
