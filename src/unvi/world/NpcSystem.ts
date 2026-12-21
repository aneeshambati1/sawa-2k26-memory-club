/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE
   Background Campus NPC System:
   - Loads verified rigged /models/student.glb via SkeletonUtils.clone
   - Per-instance outfit color & scale variety (12 distinct campus citizens)
   - Multi-behavior state machine:
     1) Scenic path walkers (Arrival sides, Boulevard, Courtyard, Benz, Novotel)
     2) Conversing pairs (idle / headShake / interact gesture loops)
     3) Plaque & Memory Wall readers (stationed off-axis, never blocking!)
     4) Museum interior visitor (off-center gallery flank)
   - Obstacle avoidance via CampusPhysics + player personal space + NPC separation
   - Smooth yaw turning, stride-locked walk speed, and distance mixer LOD
   ========================================================================== */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { CampusPhysics } from "./Physics";

export type NpcBehavior = "walker" | "converse" | "reader" | "museum_visitor";
export type NpcAnimClip = "idle" | "walk" | "interact" | "headShake";

export interface SteerInput {
  pos: { x: number; z: number };
  target: { x: number; z: number };
  otherNpcs: ReadonlyArray<{ x: number; z: number }>;
  playerPos?: { x: number; z: number } | null;
  speed: number;
}

export interface SteerResult {
  vx: number;
  vz: number;
  distToTarget: number;
  yieldingToPlayer: boolean;
}

/** Pure steering & separation helper (unit-tested with node:test) */
export function computeNpcSteerStep(input: SteerInput): SteerResult {
  const dx = input.target.x - input.pos.x;
  const dz = input.target.z - input.pos.z;
  const distToTarget = Math.hypot(dx, dz);

  if (distToTarget < 0.001) {
    return { vx: 0, vz: 0, distToTarget: 0, yieldingToPlayer: false };
  }

  let dirX = dx / distToTarget;
  let dirZ = dz / distToTarget;

  // Player personal-space politeness: slow/yield inside 1.2m, steer around inside 2.1m
  let yieldingToPlayer = false;
  if (input.playerPos) {
    const px = input.pos.x - input.playerPos.x;
    const pz = input.pos.z - input.playerPos.z;
    const pd = Math.hypot(px, pz);
    if (pd < 1.15) {
      yieldingToPlayer = true;
      return { vx: 0, vz: 0, distToTarget, yieldingToPlayer };
    }
    if (pd < 2.2 && pd > 1e-4) {
      const rep = (2.2 - pd) / 2.2;
      const nx = px / pd;
      const nz = pz / pd;
      // Add radial push + gentle perpendicular tangent so NPC arcs gracefully around player
      dirX += (nx * 1.4 - nz * 0.65) * rep;
      dirZ += (nz * 1.4 + nx * 0.65) * rep;
    }
  }

  // NPC-to-NPC separation inside 1.45m so crowds never clip or stack
  for (const other of input.otherNpcs) {
    const ox = input.pos.x - other.x;
    const oz = input.pos.z - other.z;
    const od = Math.hypot(ox, oz);
    if (od > 1e-4 && od < 1.45) {
      const w = (1.45 - od) / 1.45;
      dirX += (ox / od) * w * 1.35;
      dirZ += (oz / od) * w * 1.35;
    }
  }

  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-4) return { vx: 0, vz: 0, distToTarget, yieldingToPlayer };
  return {
    vx: (dirX / len) * input.speed,
    vz: (dirZ / len) * input.speed,
    distToTarget,
    yieldingToPlayer,
  };
}

export function shortestAngleLerp(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, Math.max(0, alpha));
}

interface NpcSpec {
  id: string;
  behavior: NpcBehavior;
  tint: string;
  scale: number;
  speed: number;
  points: Array<[number, number]>;
  lookTarget?: [number, number];
}

interface NpcActor {
  id: string;
  behavior: NpcBehavior;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<NpcAnimClip, THREE.AnimationAction>>;
  activeClip: NpcAnimClip;
  waypoints: THREE.Vector3[];
  wpIndex: number;
  lookTarget: THREE.Vector3 | null;
  speed: number;
  pauseTimer: number;
  emoteTimer: number;
  lodAccum: number;
  lodStep: number;
}

