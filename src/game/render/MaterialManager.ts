/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   MaterialManager: Centralized PBR material library & lifecycle tracker.
   Converts procedural bump heightfields into real tangent-space normal maps
   for physically grounded stone, wood, roof slate, and polished marble.
   ========================================================================== */

import * as THREE from "three";

/** Converts a grayscale height canvas into a tangent-space normal DataTexture */
export function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength = 1.6,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 4,
): THREE.DataTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const ctx = heightCanvas.getContext("2d");
  const src = ctx ? ctx.getImageData(0, 0, w, h).data : new Uint8ClampedArray(w * h * 4);
  const out = new Uint8Array(w * h * 4);

  const sample = (x: number, y: number): number => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const d = sample(x, y + 1);
      const u = sample(x, y - 1);
      let nx = (l - r) * strength;
      let ny = (d - u) * strength;
      let nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const i = (y * w + x) * 4;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class MaterialManager {
  private cache = new Map<string, THREE.Material>();
  private ownedTextures: THREE.Texture[] = [];

  getOrCreate<T extends THREE.Material>(key: string, factory: () => T): T {
    const hit = this.cache.get(key);
    if (hit) return hit as T;
    const mat = factory();
    this.cache.set(key, mat);
    return mat;
  }

  normalFromBump(bumpTex: THREE.CanvasTexture | undefined, strength = 1.8, anisotropy = 4): THREE.DataTexture | undefined {
    if (!bumpTex || !(bumpTex.image instanceof HTMLCanvasElement)) return undefined;
    const nTex = heightCanvasToNormalTexture(
      bumpTex.image,
      strength,
      bumpTex.repeat.x,
      bumpTex.repeat.y,
      anisotropy,
    );
    this.ownedTextures.push(nTex);
    return nTex;
  }

  createBrushedBrass(key = "brushed_brass"): THREE.MeshPhysicalMaterial {
    return this.getOrCreate(
      key,
      () =>
        new THREE.MeshPhysicalMaterial({
          color: 0xcfaa5c,
          metalness: 0.9,
          roughness: 0.24,
          clearcoat: 0.18,
          clearcoatRoughness: 0.35,
        }),
    );
  }

  createVerdigrisCopper(key = "verdigris_copper"): THREE.MeshPhysicalMaterial {
    return this.getOrCreate(
      key,
      () =>
        new THREE.MeshPhysicalMaterial({
          color: 0x4b7d6f,
          metalness: 0.52,
          roughness: 0.44,
          clearcoat: 0.12,
        }),
    );
  }

  createArchitecturalGlass(
    map: THREE.Texture,
    key = "arch_glass",
  ): THREE.MeshPhysicalMaterial {
    return this.getOrCreate(
      key,
      () =>
        new THREE.MeshPhysicalMaterial({
          map,
          color: 0x9cb4c4,
          metalness: 0.22,
          roughness: 0.12,
          clearcoat: 1.0,
          clearcoatRoughness: 0.08,
          reflectivity: 0.9,
          emissive: 0x3b2a14,
          emissiveIntensity: 0.32,
        }),
    );
  }

  disposeLevelMaterials(prefix: string): void {
    for (const [k, m] of this.cache.entries()) {
      if (k.startsWith(prefix)) {
        m.dispose();
        this.cache.delete(k);
      }
    }
  }

  disposeAll(): void {
    this.cache.forEach((m) => m.dispose());
    this.cache.clear();
    this.ownedTextures.forEach((t) => t.dispose());
    this.ownedTextures = [];
  }
}
