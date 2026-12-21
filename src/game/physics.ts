/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Deterministic 60Hz Fixed-Timestep Capsule Physics & Collision Engine.
   Supports real gravity, ground detection, wall sliding, slopes/stairs,
   walkable elevated floors, raycast camera obstruction, and F3 wireframes.
   ========================================================================== */

import * as THREE from "three";

export interface BoxCollider {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  group: "world" | "prop" | "wall" | "door";
}

export interface CylinderCollider {
  id: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
  group: "world" | "prop" | "tree";
}

export interface RampCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height at low edge vs high edge along the specified axis */
  axis: "x" | "z";
  yStart: number;
  yEnd: number;
  surface: "stone" | "grass" | "marble";
}

export interface FloorSurface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  surface: "stone" | "grass" | "marble";
}

export class PhysicsWorld {
  public readonly fixedDt = 1 / 60;
  public readonly playerRadius = 0.42;
  public readonly playerHeight = 1.76;
  public readonly stepHeight = 0.55;
  public readonly gravity = -24.0;
  public readonly jumpVelocity = 8.4;

  private accumulator = 0;
  public boxes: BoxCollider[] = [];
  public cylinders: CylinderCollider[] = [];
  public ramps: RampCollider[] = [];
  public floors: FloorSurface[] = [];
  public worldBound = 98;
  public contactsThisStep = 0;
  public lastSurface: "stone" | "grass" | "marble" = "stone";
  public groundHeightFn: ((x: number, z: number) => number) | null = null;
  public surfaceFn: ((x: number, z: number) => "stone" | "grass" | "marble") | null = null;

  private debugGroup: THREE.Group | null = null;

  clear(): void {
    this.boxes = [];
    this.cylinders = [];
    this.ramps = [];
    this.floors = [];
    this.accumulator = 0;
    this.contactsThisStep = 0;
    this.groundHeightFn = null;
    this.surfaceFn = null;
    if (this.debugGroup) {
      this.debugGroup.parent?.remove(this.debugGroup);
      this.disposeDebugGroup();
    }
  }

  addBox(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    id = "box",
    group: BoxCollider["group"] = "wall",
  ): void {
    this.boxes.push({
      id,
      minX: x - w / 2,
      maxX: x + w / 2,
      minY: y - h / 2,
      maxY: y + h / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      group,
    });
  }