const NPC_SPECS: NpcSpec[] = [
  // 5 Walkers along clean perimeter lanes (keep central spawn z=28 sightline completely open!)
  {
    id: "walker_west_promenade",
    behavior: "walker",
    tint: "#7a3040",
    scale: 1.01,
    speed: 1.48,
    points: [[-5.6, 25], [-5.6, 12], [-10.5, 6], [-5.6, 8]],
  },
  {
    id: "walker_east_promenade",
    behavior: "walker",
    tint: "#435368",
    scale: 0.98,
    speed: 1.54,
    points: [[5.6, 12], [5.6, 25], [10.5, 11], [5.6, 9]],
  },
  {
    id: "walker_west_boulevard",
    behavior: "walker",
    tint: "#8e6d53",
    scale: 1.03,
    speed: 1.45,
    points: [[-15, 2.5], [-28, 2.5], [-28, 8.5], [-16, 6.5]],
  },
  {
    id: "walker_east_boulevard",
    behavior: "walker",
    tint: "#586b54",
    scale: 0.99,
    speed: 1.5,
    points: [[16, 2.5], [28, 2.5], [26, -12], [18, -4]],
  },
  {
    id: "walker_courtyard_north",
    behavior: "walker",
    tint: "#a8747f",
    scale: 0.96,
    speed: 1.38,
    points: [[-12, -16], [12, -16], [14, -23], [-14, -23]],
  },

  // 2 Conversing Pairs (4 NPCs) placed cleanly off walkways facing each other
  {
    id: "converse_sw_a",
    behavior: "converse",
    tint: "#61443a",
    scale: 1.02,
    speed: 0,
    points: [[-11.8, 15.2]],
    lookTarget: [-10.3, 15.8],
  },
  {
    id: "converse_sw_b",
    behavior: "converse",
    tint: "#c29c76",
    scale: 0.97,
    speed: 0,
    points: [[-10.3, 15.8]],
    lookTarget: [-11.8, 15.2],
  },
  {
    id: "converse_ne_a",
    behavior: "converse",
    tint: "#4d3842",
    scale: 1.04,
    speed: 0,
    points: [[20.5, -21.0]],
    lookTarget: [21.9, -20.4],
  },
  {
    id: "converse_ne_b",
    behavior: "converse",
    tint: "#7d6858",
    scale: 0.96,
    speed: 0,
    points: [[21.9, -20.4]],
    lookTarget: [20.5, -21.0],
  },

  // 2 Plaque / Landmark Viewers (standing aside from Memory Wall & Benz Circle without blocking interaction)
  {
    id: "reader_wall_east",
    behavior: "reader",
    tint: "#693b47",
    scale: 1.0,
    speed: 0,
    points: [[11.8, 6.2]],
    lookTarget: [9.5, 1.5],
  },
  {
    id: "reader_benz",
    behavior: "reader",
    tint: "#4a5b52",
    scale: 1.02,
    speed: 0,
    points: [[-31.5, 11.2]],
    lookTarget: [-30.0, 8.5],
  },

  // 1 Museum Gallery Visitor standing along west gallery margin
  {
    id: "museum_visitor_west",
    behavior: "museum_visitor",
    tint: "#7e5d66",
    scale: 0.98,
    speed: 0,
    points: [[-6.8, -31.5]],
    lookTarget: [-9.5, -31.5],
  },
];

export class CampusNpcSystem {
  private actors: NpcActor[] = [];
  private disposables: Array<{ dispose(): void }> = [];
  private loaded = false;

