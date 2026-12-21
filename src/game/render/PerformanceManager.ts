/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   PerformanceManager: Tracks rolling frame time, FPS, draw calls, triangles,
   and recommends adaptive pixel-ratio scaling in Auto quality mode.
   ========================================================================== */

import { QualityPreset } from "../types";

export class PerformanceManager {
  private accumTime = 0;
  private frames = 0;
  public fps = 60;
  public frameMs = 16.6;
  public adaptiveScale = 1.0;
  private lowFpsStreak = 0;
  private highFpsStreak = 0;

  sample(dt: number, preset: QualityPreset, isSoftwareGl: boolean): boolean {
    this.accumTime += dt;
    this.frames++;
    if (this.accumTime < 0.75) return false;

    this.frameMs = (this.accumTime / Math.max(1, this.frames)) * 1000;
    this.fps = Math.round(this.frames / this.accumTime);
    this.accumTime = 0;
    this.frames = 0;

    if (preset !== QualityPreset.Auto || isSoftwareGl) return false;

    // Gentle hysteresis that never degrades sharpness into a blurry viewport
    if (this.fps < 26) {
      this.lowFpsStreak++;
      this.highFpsStreak = 0;
      if (this.lowFpsStreak >= 4 && this.adaptiveScale > 0.85) {
        this.adaptiveScale = Math.max(0.85, +(this.adaptiveScale - 0.08).toFixed(2));
        this.lowFpsStreak = 0;
        return true;
      }
    } else if (this.fps > 48) {
      this.highFpsStreak++;
      this.lowFpsStreak = 0;
      if (this.highFpsStreak >= 6 && this.adaptiveScale < 1.0) {
        this.adaptiveScale = Math.min(1.0, +(this.adaptiveScale + 0.08).toFixed(2));
        this.highFpsStreak = 0;
        return true;
      }
    } else {
      this.lowFpsStreak = 0;
      this.highFpsStreak = 0;
    }
    return false;
  }
}
