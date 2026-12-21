/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Separate Heritage Mansion & Memory Museum Level (Lazily Loaded).
   Grand multi-room, two-level architecture:
     - Grand Reception Hall (marble checkerboard, coffered skylight, chandeliers)
     - Dual Grand Staircases climbing smoothly to Upper Mezzanine Gallery
     - West Wing: Portrait & People Gallery (student & staff portraits)
     - East Wing: Fest Chronicle & Video Hall (photos & live HTML5 video screens)
     - North Rotunda: Featured Exhibition & Return Portal to Campus
   Preserves exact original aspect ratio of every real backend image/video.
   ========================================================================== */

import * as THREE from "three";
import { PhysicsWorld } from "./physics";
import { createPortalEnergyMaterial, MaterialManager } from "./render";
import { TextureLibrary } from "./textures";
import { GalleryMediaItem, InteractionTarget, WORLD_COORDS } from "./types";

interface FrameSlot {
  group: THREE.Group;
  artMesh: THREE.Mesh;
  frameOuter: THREE.Mesh;
  maxW: number;
  maxH: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  label: string;
  category: "portrait" | "fest" | "video" | "featured";
  itemIndex: number;
}

export interface BuiltMuseumLevel {
  group: THREE.Group;
  interactables: InteractionTarget[];
  populateExhibits: (items: GalleryMediaItem[]) => void;
  update: (elapsed: number, dt: number) => void;
  locationAt: (x: number, z: number, y: number) => string;
  dispose: () => void;
}

