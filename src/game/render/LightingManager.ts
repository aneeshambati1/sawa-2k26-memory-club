/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   LightingManager: Physically balanced golden-afternoon outdoor rig with
   custom atmospheric GLSL sky dome, cool hemisphere fill, bounce rim light,
   and warm heritage museum interior lighting mode.
   ========================================================================== */

import * as THREE from "three";
import { createSkyDomeMaterial } from "./shaders";

export class LightingManager {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly skyDome: THREE.Mesh;
  public readonly sunDirection = new THREE.Vector3(0.56, 0.62, 0.55).normalize();
  private skyMat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, isSoftwareGl: boolean) {
    // Cool sky / warm stone bounce hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(0xb9d6ed, 0x7a6a51, 0.88);
    scene.add(this.hemiLight);

    // Warm golden-afternoon directional sun key (primary shadow caster)
    this.sunLight = new THREE.DirectionalLight(0xffeacc, 2.35);
    this.sunLight.position.copy(this.sunDirection).multiplyScalar(92);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 2.4;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Subtle cool sky back-rim light for architectural & character separation (no shadow)
    this.rimLight = new THREE.DirectionalLight(0x9dc2e0, 0.42);
    this.rimLight.position.set(-48, 28, -56);
    scene.add(this.rimLight);

    // Custom GLSL atmospheric sky dome
    this.skyMat = createSkyDomeMaterial(this.sunDirection);
    const skyGeo = new THREE.SphereGeometry(260, 32, 20);
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    scene.add(this.skyDome);
  }

  setOutdoorMode(): void {
    this.skyDome.visible = true;
    this.hemiLight.color.setHex(0xb3d1ea);
    this.hemiLight.groundColor.setHex(0x6e5f47);
    this.hemiLight.intensity = 0.68;
    this.sunLight.color.setHex(0xffedd0);
    this.sunLight.intensity = 2.65;
    this.rimLight.color.setHex(0x9dc2e0);
    this.rimLight.intensity = 0.36;
  }

  setIndoorMode(): void {
    this.skyDome.visible = false;
    this.hemiLight.color.setHex(0xd4cbb8);
    this.hemiLight.groundColor.setHex(0x4b3f33);
    this.hemiLight.intensity = 0.72;
    this.sunLight.color.setHex(0xffe2bc);
    this.sunLight.intensity = 0.82;
    this.rimLight.color.setHex(0x8aa8c2);
    this.rimLight.intensity = 0.35;
  }

  update(elapsed: number, focusPos: THREE.Vector3): void {
    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyDome.position.set(focusPos.x, 0, focusPos.z);
  }

  dispose(): void {
    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
  }
}