  addFloorBox(
    x: number,
    yTop: number,
    z: number,
    w: number,
    d: number,
    surface: "stone" | "grass" | "marble" = "marble",
  ): void {
    this.floors.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      y: yTop,
      surface,
    });
  }

  addRamp(ramp: RampCollider): void {
    this.ramps.push(ramp);
  }

  addCylinder(
    x: number,
    z: number,
    radius: number,
    height: number,
    minY = 0,
    id = "cyl",
    group: CylinderCollider["group"] = "tree",
  ): void {
    this.cylinders.push({ id, x, z, radius, minY, maxY: minY + height, group });
  }

  get colliderCount(): number {
    return this.boxes.length + this.cylinders.length + this.ramps.length + this.floors.length;
  }

  sampleGround(x: number, z: number, currentY: number): { y: number; surface: "stone" | "grass" | "marble" } {
    let bestY = this.groundHeightFn ? this.groundHeightFn(x, z) : 0;
    let bestSurface: "stone" | "grass" | "marble" = this.surfaceFn ? this.surfaceFn(x, z) : "grass";

    const maxReach = currentY + this.stepHeight + 0.12;

    for (const fl of this.floors) {
      if (x >= fl.minX && x <= fl.maxX && z >= fl.minZ && z <= fl.maxZ) {
        if (fl.y <= maxReach && fl.y >= bestY) {
          bestY = fl.y;
          bestSurface = fl.surface;
        }
      }
    }

    for (const r of this.ramps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        const t =
          r.axis === "x"
            ? (x - r.minX) / Math.max(0.001, r.maxX - r.minX)
            : (z - r.minZ) / Math.max(0.001, r.maxZ - r.minZ);
        const clamped = Math.max(0, Math.min(1, t));
        const ry = r.yStart + (r.yEnd - r.yStart) * clamped;
        if (ry <= maxReach && ry >= bestY) {
          bestY = ry;
          bestSurface = r.surface;
        }
      }
    }

    // Allow standing atop solid low box colliders (benches/plinths) if stepping onto them
    for (const b of this.boxes) {
      if (
        x >= b.minX - this.playerRadius * 0.4 &&
        x <= b.maxX + this.playerRadius * 0.4 &&
        z >= b.minZ - this.playerRadius * 0.4 &&
        z <= b.maxZ + this.playerRadius * 0.4
      ) {
        if (b.maxY <= maxReach && b.maxY > bestY) {
          bestY = b.maxY;
          bestSurface = "stone";
        }
      }
    }

    return { y: bestY, surface: bestSurface };
  }

  /** Fixed 60Hz accumulator step runner */
  step(
    rawDt: number,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    state: { grounded: boolean },
    onFixedTick: (dt: number) => void,
  ): void {
    const clampedDt = Math.min(0.05, Math.max(0, rawDt));
    this.accumulator += clampedDt;
    while (this.accumulator >= this.fixedDt) {
      onFixedTick(this.fixedDt);
      this.integratePlayer(playerPos, playerVel, state, this.fixedDt);
      this.accumulator -= this.fixedDt;
    }
  }

  private integratePlayer(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    state: { grounded: boolean },
    dt: number,
  ): void {
    this.contactsThisStep = 0;

    // Horizontal motion
    pos.x += vel.x * dt;
    pos.z += vel.z * dt;

    // World bounds clamp
    const limit = this.worldBound - this.playerRadius;
    if (pos.x < -limit) {
      pos.x = -limit;
      vel.x = 0;
      this.contactsThisStep++;
    } else if (pos.x > limit) {
      pos.x = limit;
      vel.x = 0;
      this.contactsThisStep++;
    }
    if (pos.z < -limit) {
      pos.z = -limit;
      vel.z = 0;
      this.contactsThisStep++;
    } else if (pos.z > limit) {
      pos.z = limit;
      vel.z = 0;
      this.contactsThisStep++;
    }

    // Iterative wall sliding against boxes & cylinders (2 passes for crisp corners)
    for (let pass = 0; pass < 2; pass++) {
      this.resolveHorizontalBoxes(pos, vel);
      this.resolveHorizontalCylinders(pos, vel);
    }

    // Vertical gravity & ground snapping
    vel.y += this.gravity * dt;
    pos.y += vel.y * dt;

    const ground = this.sampleGround(pos.x, pos.z, pos.y);
    this.lastSurface = ground.surface;

    if (pos.y <= ground.y) {
      pos.y = ground.y;
      if (vel.y < 0) vel.y = 0;
      state.grounded = true;
    } else if (state.grounded && pos.y - ground.y <= 0.28 && vel.y <= 0) {
      // Smoothly glue to downward stairs/slopes
      pos.y = ground.y;
      vel.y = 0;
      state.grounded = true;
    } else {
      state.grounded = false;
    }
  }

  private resolveHorizontalBoxes(pos: THREE.Vector3, vel: THREE.Vector3): void {
    const r = this.playerRadius;
    const pBottom = pos.y + this.stepHeight; // Ignore low steps/plinths below stepHeight
    const pTop = pos.y + this.playerHeight;

    for (const b of this.boxes) {
      if (b.maxY <= pBottom || b.minY >= pTop) continue;

      const closestX = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < r * r) {
        this.contactsThisStep++;
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const push = r - dist;
          pos.x += nx * push;
          pos.z += nz * push;
          const vn = vel.x * nx + vel.z * nz;
          if (vn < 0) {
            vel.x -= nx * vn;
            vel.z -= nz * vn;
          }
        } else {
          // Player center is inside box — push out nearest axis
          const dl = Math.abs(pos.x - b.minX);
          const dr = Math.abs(b.maxX - pos.x);
          const dt = Math.abs(pos.z - b.minZ);
          const db = Math.abs(b.maxZ - pos.z);
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) { pos.x = b.minX - r; vel.x = Math.min(0, vel.x); }
          else if (m === dr) { pos.x = b.maxX + r; vel.x = Math.max(0, vel.x); }
          else if (m === dt) { pos.z = b.minZ - r; vel.z = Math.min(0, vel.z); }
          else { pos.z = b.maxZ + r; vel.z = Math.max(0, vel.z); }
        }
      }
    }
  }

  private resolveHorizontalCylinders(pos: THREE.Vector3, vel: THREE.Vector3): void {
    const pTop = pos.y + this.playerHeight;
    for (const c of this.cylinders) {
      if (c.maxY <= pos.y + 0.1 || c.minY >= pTop) continue;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minDist = this.playerRadius + c.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 1e-6) {
        this.contactsThisStep++;
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        pos.x = c.x + nx * minDist;
        pos.z = c.z + nz * minDist;
        const vn = vel.x * nx + vel.z * nz;
        if (vn < 0) {
          vel.x -= nx * vn;
          vel.z -= nz * vn;
        }
      }
    }
  }

  /** Ray-AABB distance check for camera collision avoidance (never clips through walls) */
  raycastWalls(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number {
    let closest = maxDist;
    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
    const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9;
    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;

    for (const b of this.boxes) {
      if (b.group !== "wall" && b.group !== "door") continue;
      const t1 = (b.minX - origin.x) * invX;
      const t2 = (b.maxX - origin.x) * invX;
      const t3 = (b.minY - origin.y) * invY;
      const t4 = (b.maxY - origin.y) * invY;
      const t5 = (b.minZ - origin.z) * invZ;
      const t6 = (b.maxZ - origin.z) * invZ;

      const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
      const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));
      if (tmax >= 0 && tmin <= tmax && tmin > 0.1 && tmin < closest) {
        closest = tmin;
      }
    }
    return closest;
  }

  /** Builds or toggles developer F3 wireframe collision visualizers */
  setDebugVisible(scene: THREE.Scene, visible: boolean): void {
    if (!visible) {
      if (this.debugGroup) this.debugGroup.visible = false;
      return;
    }
    if (!this.debugGroup) {
      this.debugGroup = new THREE.Group();
      this.debugGroup.name = "physics_debug";
      const wallMat = new THREE.MeshBasicMaterial({ color: 0xff6b6b, wireframe: true, transparent: true, opacity: 0.55 });
      const propMat = new THREE.MeshBasicMaterial({ color: 0xf7b731, wireframe: true, transparent: true, opacity: 0.55 });
      const rampMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.6 });

      for (const b of this.boxes) {
        const g = new THREE.BoxGeometry(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
        const m = new THREE.Mesh(g, b.group === "wall" ? wallMat : propMat);
        m.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
        this.debugGroup.add(m);
      }
      for (const c of this.cylinders) {
        const g = new THREE.CylinderGeometry(c.radius, c.radius, c.maxY - c.minY, 10, 1, true);
        const m = new THREE.Mesh(g, propMat);
        m.position.set(c.x, c.minY + (c.maxY - c.minY) / 2, c.z);
        this.debugGroup.add(m);
      }
      for (const r of this.ramps) {
        const g = new THREE.BoxGeometry(r.maxX - r.minX, Math.max(0.15, Math.abs(r.yEnd - r.yStart)), r.maxZ - r.minZ);
        const m = new THREE.Mesh(g, rampMat);
        m.position.set((r.minX + r.maxX) / 2, (r.yStart + r.yEnd) / 2, (r.minZ + r.maxZ) / 2);
        this.debugGroup.add(m);
      }
      scene.add(this.debugGroup);
    }
    this.debugGroup.visible = true;
  }

  private disposeDebugGroup(): void {
    if (!this.debugGroup) return;
    const mats = new Set<THREE.Material>();
    this.debugGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else mats.add(obj.material);
      }
    });
    mats.forEach((m) => m.dispose());
    this.debugGroup = null;
  }
}
