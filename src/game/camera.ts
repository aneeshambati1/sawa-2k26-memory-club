/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Refined Third-Person Camera Controller.
   Eliminates first-frame vertical pop, adds subtle over-the-shoulder offset,
   separate horizontal/vertical damping (heroic jumps without seasickness),
   raycast wall avoidance, dynamic sprint FOV, and smooth interaction framing.
   ========================================================================== */

import * as THREE from "three";
import { PhysicsWorld } from "./physics";

const _focusPos = new THREE.Vector3();
const _desiredCam = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _lookAt = new THREE.Vector3();
const _rightVec = new THREE.Vector3();

export class ThirdPersonCamera {
  public yaw = Math.PI; // Facing -Z (looking toward Registration Board from Arrival Terrace)
  public pitch = 0.22;
  public distance = 5.8;
  private currentPos = new THREE.Vector3(0, 12, 34);
  private currentLook = new THREE.Vector3(0, 2, 0);
  private smoothPivotY = 0.05;
  private initialized = false;

  // Cinematic flyover state
  private cinematicActive = false;
  private cinematicTime = 0;
  private readonly cinematicDuration = 5.2;

  // Optional framing override (Notice Board, Kiosk, Building inspection)
  private focusTarget: { pos: THREE.Vector3; look: THREE.Vector3; fov: number } | null = null;

  startOpeningCinematic(skip = false): void {
    if (skip) {
      this.cinematicActive = false;
      this.cinematicTime = this.cinematicDuration;
      this.initialized = false;
      return;
    }
    this.cinematicActive = true;
    this.cinematicTime = 0;
  }

  get isCinematic(): boolean {
    return this.cinematicActive;
  }

  setFocusOverride(pos: THREE.Vector3 | null, look: THREE.Vector3 | null, fov = 48): void {
    if (pos && look) {
      this.focusTarget = { pos: pos.clone(), look: look.clone(), fov };
    } else {
      this.focusTarget = null;
    }
  }