export function buildMuseumLevel(
  textures: TextureLibrary,
  physics: PhysicsWorld,
  materialsMgr?: MaterialManager,
): BuiltMuseumLevel {
  const group = new THREE.Group();
  group.name = "museum_level";
  const interactables: InteractionTarget[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const dynamicTextures: THREE.Texture[] = [];
  const videoElements: HTMLVideoElement[] = [];
  const frameSlots: FrameSlot[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  physics.worldBound = 42;
  physics.groundHeightFn = () => 0;
  physics.surfaceFn = (x, z) => (Math.abs(x) < 15 && z > -10 ? "marble" : "stone");

  const marbleTex = textures.museumMarble(8, 8);
  const woodTex = textures.herringboneWood(6, 6);
  const wallTexMain = textures.galleryWall("#1f2e34", 6, 2);
  const wallTexWarm = textures.galleryWall("#332629", 5, 2);
  const wallTexSlate = textures.galleryWall("#222b36", 5, 2);
  const ceilingTex = textures.ashlarStone("#ebe4d5", "#c8beaa", 8, 91, 6, 6);

  const marbleMat = trackMat(new THREE.MeshStandardMaterial({
    map: marbleTex.map,
    roughnessMap: marbleTex.roughnessMap,
    roughness: 0.22,
    metalness: 0.08,
  }));
  const parquetMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: woodTex.map,
      normalMap: materialsMgr?.normalFromBump(woodTex.bumpMap, 1.5, 4),
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.44,
      metalness: 0.05,
    }),
  );
  const mainWallMat = trackMat(new THREE.MeshStandardMaterial({ map: wallTexMain.map, roughness: 0.86 }));
  const westWallMat = trackMat(new THREE.MeshStandardMaterial({ map: wallTexWarm.map, roughness: 0.88 }));
  const eastWallMat = trackMat(new THREE.MeshStandardMaterial({ map: wallTexSlate.map, roughness: 0.86 }));
  const trimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xebe3d2, roughness: 0.72 }));
  const brassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xcfa95a, roughness: 0.24, metalness: 0.88 }));
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2617, roughness: 0.56 }));
  const velvetMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b222c, roughness: 0.92 }));
  const ceilingMat = trackMat(new THREE.MeshStandardMaterial({ map: ceilingTex.map, roughness: 0.88 }));
  const chandelierGlowMat = trackMat(new THREE.MeshStandardMaterial({
    color: 0xfff2d2,
    emissive: 0xffd280,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  }));

  const wallH = 10.5;

  // --- Floors ---
  // Grand Reception Hall (center x: -14..14, z: -7..25)
  const mainFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 0.2, 34)), marbleMat);
  mainFloor.position.set(0, -0.1, 9);
  mainFloor.receiveShadow = true;
  group.add(mainFloor);

  // West Wing (Portrait & People Gallery: x: -34..-14, z: -7..15)
  const westFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20, 0.2, 22)), parquetMat);
  westFloor.position.set(-24, -0.09, 4);
  westFloor.receiveShadow = true;
  group.add(westFloor);

  // East Wing (Fest Chronicle & Video Hall: x: 14..34, z: -7..15)
  const eastFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20, 0.2, 22)), parquetMat);
  eastFloor.position.set(24, -0.09, 4);
  eastFloor.receiveShadow = true;
  group.add(eastFloor);

  // North Rotunda (x: -14..14, z: -34..-7)
  const northFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 0.2, 27)), marbleMat);
  northFloor.position.set(0, -0.09, -20.5);
  northFloor.receiveShadow = true;
  group.add(northFloor);

  // Crimson velvet gallery runners
  const runnerMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.03, 52)), velvetMat);
  runnerMain.position.set(0, 0.02, -4);
  runnerMain.receiveShadow = true;
  group.add(runnerMain);

  const runnerCross = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(58, 0.03, 3.2)), velvetMat);
  runnerCross.position.set(0, 0.02, 4);
  runnerCross.receiveShadow = true;
  group.add(runnerCross);

  // --- Ceiling & Skylight Dome ---
  const ceilMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28.5, 0.4, 34.5)), ceilingMat);
  ceilMain.position.set(0, wallH + 0.2, 9);
  group.add(ceilMain);
  const ceilWest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20.5, 0.4, 22.5)), ceilingMat);
  ceilWest.position.set(-24, wallH - 1.2, 4);
  group.add(ceilWest);
  const ceilEast = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20.5, 0.4, 22.5)), ceilingMat);
  ceilEast.position.set(24, wallH - 1.2, 4);
  group.add(ceilEast);
  const ceilNorth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28.5, 0.4, 27.5)), ceilingMat);
  ceilNorth.position.set(0, wallH + 1.2, -20.5);
  group.add(ceilNorth);

  // Coffered architectural ceiling ribs & warm clerestory skylight glow panel
  for (const bz of [-2, 6, 14, 22]) {
    const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(27.6, 0.55, 0.62)), trimMat);
    beam.position.set(0, wallH - 0.15, bz);
    group.add(beam);
  }
  for (const bx of [-7.5, 0, 7.5]) {
    const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.55, 32)), trimMat);
    beam.position.set(bx, wallH - 0.15, 9);
    group.add(beam);
  }
  const skylight = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(11.5, 11.5)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0xffecc9, transparent: true, opacity: 0.85 })),
  );
  skylight.rotation.x = Math.PI / 2;
  skylight.position.set(0, wallH + 0.02, 6);
  group.add(skylight);

  // Floating sunlit gallery dust motes for authentic volumetric museum depth
  const mCount = 72;
  const mPos = new Float32Array(mCount * 3);
  for (let i = 0; i < mCount; i++) {
    mPos[i * 3] = (Math.sin(i * 15.7) * 0.5) * 52;
    mPos[i * 3 + 1] = 1.6 + ((i * 11) % 8) * 0.95;
    mPos[i * 3 + 2] = -24 + ((i * 17) % 44);
  }
  const mGeo = trackGeo(new THREE.BufferGeometry());
  mGeo.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
  const museumMotes = new THREE.Points(
    mGeo,
    trackMat(new THREE.PointsMaterial({ color: 0xffebc2, size: 0.11, transparent: true, opacity: 0.36, depthWrite: false })),
  );
  group.add(museumMotes);

  // Helper to build wall + exact physics collider
  const addWall = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.castShadow = false;
    group.add(m);
    physics.addBox(x, y, z, w, h, d, "museum_wall", "wall");
  };

  // --- Perimeter & Dividing Walls (with wide open archways between halls) ---
  // South Entrance Wall (z=26)
  addWall(-9.5, wallH / 2, 26, 9, wallH, 1.0, mainWallMat);
  addWall(9.5, wallH / 2, 26, 9, wallH, 1.0, mainWallMat);
  const southHeader = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10, 4.5, 1.0)), mainWallMat);
  southHeader.position.set(0, wallH - 2.25, 26);
  group.add(southHeader);
  addWall(0, wallH / 2, 27.4, 28, wallH, 0.4, mainWallMat); // outer seal behind arrival

  // West Wing perimeter (x=-34, z=-7..15)
  addWall(-34, wallH / 2, 4, 1.0, wallH, 23, westWallMat);
  addWall(-24, wallH / 2, -7, 20, wallH, 1.0, westWallMat);
  addWall(-24, wallH / 2, 15, 20, wallH, 1.0, westWallMat);

  // East Wing perimeter (x=34, z=-7..15)
  addWall(34, wallH / 2, 4, 1.0, wallH, 23, eastWallMat);
  addWall(24, wallH / 2, -7, 20, wallH, 1.0, eastWallMat);
  addWall(24, wallH / 2, 15, 20, wallH, 1.0, eastWallMat);

  // Dividing walls between Reception Hall & Wings (archway opening at z=0..8)
  for (const sx of [-14, 14]) {
    addWall(sx, wallH / 2, -4, 0.9, wallH, 6.8, mainWallMat);
    addWall(sx, wallH / 2, 17, 0.9, wallH, 18.5, mainWallMat);
  }

  // North Rotunda perimeter (x=-14..14, z=-34..-7)
  addWall(-14, wallH / 2, -20.5, 1.0, wallH, 27, mainWallMat);
  addWall(14, wallH / 2, -20.5, 1.0, wallH, 27, mainWallMat);
  addWall(0, wallH / 2, -34, 29, wallH, 1.0, mainWallMat);

  // Wainscot baseboards for architectural depth
  const wainscot = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 1.35, d)), darkWoodMat);
    m.position.set(x, 0.675, z);
    group.add(m);
  };
  wainscot(-33.4, 4, 0.2, 22);
  wainscot(33.4, 4, 0.2, 22);
  wainscot(0, -33.4, 27, 0.2);

  // --- Grand Reception Columns ---
  for (const [cx, cz] of [
    [-9.5, -5], [9.5, -5],
    [-9.5, 13], [9.5, 13],
    [-9.5, -16], [9.5, -16],
    [-9.5, -26], [9.5, -26],
  ]) {
    const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.55, 0.66, wallH - 0.6, 16)), trimMat);
    col.position.set(cx, (wallH - 0.6) / 2, cz);
    col.castShadow = true;
    col.receiveShadow = true;
    group.add(col);
    const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 0.6, 1.6)), brassMat);
    base.position.set(cx, 0.3, cz);
    group.add(base);
    physics.addCylinder(cx, cz, 0.68, wallH, 0, "museum_column", "world");
  }

  // --- Upper Mezzanine Balcony + Dual Walkable Grand Staircases ---
  const mezY = 4.6;
  // Balcony slab running across z=-7..0 on the south-facing overlook of North Rotunda
  const mezSlab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(27, 0.35, 6.2)), marbleMat);
  mezSlab.position.set(0, mezY - 0.175, -10);
  mezSlab.receiveShadow = true;
  group.add(mezSlab);
  physics.addFloorBox(0, mezY, -10, 27, 6.2, "marble");

  // Brass railing along mezzanine edges
  const mezRailF = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(27, 0.12, 0.12)), brassMat);
  mezRailF.position.set(0, mezY + 1.05, -7.1);
  group.add(mezRailF);
  const mezRailB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(27, 0.12, 0.12)), brassMat);
  mezRailB.position.set(0, mezY + 1.05, -12.9);
  group.add(mezRailB);

  // Dual sweeping staircases climbing from main hall (x=±11, z=2) up to mezzanine (x=±11, z=-7)
  for (const side of [-1, 1]) {
    const stairX = side * 11.4;
    const steps = 16;
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const sy = t * mezY;
      const sz = 2.0 - t * 9.0;
      const tread = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.2, sy, 0.62)), trimMat);
      tread.position.set(stairX, sy / 2, sz);
      tread.receiveShadow = true;
      group.add(tread);
    }
    physics.addRamp({
      id: `stair_${side}`,
      minX: stairX - 1.65,
      maxX: stairX + 1.65,
      minZ: -7.1,
      maxZ: 2.2,
      axis: "z",
      yStart: mezY,
      yEnd: 0,
      surface: "marble",
    });
  }

  // --- Ornate Bronze Chandeliers & Warm Museum Lighting ---
  const addChandelier = (x: number, y: number, z: number, intensity: number) => {
    const rod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8)), brassMat);
    rod.position.set(x, y + 1.1, z);
    group.add(rod);
    const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.7, 0.09, 8, 24)), brassMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y, z);
    group.add(ring);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.16, 8, 8)), chandelierGlowMat);
      bulb.position.set(x + Math.cos(a) * 1.7, y + 0.16, z + Math.sin(a) * 1.7);
      group.add(bulb);
    }
    const light = new THREE.PointLight(0xffdfb0, intensity, 28, 1.4);
    light.position.set(x, y - 0.5, z);
    group.add(light);
  };
  addChandelier(0, 8.2, 6, 48);
  addChandelier(-24, 7.6, 4, 34);
  addChandelier(24, 7.6, 4, 34);
  addChandelier(0, 8.8, -21, 44);

  // --- Velvet Museum Benches ---
  for (const [bx, bz] of [[-24, 4], [24, 4], [0, -18]]) {
    const bTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.36, 1.15)), velvetMat);
    bTop.position.set(bx, 0.52, bz);
    group.add(bTop);
    const bBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.1, 0.36, 0.95)), darkWoodMat);
    bBase.position.set(bx, 0.18, bz);
    group.add(bBase);
    physics.addBox(bx, 0.4, bz, 3.4, 0.85, 1.15, "museum_bench", "prop");
  }

  // Velvet-rope brass stanchions framing gallery entrance
  for (const sx of [-4.2, 4.2]) {
    const stanchion = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.08, 0.96, 10)), brassMat);
    stanchion.position.set(sx, 0.48, 16);
    group.add(stanchion);
    const sBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.08, 12)), brassMat);
    sBase.position.set(sx, 0.04, 16);
    group.add(sBase);
  }

  // --- Wing Directional Signage Plaques ---
  const addSign = (x: number, y: number, z: number, ry: number, title: string, subtitle: string) => {
    const m = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(5.6, 1.3)),
      trackMat(new THREE.MeshBasicMaterial({ map: textures.signPlaque(title, subtitle) })),
    );
    m.position.set(x, y, z);
    m.rotation.y = ry;
    group.add(m);
  };
  addSign(-13.4, 7.2, 4, Math.PI / 2, "PORTRAIT GALLERY", "Students & Faculty");
  addSign(13.4, 7.2, 4, -Math.PI / 2, "FEST CHRONICLE", "Photographs & Film");
  addSign(0, 7.8, -14.2, 0, "MEMORY ROTUNDA", "Featured Archive & Exit");

  // --- Return Portal to Campus (inside North Rotunda) ---
  const portalArch = new THREE.Group();
  portalArch.position.set(WORLD_COORDS.museumReturnPortal.x, 0, WORLD_COORDS.museumReturnPortal.z);
  group.add(portalArch);
  const pOuter = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.8, 0.28, 12, 32, Math.PI)), brassMat);
  pOuter.position.y = 2.6;
  portalArch.add(pOuter);
  const pVeilMat = trackMat(createPortalEnergyMaterial());
  const pVeil = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(5.4, 5.2)), pVeilMat);
  pVeil.position.y = 2.6;
  portalArch.add(pVeil);
  const pSign = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(4.8, 1.05)),
    trackMat(new THREE.MeshBasicMaterial({ map: textures.signPlaque("RETURN TO CAMPUS", "Press E to step outside", "#82d4c6") })),
  );
  pSign.position.set(0, 6.2, 0.15);
  portalArch.add(pSign);

  interactables.push({
    id: "return-campus-north",
    kind: "portal_campus",
    label: "Return to Campus",
    hint: "Press E to return to the UNVI quadrangle",
    x: WORLD_COORDS.museumReturnPortal.x,
    y: 2.0,
    z: WORLD_COORDS.museumReturnPortal.z + 1.5,
    radius: 5.0,
  });

  interactables.push({
    id: "return-campus-front",
    kind: "portal_campus",
    label: "Grand Entrance — Campus",
    hint: "Press E to return to the UNVI quadrangle",
    x: WORLD_COORDS.museumFrontPortal.x,
    y: 2.0,
    z: WORLD_COORDS.museumFrontPortal.z - 1.2,
    radius: 4.5,
  });

  // --- Ornate Gilded Exhibition Frame Slots ---
  const createFrameSlot = (
    x: number,
    y: number,
    z: number,
    ry: number,
    maxW: number,
    maxH: number,
    label: string,
    category: FrameSlot["category"],
  ) => {
    const fg = new THREE.Group();
    fg.position.set(x, y, z);
    fg.rotation.y = ry;
    group.add(fg);

    const frameOuter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(maxW + 0.34, maxH + 0.34, 0.16)), brassMat);
    fg.add(frameOuter);

    const placeholderTex = textures.exhibitPlaqueTexture(
      label,
      category === "video" ? "Film Exhibition" : "Gallery Exhibition",
      "Upload memories to display them here",
      category === "portrait" ? "#34272b" : category === "video" ? "#202b36" : "#21322e",
    );
    const artMat = trackMat(new THREE.MeshBasicMaterial({ map: placeholderTex }));
    const artMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(maxW, maxH)), artMat);
    artMesh.position.z = 0.095;
    fg.add(artMesh);

    const slot: FrameSlot = {
      group: fg,
      artMesh,
      frameOuter,
      maxW,
      maxH,
      worldX: x,
      worldY: y,
      worldZ: z,
      label,
      category,
      itemIndex: -1,
    };
    frameSlots.push(slot);
  };

  // West Wing — Portrait & People Gallery (6 frames)
  createFrameSlot(-33.3, 3.0, -1, Math.PI / 2, 3.4, 3.4, "Portrait I", "portrait");
  createFrameSlot(-33.3, 3.0, 4, Math.PI / 2, 3.4, 3.4, "Portrait II", "portrait");
  createFrameSlot(-33.3, 3.0, 9, Math.PI / 2, 3.4, 3.4, "Portrait III", "portrait");
  createFrameSlot(-24, 3.0, -6.3, 0, 4.2, 3.2, "Faculty & Staff", "portrait");
  createFrameSlot(-24, 3.0, 14.3, Math.PI, 4.2, 3.2, "Class Portraits", "portrait");
  createFrameSlot(-19, 3.0, 14.3, Math.PI, 3.2, 3.2, "Portrait IV", "portrait");

  // East Wing — Fest Chronicle & Video Hall (4 photo + 2 video widescreen)
  createFrameSlot(33.3, 3.1, -1.5, -Math.PI / 2, 5.2, 3.2, "Cinema Reel I", "video");
  createFrameSlot(33.3, 3.1, 8.5, -Math.PI / 2, 5.2, 3.2, "Cinema Reel II", "video");
  createFrameSlot(24, 3.0, -6.3, 0, 4.6, 3.2, "Fest Chronicle I", "fest");
  createFrameSlot(24, 3.0, 14.3, Math.PI, 4.6, 3.2, "Fest Chronicle II", "fest");
  createFrameSlot(18.5, 3.0, -6.3, 0, 3.6, 2.8, "Campus Moment", "fest");
  createFrameSlot(29.5, 3.0, 14.3, Math.PI, 3.6, 2.8, "Fest Highlight", "fest");

  // North Rotunda — Featured Large-Format Exhibitions
  createFrameSlot(-13.3, 3.4, -21, Math.PI / 2, 5.6, 3.8, "Featured Archive I", "featured");
  createFrameSlot(13.3, 3.4, -21, -Math.PI / 2, 5.6, 3.8, "Featured Archive II", "featured");

  // Upper Mezzanine Balcony Frames (walk upstairs!)
  createFrameSlot(-5.5, mezY + 2.6, -12.8, 0, 3.6, 2.5, "Mezzanine I", "featured");
  createFrameSlot(5.5, mezY + 2.6, -12.8, 0, 3.6, 2.5, "Mezzanine II", "featured");

  const rebuildExhibitInteractables = (items: GalleryMediaItem[]) => {
    // Keep only portal interactables, replace exhibit ones
    for (let i = interactables.length - 1; i >= 0; i--) {
      if (interactables[i].kind === "exhibit") interactables.splice(i, 1);
    }
    frameSlots.forEach((slot, idx) => {
      const assigned = slot.itemIndex >= 0 ? items[slot.itemIndex] : null;
      if (assigned) {
        interactables.push({
          id: `exhibit-${idx}`,
          kind: "exhibit",
          label: assigned.caption || assigned.contributor_name || assigned.name || slot.label,
          hint: "Press E to inspect exhibit",
          x: slot.worldX,
          y: slot.worldY,
          z: slot.worldZ,
          radius: 6.2,
          data: { exhibitIndex: slot.itemIndex },
        });
      }
    });
  };

  const applyAspectFit = (slot: FrameSlot, mediaW: number, mediaH: number) => {
    const aspect = Math.max(0.45, Math.min(2.6, mediaW / Math.max(1, mediaH)));
    let w = slot.maxW;
    let h = w / aspect;
    if (h > slot.maxH) {
      h = slot.maxH;
      w = h * aspect;
    }
    slot.artMesh.scale.set(w / slot.maxW, h / slot.maxH, 1);
    slot.frameOuter.scale.set((w + 0.34) / (slot.maxW + 0.34), (h + 0.34) / (slot.maxH + 0.34), 1);
  };

  const populateExhibits = (items: GalleryMediaItem[]) => {
    // Clean up previous dynamic video elements
    videoElements.forEach((v) => {
      v.pause();
      v.src = "";
    });
    videoElements.length = 0;

    if (!items.length) {
      rebuildExhibitInteractables([]);
      return;
    }

    const portraits = items
      .map((item, idx) => ({ item, idx }))
      .filter((x) => x.item.category === "portrait" || x.item.category === "staff");
    const videos = items
      .map((item, idx) => ({ item, idx }))
      .filter((x) => x.item.media_type === "video");
    const photos = items
      .map((item, idx) => ({ item, idx }))
      .filter((x) => x.item.media_type !== "video");

    let pCursor = 0;
    let vCursor = 0;
    let fCursor = 0;
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");

    for (const slot of frameSlots) {
      let chosen: { item: GalleryMediaItem; idx: number } | null = null;
      if (slot.category === "portrait" && portraits.length) {
        chosen = portraits[pCursor++ % portraits.length];
      } else if (slot.category === "video" && videos.length) {
        chosen = videos[vCursor++ % videos.length];
      } else if (photos.length) {
        chosen = photos[fCursor++ % photos.length];
      } else if (items.length) {
        chosen = { item: items[fCursor++ % items.length], idx: (fCursor - 1) % items.length };
      }

      if (!chosen) continue;
      slot.itemIndex = chosen.idx;
      const src = chosen.item.media_url || chosen.item.photo_url;
      if (!src) continue;

      if (chosen.item.media_type === "video") {
        const video = document.createElement("video");
        video.src = src;
        video.crossOrigin = "anonymous";
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.onloadedmetadata = () => {
          if (video.videoWidth && video.videoHeight) {
            applyAspectFit(slot, video.videoWidth, video.videoHeight);
          }
        };
        video.play().catch(() => {});
        const vTex = new THREE.VideoTexture(video);
        vTex.colorSpace = THREE.SRGBColorSpace;
        dynamicTextures.push(vTex);
        videoElements.push(video);
        (slot.artMesh.material as THREE.MeshBasicMaterial).map = vTex;
        (slot.artMesh.material as THREE.MeshBasicMaterial).needsUpdate = true;
      } else {
        loader.load(src, (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          dynamicTextures.push(tex);
          const img = tex.image as HTMLImageElement;
          if (img?.width && img?.height) {
            applyAspectFit(slot, img.width, img.height);
          }
          (slot.artMesh.material as THREE.MeshBasicMaterial).map = tex;
          (slot.artMesh.material as THREE.MeshBasicMaterial).needsUpdate = true;
        });
      }
    }

    rebuildExhibitInteractables(items);
  };

  return {
    group,
    interactables,
    populateExhibits,
    update(elapsed: number) {
      pVeilMat.uniforms.uTime.value = elapsed;
      museumMotes.position.y = Math.sin(elapsed * 0.4) * 0.2;
    },
    locationAt(x: number, z: number, y: number): string {
      if (y > 3.2) return "Upper Mezzanine Gallery";
      if (x < -14) return "Portrait & People Wing";
      if (x > 14) return "Fest Chronicle & Video Hall";
      if (z < -7) return "North Rotunda";
      return "Grand Reception Hall";
    },
    dispose() {
      videoElements.forEach((v) => {
        v.pause();
        v.src = "";
      });
      dynamicTextures.forEach((t) => t.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
