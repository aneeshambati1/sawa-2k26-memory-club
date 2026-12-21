/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Swept circle-vs-AABB & circle-vs-cylinder collision solver with smooth
   wall sliding, surface detection, and elevation queries. Zero stuck states.
   ========================================================================== */

import { MOVEMENT, WORLD_POS } from "../constants";

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  tag?: string;
}

export interface CylCollider {
  x: number;
  z: number;
  r: number;
  maxY: number;
  tag?: string;
}

export interface ElevationZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  surface: "stone" | "marble" | "grass" | "asphalt" | "wood";
}

export interface ElevationRamp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yAtMinZ: number;
  yAtMaxZ: number;
  surface: "stone" | "marble" | "grass" | "asphalt" | "wood";
}

export class CampusPhysics {
  private boxes: BoxCollider[] = [];
  private cyls: CylCollider[] = [];
  private zones: ElevationZone[] = [];
  private ramps: ElevationRamp[] = [];

  addBox(cx: number, cz: number, sx: number, sz: number, maxY = 8, tag?: string): void {
    this.boxes.push({
      minX: cx - sx * 0.5,
      maxX: cx + sx * 0.5,
      minZ: cz - sz * 0.5,
      maxZ: cz + sz * 0.5,
      maxY,
      tag,
    });
  }

  addCyl(x: number, z: number, r: number, maxY = 8, tag?: string): void {
    this.cyls.push({ x, z, r, maxY, tag });
  }

  addZone(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    y: number,
    surface: ElevationZone["surface"],
  ): void {
    this.zones.push({ minX, maxX, minZ, maxZ, y, surface });
  }

  addRamp(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    yAtMinZ: number,
    yAtMaxZ: number,
    surface: ElevationRamp["surface"],
  ): void {
    if (maxX <= minX || maxZ <= minZ) throw new Error("Ramp bounds must have positive width and length.");
    this.ramps.push({ minX, maxX, minZ, maxZ, yAtMinZ, yAtMaxZ, surface });
  }

  private rampHeightAt(ramp: ElevationRamp, z: number): number {
    const t = Math.max(0, Math.min(1, (z - ramp.minZ) / (ramp.maxZ - ramp.minZ)));
    return ramp.yAtMinZ + (ramp.yAtMaxZ - ramp.yAtMinZ) * t;
  }

  groundHeightAt(x: number, z: number): number {
    let highest = 0;
    for (const zDef of this.zones) {
      if (x >= zDef.minX && x <= zDef.maxX && z >= zDef.minZ && z <= zDef.maxZ) {
        if (zDef.y > highest) highest = zDef.y;
      }
    }
    for (const ramp of this.ramps) {
      if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
        highest = Math.max(highest, this.rampHeightAt(ramp, z));
      }
    }
    return highest;
  }

  surfaceAt(x: number, z: number): ElevationZone["surface"] {
    let surf: ElevationZone["surface"] = "grass";
    let bestY = -1;
    for (const zDef of this.zones) {
      if (x >= zDef.minX && x <= zDef.maxX && z >= zDef.minZ && z <= zDef.maxZ) {
        if (zDef.y >= bestY) {
          bestY = zDef.y;
          surf = zDef.surface;
        }
      }
    }
    for (const ramp of this.ramps) {
      if (x >= ramp.minX && x <= ramp.maxX && z >= ramp.minZ && z <= ramp.maxZ) {
        const rampY = this.rampHeightAt(ramp, z);
        if (rampY >= bestY) {
          bestY = rampY;
          surf = ramp.surface;
        }
      }
    }
    // Promenade walkway check
    if (bestY < 0 && surf === "grass" && Math.abs(x) <= 5.8 && z >= -18 && z <= 42) return "asphalt";
    if (bestY < 0 && surf === "grass" && Math.hypot(x - WORLD_POS.memoryWall.x, z - WORLD_POS.memoryWall.z) < 18) return "stone";
    return surf;
  }

  /** Resolves player XZ penetration with iterative wall-sliding */
  resolveHorizontal(pos: { x: number; y: number; z: number }, radius: number = MOVEMENT.playerRadius): void {
    // Clamp outer perimeter
    const b = MOVEMENT.worldBound;
    if (pos.x < -b) pos.x = -b;
    if (pos.x > b) pos.x = b;
    if (pos.z < -b) pos.z = -b;
    if (pos.z > b) pos.z = b;

    for (let iter = 0; iter < 3; iter++) {
      // Boxes
      for (const box of this.boxes) {
        if (pos.y > box.maxY - 0.1) continue;
        const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const dSq = dx * dx + dz * dz;
        if (dSq >= radius * radius) continue;

        if (dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const push = radius - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        } else {
          // Inside box fallback: push out along nearest edge
          const dL = Math.abs(pos.x - box.minX);
          const dR = Math.abs(box.maxX - pos.x);
          const dT = Math.abs(pos.z - box.minZ);
          const dB = Math.abs(box.maxZ - pos.z);
          const m = Math.min(dL, dR, dT, dB);
          if (m === dL) pos.x = box.minX - radius;
          else if (m === dR) pos.x = box.maxX + radius;
          else if (m === dT) pos.z = box.minZ - radius;
          else pos.z = box.maxZ + radius;
        }
      }

      // Cylinders
      for (const cyl of this.cyls) {
        if (pos.y > cyl.maxY - 0.1) continue;
        const dx = pos.x - cyl.x;
        const dz = pos.z - cyl.z;
        const minD = radius + cyl.r;
        const dSq = dx * dx + dz * dz;
        if (dSq >= minD * minD) continue;
        const d = Math.sqrt(Math.max(1e-6, dSq));
        const push = minD - d;
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      }
    }
  }

  /** Line-of-sight pull-in for camera arm against major solid structures */
  clipCamera(
    origin: { x: number; y: number; z: number },
    desired: { x: number; y: number; z: number },
  ): { x: number; y: number; z: number } {
    const steps = 8;
    const pad = 0.25;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = origin.x + (desired.x - origin.x) * t;
      const sy = origin.y + (desired.y - origin.y) * t;
      const sz = origin.z + (desired.z - origin.z) * t;
      for (const box of this.boxes) {
        if (sy > box.maxY) continue;
        if (sx > box.minX - pad && sx < box.maxX + pad && sz > box.minZ - pad && sz < box.maxZ + pad) {
          const safeT = Math.max(0.18, (i - 1) / steps);
          return {
            x: origin.x + (desired.x - origin.x) * safeT,
            y: origin.y + (desired.y - origin.y) * safeT,
            z: origin.z + (desired.z - origin.z) * safeT,
          };
        }
      }
    }
    return desired;
  }
}
