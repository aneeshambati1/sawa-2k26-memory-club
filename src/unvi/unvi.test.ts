/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE
   Node built-in unit tests for state transitions, physics collision & sliding,
   input axis normalization / rotated fallback, and NPC collision avoidance.
   Run via: npx --yes tsx --test src/unvi/unvi.test.ts
   ========================================================================== */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeGameMode, resolvePanelTransition, unviStore } from "./state";
import { GameMode, GameState, SystemPanel } from "./types";
import { CampusPhysics } from "./world/Physics";
import { MOVEMENT } from "./constants";
import { combineAndNormalizeAxes, transformRotatedDelta } from "./controls/InputManager";
import { computeNpcSteerStep, shortestAngleLerp } from "./world/NpcSystem";

describe("UNVI State Machine & Store", () => {
  it("maps GameState to GameMode cleanly", () => {
    assert.equal(computeGameMode(GameState.Boot), GameMode.Loading);
    assert.equal(computeGameMode(GameState.Loading), GameMode.Loading);
    assert.equal(computeGameMode(GameState.Error), GameMode.Loading);
    assert.equal(computeGameMode(GameState.Title), GameMode.Opening);
    assert.equal(computeGameMode(GameState.Playing), GameMode.Playing);
    assert.equal(computeGameMode(GameState.Interacting), GameMode.Playing);
    assert.equal(computeGameMode(GameState.Paused), GameMode.Playing);
  });

  it("blocks opening system panels during Boot, Loading, Title, and Error", () => {
    for (const s of [GameState.Boot, GameState.Loading, GameState.Title, GameState.Error]) {
      const tr = resolvePanelTransition(s, SystemPanel.Registration);
      assert.equal(tr.allowed, false, `Should reject panel open during ${s}`);
    }
  });

  it("allows switching single active panel during Playing/Interacting/Paused and closes back to Playing", () => {
    const openReg = resolvePanelTransition(GameState.Playing, SystemPanel.Registration);
    assert.deepEqual(openReg, {
      allowed: true,
      nextGameState: GameState.Interacting,
      nextPanel: SystemPanel.Registration,
    });

    const openPause = resolvePanelTransition(GameState.Interacting, SystemPanel.Pause);
    assert.deepEqual(openPause, {
      allowed: true,
      nextGameState: GameState.Paused,
      nextPanel: SystemPanel.Pause,
    });

    const closeAll = resolvePanelTransition(GameState.Paused, SystemPanel.None);
    assert.deepEqual(closeAll, {
      allowed: true,
      nextGameState: GameState.Playing,
      nextPanel: SystemPanel.None,
    });
  });

  it("toggles sprint persistently and completes district objectives cleanly", () => {
    unviStore.setGameState(GameState.Title);
    unviStore.setPanel(SystemPanel.Map);
    assert.equal(unviStore.state.activePanel, SystemPanel.None);

    unviStore.setGameState(GameState.Playing);
    unviStore.setPanel(SystemPanel.Status);
    assert.equal(unviStore.state.activePanel, SystemPanel.Status);
    unviStore.setPanel(SystemPanel.Registration);
    assert.equal(unviStore.state.activePanel, SystemPanel.Registration);
    unviStore.setPanel(SystemPanel.None);
    assert.equal(unviStore.state.gameState, GameState.Playing);

    unviStore.setSprinting(false);
    assert.equal(unviStore.toggleSprint(), true);
    assert.equal(unviStore.state.isSprinting, true);
    assert.equal(unviStore.toggleSprint(), false);
    assert.equal(unviStore.state.isSprinting, false);

    unviStore.markDistrictDiscovered("memory_wall");
    const wallObj = unviStore.state.objectives.find((o) => o.id === "visit_wall");
    assert.equal(wallObj?.completed, true);
  });
});

