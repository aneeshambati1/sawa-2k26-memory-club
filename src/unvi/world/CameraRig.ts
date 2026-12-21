/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Responsive Third-Person Chase Camera:
   - +25% baseline sensitivity over v1 (adjustable independently in Settings)
   - Smooth exponential damping & sprint FOV widening
   - Wall collision pull-in against campus structures
   - Cinematic opening framing looking straight down Promenade to Memory Wall
   ========================================================================== */

import * as THREE from "three";
import { CampusPhysics } from "./Physics";

const _targetPos = new THREE.Vector3();
const _desiredCam = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();

export class CameraRig {
  public yaw = 0;       // 0 looks north (-Z) directly at Memory Wall!
  public pitch = 0.24;  // gentle downward hero angle
  public distance = 5.6;

  private smoothPos = new THREE.Vector3(0, 3.2, 34);
  private smoothLook = new THREE.Vector3(0, 2.0, 20);
  private initialized = false;

  addInput(dx: number, dy: number, sensitivity: number): void {
    const scale = 0.0052 * sensitivity; // responsive baseline (~25% higher than v1)
    this.yaw -= dx * scale;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * scale * 0.85, -0.22, 0.92);
  }

  snap(): void {
    this.initialized = false;
  }

  /** Smooth cinematic camera sweep during the Opening Title screen */
  updateOpening(camera: THREE.PerspectiveCamera, elapsed: number, dt: number): void {
    const swayX = Math.sin(elapsed * 0.22) * 2.4;
    const swayY = Math.cos(elapsed * 0.18) * 0.35;
    _desiredCam.set(swayX, 3.1 + swayY, 33.8 + Math.sin(elapsed * 0.14) * 1.1);
    _lookTarget.set(0, 2.8, 2); // Frames protagonist, fountain, AND Memory Wall monument!
    const k = 1 - Math.exp(-3.2 * dt);
    if (!this.initialized) {
      this.smoothPos.copy(_desiredCam);
      this.smoothLook.copy(_lookTarget);
      this.initialized = true;
    } else {
      this.smoothPos.lerp(_desiredCam, k);
      this.smoothLook.lerp(_lookTarget, k);
    }
    camera.position.copy(this.smoothPos);
    camera.lookAt(this.smoothLook);
    const targetFov = camera.aspect < 1 ? 66 : 52;
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, k);
    camera.updateProjectionMatrix();
  }

  updateFollow(
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    isSprinting: boolean,
    horizSpeed: number,
    physics: CampusPhysics,
    dt: number,
    panelOpen: boolean,
  ): void {
    const distTarget = panelOpen ? 4.4 : isSprinting && horizSpeed > 3.2 ? 6.15 : 5.4;
    this.distance = THREE.MathUtils.damp(this.distance, distTarget, 5.5, dt);

    // Subtle right-shoulder offset for polished adventure-game composition
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const cosP = Math.cos(this.pitch);
    const sinP = Math.sin(this.pitch);

    const shoulderRight = panelOpen ? 0.55 : 0.32;
    _targetPos.set(
      playerPos.x + cosY * shoulderRight,
      playerPos.y + 1.62,
      playerPos.z - sinY * shoulderRight,
    );

    _desiredCam.set(
      _targetPos.x + sinY * cosP * this.distance,
      _targetPos.y + sinP * this.distance + 0.55,
      _targetPos.z + cosY * cosP * this.distance,
    );

    // Prevent camera from diving below ground
    const groundAtCam = physics.groundHeightAt(_desiredCam.x, _desiredCam.z);
    if (_desiredCam.y < groundAtCam + 0.65) _desiredCam.y = groundAtCam + 0.65;

    // Pull in gracefully against solid walls/pillars
    const clipped = physics.clipCamera(_targetPos, _desiredCam);
    _desiredCam.set(clipped.x, clipped.y, clipped.z);

    const dampK = 1 - Math.exp(-12.5 * dt);
    if (!this.initialized) {
      this.smoothPos.copy(_desiredCam);
      this.smoothLook.copy(_targetPos);
      this.initialized = true;
    } else {
      this.smoothPos.lerp(_desiredCam, dampK);
      this.smoothLook.lerp(_targetPos, 1 - Math.exp(-16 * dt));
    }

    camera.position.copy(this.smoothPos);
    camera.lookAt(this.smoothLook);

    const baseFov = camera.aspect < 1 ? 66 : 54;
    const sprintBoost = isSprinting && horizSpeed > 3.2 ? 7 : 0;
    const desiredFov = baseFov + sprintBoost;
    if (Math.abs(camera.fov - desiredFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, desiredFov, 1 - Math.exp(-6 * dt));
      camera.updateProjectionMatrix();
    }
  }
}