  applyLookInput(dx: number, dy: number, sensitivity: number): void {
    if (this.cinematicActive || this.focusTarget) return;
    const scale = 0.0042 * sensitivity;
    this.yaw -= dx * scale;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * scale, 0.04, 0.82);
  }

  private computeDesiredBehind(
    playerPos: THREE.Vector3,
    yaw: number,
    pitch: number,
    distance: number,
    pivotY: number,
    shoulderOffset: number,
    outCam: THREE.Vector3,
    outLook: THREE.Vector3,
  ): void {
    _rightVec.set(Math.cos(yaw), 0, -Math.sin(yaw));
    outLook.set(playerPos.x, pivotY + 1.56, playerPos.z).addScaledVector(_rightVec, shoulderOffset * 0.6);

    const hDist = Math.cos(pitch) * distance;
    const vDist = Math.sin(pitch) * distance;
    outCam
      .set(
        playerPos.x + Math.sin(yaw) * hDist,
        pivotY + 1.56 + vDist + 0.45,
        playerPos.z + Math.cos(yaw) * hDist,
      )
      .addScaledVector(_rightVec, shoulderOffset);
  }

  snapBehindPlayer(playerPos: THREE.Vector3, yaw: number, pitch = 0.22): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.smoothPivotY = playerPos.y;
    this.computeDesiredBehind(
      playerPos,
      this.yaw,
      this.pitch,
      this.distance,
      this.smoothPivotY,
      0.38,
      this.currentPos,
      this.currentLook,
    );
    this.initialized = true;
  }

  /** Hero framing while on the Title / Enter Campus screen (live animated 3D world!) */
  updateTitleOrbit(camera: THREE.PerspectiveCamera, elapsed: number, playerPos: THREE.Vector3, dt: number): void {
    const angle = Math.sin(elapsed * 0.14) * 0.38;
    const rad = 34;
    _desiredCam.set(Math.sin(angle) * rad, 9.8 + Math.sin(elapsed * 0.22) * 0.8, 12 + Math.cos(angle) * rad);
    _lookAt.set(0, 3.8, -22);
    if (!this.initialized) {
      this.currentPos.copy(_desiredCam);
      this.currentLook.copy(_lookAt);
      this.initialized = true;
    } else {
      this.currentPos.lerp(_desiredCam, 1 - Math.exp(-3.5 * dt));
      this.currentLook.lerp(_lookAt, 1 - Math.exp(-3.5 * dt));
    }
    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
    void playerPos;
  }

  update(
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    physics: PhysicsWorld,
    sprinting: boolean,
    isInterior: boolean,
    dt: number,
  ): boolean {
    let cinematicFinished = false;

    if (this.cinematicActive) {
      this.cinematicTime += dt;
      const u = Math.min(1, this.cinematicTime / this.cinematicDuration);

      if (u < 0.6) {
        const k = u / 0.6;
        const ke = k * k * (3 - 2 * k);
        const angle = THREE.MathUtils.lerp(-0.9, 0.18, ke);
        const rad = THREE.MathUtils.lerp(70, 24, ke);
        const h = THREE.MathUtils.lerp(27, 6.8, ke);
        _desiredCam.set(Math.sin(angle) * rad, h, -12 + Math.cos(angle) * rad);
        _lookAt.set(0, THREE.MathUtils.lerp(6.8, 2.2, ke), THREE.MathUtils.lerp(-30, 4.5, ke));
      } else {
        const k = (u - 0.6) / 0.4;
        const ke = k * k * (3 - 2 * k);
        const settleCam = _focusPos;
        const settleLook = new THREE.Vector3();
        this.computeDesiredBehind(playerPos, Math.PI, 0.22, 5.8, playerPos.y, 0.38, settleCam, settleLook);
        _desiredCam.set(
          THREE.MathUtils.lerp(Math.sin(0.18) * 24, settleCam.x, ke),
          THREE.MathUtils.lerp(6.8, settleCam.y, ke),
          THREE.MathUtils.lerp(-12 + Math.cos(0.18) * 24, settleCam.z, ke),
        );
        _lookAt.lerpVectors(new THREE.Vector3(0, 2.2, 4.5), settleLook, ke);
      }

      if (!this.initialized) {
        this.currentPos.copy(_desiredCam);
        this.currentLook.copy(_lookAt);
        this.initialized = true;
      } else {
        this.currentPos.lerp(_desiredCam, 1 - Math.exp(-7.0 * dt));
        this.currentLook.lerp(_lookAt, 1 - Math.exp(-7.0 * dt));
      }

      camera.position.copy(this.currentPos);
      camera.lookAt(this.currentLook);
      camera.fov = THREE.MathUtils.damp(camera.fov, 54, 5, dt);
      camera.updateProjectionMatrix();

      if (u >= 1) {
        this.cinematicActive = false;
        this.yaw = Math.PI;
        this.pitch = 0.22;
        this.smoothPivotY = playerPos.y;
        cinematicFinished = true;
      }
      return cinematicFinished;
    }

    if (this.focusTarget) {
      this.currentPos.lerp(this.focusTarget.pos, 1 - Math.exp(-7.0 * dt));
      this.currentLook.lerp(this.focusTarget.look, 1 - Math.exp(-7.5 * dt));
      camera.position.copy(this.currentPos);
      camera.lookAt(this.currentLook);
      camera.fov = THREE.MathUtils.damp(camera.fov, this.focusTarget.fov, 6, dt);
      camera.updateProjectionMatrix();
      return false;
    }

    const baseDist = isInterior ? 4.5 : 5.8;
    const shoulderOffset = isInterior ? 0.22 : 0.38;
    this.distance = THREE.MathUtils.damp(this.distance, sprinting ? baseDist + 0.95 : baseDist, 5.5, dt);

    // Softer vertical pivot damping prevents jarring camera bounces while jumping
    this.smoothPivotY = THREE.MathUtils.damp(this.smoothPivotY, playerPos.y, 7.2, dt);

    this.computeDesiredBehind(
      playerPos,
      this.yaw,
      this.pitch,
      this.distance,
      this.smoothPivotY,
      shoulderOffset,
      _desiredCam,
      _lookAt,
    );

    // Floor clearance check
    const floorAtCam = physics.sampleGround(_desiredCam.x, _desiredCam.z, _lookAt.y).y;
    if (_desiredCam.y < floorAtCam + 0.6) {
      _desiredCam.y = floorAtCam + 0.6;
    }

    // Raycast obstruction avoidance against walls/doors
    _rayDir.copy(_desiredCam).sub(_lookAt);
    const fullDist = _rayDir.length();
    if (fullDist > 0.1) {
      _rayDir.divideScalar(fullDist);
      const hitDist = physics.raycastWalls(_lookAt, _rayDir, fullDist);
      if (hitDist < fullDist) {
        const safe = Math.max(1.15, hitDist - 0.42);
        _desiredCam.copy(_lookAt).addScaledVector(_rayDir, safe);
      }
    }

    if (!this.initialized) {
      this.currentPos.copy(_desiredCam);
      this.currentLook.copy(_lookAt);
      this.initialized = true;
    } else {
      const followRate = isInterior ? 12 : 9.5;
      this.currentPos.lerp(_desiredCam, 1 - Math.exp(-followRate * dt));
      this.currentLook.lerp(_lookAt, 1 - Math.exp(-13 * dt));
    }

    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);

    const baseFov = camera.aspect < 1 ? 68 : 54;
    const targetFov = sprinting ? baseFov + 5 : baseFov;
    if (Math.abs(camera.fov - targetFov) > 0.04) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6.5, dt);
      camera.updateProjectionMatrix();
    }

    return false;
  }
}