describe("CampusPhysics Collision & Camera Clipping", () => {
  it("resolves box penetration with wall sliding and clamps world bounds", () => {
    const physics = new CampusPhysics();
    physics.addBox(0, 0, 4, 4, 5, "monument");
    physics.addCyl(10, 0, 1.5, 4, "fountain");
    physics.addZone(-5, 5, -5, 5, 0.3, "marble");

    assert.equal(physics.groundHeightAt(0, 0), 0.3);
    assert.equal(physics.surfaceAt(0, 0), "marble");

    // Player pushed outside box face (+X) while preserving Z
    const pos = { x: 2.1, y: 0.3, z: 0.4 };
    physics.resolveHorizontal(pos, 0.42);
    assert.ok(pos.x >= 2.0 + 0.42 - 1e-4, `expected x >= 2.42, got ${pos.x}`);
    assert.ok(Math.abs(pos.z - 0.4) < 1e-4, "wall sliding should preserve tangent Z");

    // Player pushed outside cylinder collider
    const cPos = { x: 10, y: 0, z: 1.2 };
    physics.resolveHorizontal(cPos, 0.42);
    assert.ok(Math.hypot(cPos.x - 10, cPos.z) >= 1.5 + 0.42 - 1e-4);

    // World bounds clamp
    const farPos = { x: 999, y: 0, z: -999 };
    physics.resolveHorizontal(farPos, 0.42);
    assert.equal(farPos.x, MOVEMENT.worldBound);
    assert.equal(farPos.z, -MOVEMENT.worldBound);
  });

  it("interpolates museum approach ramp height and surface without a vertical ground snap", () => {
    const physics = new CampusPhysics();
    physics.addRamp(-2.6, 2.6, -19, -16, 0.22, 0, "marble");
    assert.ok(Math.abs(physics.groundHeightAt(0, -19) - 0.22) < 1e-6);
    assert.ok(Math.abs(physics.groundHeightAt(0, -17.5) - 0.11) < 1e-6);
    assert.ok(Math.abs(physics.groundHeightAt(0, -16) - 0) < 1e-6);
    assert.equal(physics.groundHeightAt(2.7, -17.5), 0);
    assert.equal(physics.surfaceAt(0, -17.5), "marble");
  });

  it("pulls camera closer when solid box blocks sightline", () => {
    const physics = new CampusPhysics();
    physics.addBox(0, -3, 6, 1.5, 6, "wall");
    const clipped = physics.clipCamera({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 1.6, z: -6 });
    assert.ok(clipped.z > -3.0, `camera should pull in front of wall, got z=${clipped.z}`);
  });
});

describe("InputManager Axis & Rotated Fallback Math", () => {
  it("normalizes diagonal keyboard movement without boosting speed", () => {
    const diag = combineAndNormalizeAxes(0, 0, new Set(["KeyW", "KeyD"]));
    assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 1) < 1e-6);
    assert.ok(diag.x > 0 && diag.y > 0);
  });

  it("transforms pointer/joystick deltas accurately in +90deg rotated fallback", () => {
    assert.deepEqual(transformRotatedDelta(10, -4, false), [10, -4]);
    assert.deepEqual(transformRotatedDelta(10, 4, true), [4, -10]);
  });
});