  async load(parentGroup: THREE.Group, physics: CampusPhysics): Promise<void> {
    if (this.loaded) return;
    const loader = new GLTFLoader();
    try {
      const gltf = await loader.loadAsync("/models/student.glb");
      const walkClip = THREE.AnimationClip.findByName(gltf.animations, "walk");
      const idleClip = THREE.AnimationClip.findByName(gltf.animations, "idle");
      const interactClip = THREE.AnimationClip.findByName(gltf.animations, "interact");
      const headShakeClip = THREE.AnimationClip.findByName(gltf.animations, "headShake");

      NPC_SPECS.forEach((spec, idx) => {
        const clone = SkeletonUtils.clone(gltf.scene) as THREE.Group;
        clone.name = `NPC_${spec.id}`;
        clone.scale.setScalar(spec.scale);

        const startX = spec.points[0][0];
        const startZ = spec.points[0][1];
        const startPos = { x: startX, y: physics.groundHeightAt(startX, startZ), z: startZ };
        physics.resolveHorizontal(startPos, 0.45);
        clone.position.set(startPos.x, physics.groundHeightAt(startPos.x, startPos.z), startPos.z);

        const tintColor = new THREE.Color(spec.tint);
        clone.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            m.frustumCulled = false;
            if (m.material) {
              // Clone material per NPC so each citizen has a distinct outfit tone
              const clonedMat = (m.material as THREE.MeshStandardMaterial).clone();
              clonedMat.color.lerp(tintColor, 0.42);
              clonedMat.metalness = 0.04;
              clonedMat.roughness = 0.84;
              clonedMat.envMapIntensity = 0.46;
              m.material = clonedMat;
              this.disposables.push(clonedMat);
            }
          }
        });

        const mixer = new THREE.AnimationMixer(clone);
        const actions: Partial<Record<NpcAnimClip, THREE.AnimationAction>> = {};
        if (idleClip) actions.idle = mixer.clipAction(idleClip);
        if (walkClip) actions.walk = mixer.clipAction(walkClip);
        if (interactClip) actions.interact = mixer.clipAction(interactClip);
        if (headShakeClip) actions.headShake = mixer.clipAction(headShakeClip);

        const initialClip: NpcAnimClip = spec.behavior === "walker" ? "walk" : "idle";
        const initialAction = actions[initialClip] || actions.idle;
        if (initialAction) {
          initialAction.play();
          initialAction.time = (idx * 0.47) % Math.max(0.5, initialAction.getClip().duration || 1);
          if (initialClip === "walk") {
            initialAction.timeScale = THREE.MathUtils.clamp(spec.speed / 1.55, 0.75, 1.35);
          }
        }

        const waypoints = spec.points.map(([x, z]) => new THREE.Vector3(x, 0, z));
        let lookTarget: THREE.Vector3 | null = null;
        if (spec.lookTarget) {
          lookTarget = new THREE.Vector3(spec.lookTarget[0], 0, spec.lookTarget[1]);
          clone.rotation.y = Math.atan2(lookTarget.x - clone.position.x, lookTarget.z - clone.position.z);
        } else if (waypoints.length > 1) {
          clone.rotation.y = Math.atan2(waypoints[1].x - clone.position.x, waypoints[1].z - clone.position.z);
        }

        parentGroup.add(clone);
        this.actors.push({
          id: spec.id,
          behavior: spec.behavior,
          root: clone,
          mixer,
          actions,
          activeClip: initialClip,
          waypoints,
          wpIndex: waypoints.length > 1 ? 1 : 0,
          lookTarget,
          speed: spec.speed,
          pauseTimer: spec.behavior === "walker" ? (idx % 2) * 0.4 : 0,
          emoteTimer: 2.0 + (idx % 4) * 1.4,
          lodAccum: 0,
          lodStep: idx % 3,
        });
      });
      this.loaded = true;
    } catch (err) {
      console.warn("[UNVI] Ambient NPC GLB skipped:", err);
    }
  }

  private switchClip(npc: NpcActor, nextClip: NpcAnimClip, fadeSec = 0.3): void {
    if (npc.activeClip === nextClip) return;
    const next = npc.actions[nextClip] || npc.actions.idle;
    if (!next) return;
    const prev = npc.actions[npc.activeClip];
    next.reset().fadeIn(fadeSec).play();
    if (nextClip === "walk") {
      next.timeScale = THREE.MathUtils.clamp(npc.speed / 1.55, 0.75, 1.35);
    } else {
      next.timeScale = 1.0;
    }
    if (prev && prev !== next) prev.fadeOut(fadeSec);
    npc.activeClip = nextClip;
  }

  update(dt: number, physics: CampusPhysics, playerPos?: THREE.Vector3): void {
    if (!this.actors.length) return;

    const positions = this.actors.map((a) => ({ x: a.root.position.x, z: a.root.position.z }));

    for (let i = 0; i < this.actors.length; i++) {
      const npc = this.actors[i];

      // Distance-based animation update LOD beyond 46m keeps campus frame times fast
      const distToPlayer = playerPos
        ? Math.hypot(npc.root.position.x - playerPos.x, npc.root.position.z - playerPos.z)
        : 0;
      if (distToPlayer > 46) {
        npc.lodAccum += dt;
        npc.lodStep = (npc.lodStep + 1) % 3;
        if (npc.lodStep === 0) {
          npc.mixer.update(npc.lodAccum);
          npc.lodAccum = 0;
        }
      } else {
        npc.mixer.update(dt + npc.lodAccum);
        npc.lodAccum = 0;
      }

      if (npc.behavior !== "walker") {
        // Stationary social / gallery observers subtly shift between idle, headShake, and interact
        npc.emoteTimer -= dt;
        if (npc.emoteTimer <= 0) {
          if (npc.activeClip === "idle") {
            const alt: NpcAnimClip =
              npc.behavior === "converse" && Math.random() > 0.45 && npc.actions.headShake
                ? "headShake"
                : npc.actions.interact
                  ? "interact"
                  : "idle";
            this.switchClip(npc, alt, 0.35);
            npc.emoteTimer = 2.4 + Math.random() * 1.4;
          } else {
            this.switchClip(npc, "idle", 0.35);
            npc.emoteTimer = 3.2 + Math.random() * 3.0;
          }
        }
        if (npc.lookTarget) {
          const aim = Math.atan2(
            npc.lookTarget.x - npc.root.position.x,
            npc.lookTarget.z - npc.root.position.z,
          );
          npc.root.rotation.y = shortestAngleLerp(npc.root.rotation.y, aim, dt * 4);
        }
        continue;
      }

      // Scenic path walker
      if (npc.pauseTimer > 0) {
        npc.pauseTimer -= dt;
        this.switchClip(npc, "idle", 0.3);
        continue;
      }

      const target = npc.waypoints[npc.wpIndex];
      const others = positions.filter((_, j) => j !== i);
      const steer = computeNpcSteerStep({
        pos: { x: npc.root.position.x, z: npc.root.position.z },
        target: { x: target.x, z: target.z },
        otherNpcs: others,
        playerPos: playerPos ? { x: playerPos.x, z: playerPos.z } : null,
        speed: npc.speed,
      });

      if (steer.yieldingToPlayer) {
        this.switchClip(npc, "idle", 0.25);
        if (playerPos) {
          const facePlayer = Math.atan2(
            playerPos.x - npc.root.position.x,
            playerPos.z - npc.root.position.z,
          );
          npc.root.rotation.y = shortestAngleLerp(npc.root.rotation.y, facePlayer, dt * 5);
        }
        continue;
      }

      if (steer.distToTarget < 0.7) {
        npc.wpIndex = (npc.wpIndex + 1) % npc.waypoints.length;
        npc.pauseTimer = 1.6 + (i % 3) * 0.7;
        this.switchClip(npc, "idle", 0.3);
        continue;
      }

      this.switchClip(npc, "walk", 0.25);
      const nextPos = {
        x: npc.root.position.x + steer.vx * dt,
        y: npc.root.position.y,
        z: npc.root.position.z + steer.vz * dt,
      };
      physics.resolveHorizontal(nextPos, 0.42);
      nextPos.y = physics.groundHeightAt(nextPos.x, nextPos.z);

      const moveDx = nextPos.x - npc.root.position.x;
      const moveDz = nextPos.z - npc.root.position.z;
      npc.root.position.set(nextPos.x, nextPos.y, nextPos.z);
      positions[i] = { x: nextPos.x, z: nextPos.z };

      const movedDist = Math.hypot(moveDx, moveDz);
      if (movedDist > 1e-4) {
        const desiredYaw = Math.atan2(moveDx, moveDz);
        npc.root.rotation.y = shortestAngleLerp(npc.root.rotation.y, desiredYaw, dt * 7.5);
      }
    }
  }

  getTelemetry(): { count: number; behaviors: Record<NpcBehavior, number>; ids: string[] } {
    const behaviors: Record<NpcBehavior, number> = {
      walker: 0,
      converse: 0,
      reader: 0,
      museum_visitor: 0,
    };
    for (const a of this.actors) behaviors[a.behavior]++;
    return {
      count: this.actors.length,
      behaviors,
      ids: this.actors.map((a) => a.id),
    };
  }

  dispose(): void {
    for (const a of this.actors) a.mixer.stopAllAction();
    this.actors = [];
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}
