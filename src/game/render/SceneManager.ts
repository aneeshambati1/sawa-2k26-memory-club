/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   SceneManager: Owns THREE.Scene, RoomEnvironment PMREM reflections,
   horizon-matched atmospheric fog, and active level root lifecycle.
   ========================================================================== */

import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export class SceneManager {
  public readonly scene: THREE.Scene;
  private pmremTex: THREE.Texture;
  private activeRoot: THREE.Object3D | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.pmremTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.pmremTex;
    this.scene.environmentIntensity = 0.72;
    pmrem.dispose();
  }

  setOutdoorAtmosphere(): void {
    this.scene.background = new THREE.Color(0xdce3e5);
    this.scene.fog = new THREE.FogExp2(0xdce3e5, 0.0022);
    this.scene.environmentIntensity = 0.48;
  }

  setIndoorAtmosphere(): void {
    this.scene.background = new THREE.Color(0x161c22);
    this.scene.fog = new THREE.FogExp2(0x161c22, 0.0068);
    this.scene.environmentIntensity = 0.44;
  }

  setLevelRoot(root: THREE.Object3D): void {
    if (this.activeRoot) {
      this.scene.remove(this.activeRoot);
    }
    this.activeRoot = root;
    this.scene.add(root);
  }

  addPersistent(obj: THREE.Object3D): void {
    this.scene.add(obj);
  }

  dispose(): void {
    if (this.activeRoot) {
      this.scene.remove(this.activeRoot);
      this.activeRoot = null;
    }
    this.pmremTex.dispose();
  }
}