describe("CampusNpcSystem Steering & Avoidance", () => {
  it("steers smoothly toward waypoint when path is clear", () => {
    const res = computeNpcSteerStep({
      pos: { x: 0, z: 0 },
      target: { x: 10, z: 0 },
      otherNpcs: [],
      playerPos: { x: 0, z: 20 },
      speed: 1.5,
    });
    assert.equal(res.yieldingToPlayer, false);
    assert.ok(Math.abs(res.vx - 1.5) < 1e-5);
    assert.ok(Math.abs(res.vz) < 1e-5);
  });

  it("yields politely inside player personal space and arcs around nearby player", () => {
    const close = computeNpcSteerStep({
      pos: { x: 0, z: 0 },
      target: { x: 0, z: 10 },
      otherNpcs: [],
      playerPos: { x: 0, z: 0.8 },
      speed: 1.5,
    });
    assert.equal(close.yieldingToPlayer, true);
    assert.equal(close.vx, 0);
    assert.equal(close.vz, 0);

    const mid = computeNpcSteerStep({
      pos: { x: 0, z: 0 },
      target: { x: 0, z: 10 },
      otherNpcs: [],
      playerPos: { x: 0, z: 1.6 },
      speed: 1.5,
    });
    assert.equal(mid.yieldingToPlayer, false);
    assert.ok(Math.abs(mid.vx) > 0.2, "expected perpendicular tangent avoidance around player");
  });

  it("applies NPC-to-NPC separation inside 1.45m", () => {
    const sep = computeNpcSteerStep({
      pos: { x: 0, z: 0 },
      target: { x: 10, z: 0 },
      otherNpcs: [{ x: 0, z: 0.6 }],
      playerPos: null,
      speed: 1.5,
    });
    assert.ok(sep.vz < -0.2, `expected negative-Z separation away from nearby NPC, got vz=${sep.vz}`);
  });

  it("interpolates yaw angles across +-PI wraparound using shortest arc", () => {
    const next = shortestAngleLerp(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
    assert.ok(Math.abs(Math.abs(next) - Math.PI) < 0.05);
  });
});

import {
  formatInteractionPrompt,
  getFilesNeedingUpload,
  mergeGalleryItems,
  selectNearestInteractable,
  validateNotebookRegistration,
} from "./interaction";
import { GalleryMediaItem, InteractableDef } from "./types";

describe("Unified Interaction Registry, Prompts, Pagination & Batch Retry", () => {
  const sampleInteractables: InteractableDef[] = [
    {
      id: "registration_board",
      kind: "registration_board",
      label: "Registration Notebook",
      actionText: "Open Notebook",
      owningPanel: SystemPanel.Registration,
      position: { x: -4, y: 1.8, z: 12 },
      radius: 5.4,
    },
    {
      id: "memory_wall_browser",
      kind: "memory_wall_plaque",
      label: "Memory Wall",
      actionText: "Open Memory Wall",
      owningPanel: SystemPanel.MemoryWall,
      position: { x: 0, y: 1.2, z: 3.2 },
      radius: 5.2,
    },
    {
      id: "frame_0",
      kind: "memory_wall_frame",
      label: "Memory Frame 1",
      actionText: "Inspect Memory",
      owningPanel: SystemPanel.MemoryDetail,
      position: { x: 0.4, y: 3, z: 2.8 },
      radius: 5.2,
    },
  ];

  it("hides all interactables when panelOpen is true and selects cleanly by distance/facing when false", () => {
    assert.equal(
      selectNearestInteractable({ x: 0, z: 3.2 }, 0, sampleInteractables, true),
      null,
    );
    const chosen = selectNearestInteractable({ x: 0, z: 4.5 }, 0, sampleInteractables, false);
    assert.equal(chosen?.id, "memory_wall_browser");
  });

  it("renders strictly one device-specific prompt (never touch + desktop together)", () => {
    const touchPrompt = formatInteractionPrompt(sampleInteractables[0], "touch");
    assert.equal(touchPrompt.badge, "TAP");
    assert.equal(touchPrompt.title, "TAP TO OPEN");
    assert.ok(!touchPrompt.title.includes("PRESS E"));

    const desktopPrompt = formatInteractionPrompt(sampleInteractables[0], "desktop");
    assert.equal(desktopPrompt.badge, "E");
    assert.equal(desktopPrompt.title, "PRESS E TO INTERACT");
    assert.ok(!desktopPrompt.title.includes("TAP"));
  });

  it("deduplicates and merges incremental Memory Wall pages cleanly", () => {
    const existing: GalleryMediaItem[] = [
      { id: "m1", media_type: "photo", like_count: 2, category: "gallery_photo" },
      { id: "m2", media_type: "video", like_count: 5, category: "gallery_video" },
    ];
    const incoming: GalleryMediaItem[] = [
      { id: "m2", media_type: "video", like_count: 6, category: "gallery_video" },
      { id: "m3", media_type: "photo", like_count: 1, category: "fest_photo" },
    ];
    const merged = mergeGalleryItems(existing, incoming);
    assert.equal(merged.length, 3);
    assert.equal(merged[1].like_count, 6);
    assert.equal(merged[2].id, "m3");
  });

  it("retries ONLY pending or failed files in a partial upload failure", () => {
    const fakeA = { name: "a.jpg", size: 100 } as File;
    const fakeB = { name: "b.jpg", size: 200 } as File;
    const fakeC = { name: "c.mp4", size: 300 } as File;
    const pending = getFilesNeedingUpload([
      { key: "k1", file: fakeA, status: "uploaded", progress: 100 },
      { key: "k2", file: fakeB, status: "error", progress: 40, error: "Network reset" },
      { key: "k3", file: fakeC, status: "ready", progress: 0 },
    ]);
    assert.deepEqual(
      pending.map((p) => p.key),
      ["k2", "k3"],
    );
  });

  it("validates notebook registration fields & consents without phone/guardian identity", () => {
    assert.ok(
      validateNotebookRegistration({
        role: "Student",
        name: "Asha Rao",
        campus: "Benz Circle",
        level: "Senior",
        stream: "MPC",
        cohort: "2024–2026",
        pin: "123",
        consentParticipation: true,
        consentSocial: false,
      })?.includes("4-digit"),
    );

    assert.equal(
      validateNotebookRegistration({
        role: "Student",
        name: "Asha Rao",
        campus: "Benz Circle",
        level: "Senior",
        stream: "MPC",
        cohort: "2024–2026",
        pin: "2468",
        consentParticipation: true,
        consentSocial: false,
      }),
      null,
    );

    assert.equal(
      validateNotebookRegistration({
        role: "Staff",
        name: "Kiran Kumar",
        campus: "Novotel",
        staffRole: "Teaching Faculty",
        pin: "4321",
        consentParticipation: true,
        consentSocial: false,
      }),
      null,
    );
  });
});

