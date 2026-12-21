/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Premium Heritage University Campus Level Builder.
   Features:
     - Tangent-space normal maps on ashlar stone, slate, flagstone, marble & grass
     - Custom GLSL animated reflecting fountain water + arcing water jets
     - Custom GLSL antique-gold portal veil
     - Multi-tier composite oaks, blossoms & cypresses with PBR wind-sway shader
     - Instanced swaying grass tufts & sculpted boxwood flowerbeds
     - Four distinct heritage buildings with pilasters, cornices, recessed
       arched windows, stepped entrances, balconies, brass railings & interiors
     - Wrought-iron perimeter gates, festoon avenue lamps & sunlit pollen motes
   ========================================================================== */

import * as THREE from "three";
import { PhysicsWorld } from "./physics";
import {
  attachFoliageWind,
  createPortalEnergyMaterial,
  createWaterMaterial,
  MaterialManager,
} from "./render";
import { TextureLibrary } from "./textures";
import { CAMPUS_LANDMARKS, InteractionTarget, WORLD_COORDS } from "./types";

export interface BuiltCampusLevel {
  group: THREE.Group;
  interactables: InteractionTarget[];
  boardHoloGroup: THREE.Group;
  portalVeil: THREE.Mesh;
  update: (elapsed: number, dt: number, boardActive: boolean) => void;
  locationAt: (x: number, z: number) => string;
  dispose: () => void;
}

export function buildCampusLevel(
  textures: TextureLibrary,
  physics: PhysicsWorld,
  shadowQuality: "low" | "med" | "high",
  sunDirection: THREE.Vector3,
  materialsMgr: MaterialManager,
): BuiltCampusLevel {
  const group = new THREE.Group();
  group.name = "campus_level";
  const interactables: InteractionTarget[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const banners: THREE.Mesh[] = [];
  const windUpdaters: Array<(t: number) => void> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  physics.worldBound = WORLD_COORDS.campusHalfExtent - 7;
  physics.groundHeightFn = (x, z) => {
    const r = Math.hypot(x, z);
    if (r < 92) return 0;
    const t = Math.min(1, (r - 92) / 56);
    return t * t * (7.2 + Math.sin(x * 0.042) * 2.8 + Math.cos(z * 0.046) * 2.6);
  };
  physics.surfaceFn = (x, z) => {
    const distPlaza = Math.hypot(x - WORLD_COORDS.plazaCenter.x, z - WORLD_COORDS.plazaCenter.z);
    if (distPlaza <= WORLD_COORDS.plazaRadius + 1.5) return "stone";
    if (Math.abs(x) <= 7.2 && z >= -72 && z <= 56) return "stone";
    if (Math.abs(z + 12) <= 6.2 && Math.abs(x) <= 58) return "stone";
    return "grass";
  };

  // --- Shared High-Res PBR Procedural Textures + Full-Anisotropy Normal Maps ---
  const aniso = textures.anisotropy;
  const grassTex = textures.campusGrass(76, 76, 1024);
  const pathTex = textures.flagstone(32, 8, 1024, "#d2c7b1");
  const plazaTex = textures.flagstone(14, 14, 1024, "#dbd1be");
  const bathStone = textures.ashlarStone("#e0d4bc", "#b2a489", 16, 11, 4, 2, 1024);
  const honeyStone = textures.ashlarStone("#cba97f", "#997c58", 18, 23, 4, 3, 1024);
  const edwardStone = textures.ashlarStone("#dad5c9", "#a49e91", 14, 37, 5, 2, 1024);
  const ochreStone = textures.ashlarStone("#d4b17b", "#a17f4f", 17, 51, 4, 2, 1024);
  const slateTex = textures.slateRoof(6, 4, 1024);
  const lobbyMarble = textures.museumMarble(5, 5, 1024);
  const windowTex = textures.windowGlass(512);
  const compassTex = textures.compassRose(1024);

  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: grassTex.map,
      normalMap: materialsMgr.normalFromBump(grassTex.bumpMap, 1.4, aniso),
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const pathMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: pathTex.map,
      normalMap: materialsMgr.normalFromBump(pathTex.bumpMap, 1.7, aniso),
      normalScale: new THREE.Vector2(0.58, 0.58),
      roughness: 0.82,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const plazaMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: plazaTex.map,
      normalMap: materialsMgr.normalFromBump(plazaTex.bumpMap, 1.5, aniso),
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.76,
      metalness: 0.05,
    }),
  );
  const marbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: lobbyMarble.map,
      roughnessMap: lobbyMarble.roughnessMap,
      roughness: 0.22,
      metalness: 0.08,
    }),
  );
  const bathMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: bathStone.map,
      normalMap: materialsMgr.normalFromBump(bathStone.bumpMap, 2.0, aniso),
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughnessMap: bathStone.roughnessMap,
      roughness: 0.84,
    }),
  );
  const honeyMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: honeyStone.map,
      normalMap: materialsMgr.normalFromBump(honeyStone.bumpMap, 2.1, aniso),
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: 0.86,
    }),
  );
  const edwardMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: edwardStone.map,
      normalMap: materialsMgr.normalFromBump(edwardStone.bumpMap, 1.9, aniso),
      normalScale: new THREE.Vector2(0.64, 0.64),
      roughness: 0.8,
    }),
  );
  const ochreMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: ochreStone.map,
      normalMap: materialsMgr.normalFromBump(ochreStone.bumpMap, 2.0, aniso),
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughness: 0.83,
    }),
  );
  const slateMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: slateTex.map,
      normalMap: materialsMgr.normalFromBump(slateTex.bumpMap, 2.2, aniso),
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughness: 0.56,
      metalness: 0.16,
    }),
  );
  const copperMat = materialsMgr.createVerdigrisCopper("campus_copper");
  const brassMat = materialsMgr.createBrushedBrass("campus_brass");
  const windowMat = materialsMgr.createArchitecturalGlass(windowTex, "campus_glass");
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e252a, roughness: 0.38, metalness: 0.82 }));
  const trimStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe9e1cf, roughness: 0.72, metalness: 0.03 }));
  const weatheredTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd0c6b2, roughness: 0.84, metalness: 0.02 }));
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b311d, roughness: 0.58, metalness: 0.05 }));
  const soilMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b2f24, roughness: 0.96 }));
  const lanternGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffc668,
      emissiveIntensity: 1.85,
      roughness: 0.2,
    }),
  );

  // --- Extended Rolling Terrain with Subtle Distant Hills ---
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(380, 380, 80, 80));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, physics.groundHeightFn(vx, vz));
  }
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, groundMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  // --- Grand Circular Plaza & Brass Compass Rose Medallion ---
  const plazaOuterRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(WORLD_COORDS.plazaRadius + 0.55, WORLD_COORDS.plazaRadius + 0.95, 0.14, 56)),
    weatheredTrimMat,
  );
  plazaOuterRim.position.set(WORLD_COORDS.plazaCenter.x, 0.01, WORLD_COORDS.plazaCenter.z);
  plazaOuterRim.receiveShadow = true;
  group.add(plazaOuterRim);

  const plaza = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(WORLD_COORDS.plazaRadius, WORLD_COORDS.plazaRadius + 0.2, 0.08, 56)),
    plazaMat,
  );
  plaza.position.set(WORLD_COORDS.plazaCenter.x, 0.05, WORLD_COORDS.plazaCenter.z);
  plaza.receiveShadow = true;
  group.add(plaza);

  const compassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: compassTex,
      roughness: 0.44,
      metalness: 0.28,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const compass = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(7.2, 56)), compassMat);
  compass.rotation.x = -Math.PI / 2;
  compass.position.set(WORLD_COORDS.plazaCenter.x, 0.095, WORLD_COORDS.plazaCenter.z);
  compass.receiveShadow = true;
  group.add(compass);

  // --- Monumental Sculpted Reflecting Fountain with Custom Water Shader & Arcing Jets ---
  const fountainGroup = new THREE.Group();
  fountainGroup.position.set(0, 0, -12);
  group.add(fountainGroup);

  const fStep1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.45, 4.7, 0.22, 24)), weatheredTrimMat);
  fStep1.position.y = 0.11;
  fStep1.receiveShadow = true;
  fountainGroup.add(fStep1);

  const basinOuter = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.85, 4.05, 0.72, 28)), trimStoneMat);
  basinOuter.position.y = 0.48;
  basinOuter.castShadow = true;
  basinOuter.receiveShadow = true;
  fountainGroup.add(basinOuter);
  const basinLip = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(3.65, 0.24, 10, 36)), weatheredTrimMat);
  basinLip.rotation.x = Math.PI / 2;
  basinLip.position.y = 0.85;
  basinLip.castShadow = true;
  fountainGroup.add(basinLip);
  physics.addCylinder(0, -12, 4.05, 1.3, 0, "fountain_basin", "prop");

  const waterShaderMat = trackMat(createWaterMaterial(sunDirection));
  const waterDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(3.52, 40)), waterShaderMat);
  waterDisc.rotation.x = -Math.PI / 2;
  waterDisc.position.y = 0.79;
  fountainGroup.add(waterDisc);

  // LatheGeometry classical pedestal & tiered bowls
  const pedProfile = [
    new THREE.Vector2(0.82, 0.0),
    new THREE.Vector2(0.78, 0.22),
    new THREE.Vector2(0.46, 0.55),
    new THREE.Vector2(0.38, 1.15),
    new THREE.Vector2(0.55, 1.48),
    new THREE.Vector2(1.75, 1.72),
    new THREE.Vector2(1.68, 1.85),
    new THREE.Vector2(0.44, 1.92),
    new THREE.Vector2(0.30, 2.38),
    new THREE.Vector2(0.95, 2.66),
    new THREE.Vector2(0.86, 2.78),
    new THREE.Vector2(0.24, 2.86),
    new THREE.Vector2(0.26, 3.22),
    new THREE.Vector2(0.05, 3.55),
  ];
  const fPed = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(pedProfile, 28)), trimStoneMat);
  fPed.position.y = 0.55;
  fPed.castShadow = true;
  fPed.receiveShadow = true;
  fountainGroup.add(fPed);

  const fFinial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 14, 14)), brassMat);
  fFinial.position.y = 4.18;
  fountainGroup.add(fFinial);

  // Graceful arcing translucent water jets
  const jetMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe6f6fa,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(Math.cos(a) * 0.42, 2.36, Math.sin(a) * 0.42),
      new THREE.Vector3(Math.cos(a) * 1.95, 3.2, Math.sin(a) * 1.95),
      new THREE.Vector3(Math.cos(a) * 2.55, 0.82, Math.sin(a) * 2.55),
    );
    const jet = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 16, 0.045, 6, false)), jetMat);
    fountainGroup.add(jet);
  }

  // --- Ceremonial Paved Avenues with Dressed Stone Curbs ---
  const addAvenue = (x: number, z: number, w: number, d: number) => {
    const slab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.06, d)), pathMat);
    slab.position.set(x, 0.02, z);
    slab.receiveShadow = true;
    group.add(slab);
    if (d > w) {
      for (const sx of [-w / 2 - 0.28, w / 2 + 0.28]) {
        const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.16, d)), weatheredTrimMat);
        curb.position.set(x + sx, 0.08, z);
        curb.receiveShadow = true;
        group.add(curb);
      }
    } else {
      for (const sz of [-d / 2 - 0.28, d / 2 + 0.28]) {
        const curb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.16, 0.52)), weatheredTrimMat);
        curb.position.set(x, 0.08, z + sz);
        curb.receiveShadow = true;
        group.add(curb);
      }
    }
  };
  addAvenue(0, -10, 12.8, 128);
  addAvenue(0, -12, 110, 10.8);

  // Arrival Terrace with carved stone balustrades & brass handrails
  const terrace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(19, 0.14, 12.5)), plazaMat);
  terrace.position.set(0, 0.02, 14.5);
  terrace.receiveShadow = true;
  group.add(terrace);

  for (const side of [-1, 1]) {
    const railBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.8, 0.22, 0.62)), trimStoneMat);
    railBase.position.set(side * 6.4, 0.16, 20.3);
    railBase.castShadow = true;
    railBase.receiveShadow = true;
    group.add(railBase);
    for (let bi = -2; bi <= 2; bi++) {
      const bal = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 0.58, 10)), trimStoneMat);
      bal.position.set(side * 6.4 + bi * 1.1, 0.54, 20.3);
      bal.castShadow = true;
      group.add(bal);
    }
    const railTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.1, 0.14, 0.66)), weatheredTrimMat);
    railTop.position.set(side * 6.4, 0.88, 20.3);
    railTop.castShadow = true;
    group.add(railTop);
    const cornerPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 1.15, 0.75)), trimStoneMat);
    cornerPost.position.set(side * 3.45, 0.58, 20.3);
    cornerPost.castShadow = true;
    group.add(cornerPost);
    const urn = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.28, 12, 10)), brassMat);
    urn.scale.set(1, 0.82, 1);
    urn.position.set(side * 3.45, 1.32, 20.3);
    group.add(urn);
    physics.addBox(side * 6.4, 0.45, 20.3, 6.2, 0.95, 0.75, "terrace_balustrade", "prop");
  }

  // --- MONUMENTAL REGISTRATION & ANNOUNCEMENT BOARD ---
  const boardGroup = new THREE.Group();
  boardGroup.position.set(WORLD_COORDS.board.x, 0, WORLD_COORDS.board.z);
  group.add(boardGroup);

  const bStep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.6, 0.2, 2.2)), weatheredTrimMat);
  bStep.position.y = 0.1;
  bStep.receiveShadow = true;
  boardGroup.add(bStep);
  const bPlinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.42, 1.55)), trimStoneMat);
  bPlinth.position.y = 0.34;
  bPlinth.castShadow = true;
  bPlinth.receiveShadow = true;
  boardGroup.add(bPlinth);
  const bLowerWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 0.92, 0.96)), bathMat);
  bLowerWall.position.y = 0.96;
  bLowerWall.castShadow = true;
  boardGroup.add(bLowerWall);

  for (const px of [-2.88, 2.88]) {
    const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 3.4, 0.76)), trimStoneMat);
    pillar.position.set(px, 2.18, 0);
    pillar.castShadow = true;
    boardGroup.add(pillar);
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.82, 0.22, 0.98)), brassMat);
    cap.position.set(px, 3.92, 0);
    boardGroup.add(cap);
    const sconceArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.1, 0.36)), ironMat);
    sconceArm.position.set(px, 3.16, 0.46);
    boardGroup.add(sconceArm);
    const sconce = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 12, 12)), lanternGlowMat);
    sconce.position.set(px, 3.3, 0.62);
    boardGroup.add(sconce);
  }

  const bFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.26, 2.74, 0.48)), ironMat);
  bFrame.position.set(0, 2.62, 0);
  bFrame.castShadow = true;
  boardGroup.add(bFrame);

  const boardTex = textures.noticeBoardFace();
  const boardFaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: boardTex,
      roughness: 0.38,
      metalness: 0.08,
      emissive: 0x22382c,
      emissiveIntensity: 0.18,
    }),
  );
  const faceGeo = trackGeo(new THREE.PlaneGeometry(4.84, 2.48));
  const faceFront = new THREE.Mesh(faceGeo, boardFaceMat);
  faceFront.position.set(0, 2.62, 0.25);
  boardGroup.add(faceFront);
  const faceBack = new THREE.Mesh(faceGeo, boardFaceMat);
  faceBack.position.set(0, 2.62, -0.25);
  faceBack.rotation.y = Math.PI;
  boardGroup.add(faceBack);

  const canopy = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.95, 1.12, 4)), copperMat);
  canopy.rotation.y = Math.PI / 4;
  canopy.scale.set(1.08, 1.0, 0.36);
  canopy.position.set(0, 4.5, 0);
  canopy.castShadow = true;
  boardGroup.add(canopy);
  const crest = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 24)), brassMat);
  crest.rotation.x = Math.PI / 2;
  crest.position.set(0, 4.24, 0.6);
  boardGroup.add(crest);

  // World-anchored holographic projection ring
  const boardHoloGroup = new THREE.Group();
  boardHoloGroup.position.set(0, 2.65, 1.25);
  boardGroup.add(boardHoloGroup);
  const holoRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe6c373,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const holoRing1 = new THREE.Mesh(trackGeo(new THREE.RingGeometry(2.45, 2.56, 56)), holoRingMat);
  boardHoloGroup.add(holoRing1);
  const holoPanel = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(5.6, 3.2)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x7fd4c6,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  boardHoloGroup.add(holoPanel);
  boardHoloGroup.visible = false;

  const boardLight = new THREE.PointLight(0xffdfb0, shadowQuality === "low" ? 0 : 10, 14, 1.7);
  boardLight.position.set(0, 4.2, 2.4);
  boardGroup.add(boardLight);

  physics.addBox(WORLD_COORDS.board.x, 2.2, WORLD_COORDS.board.z, 6.8, 4.6, 1.55, "notice_board", "wall");
  interactables.push({
    id: "registration-board",
    kind: "board",
    label: "Registration & Announcement Board",
    hint: "Press E to open the UNVI 2K26 registry",
    x: WORLD_COORDS.board.x,
    y: 2.2,
    z: WORLD_COORDS.board.z + 1.85,
    radius: 5.8,
  });

  // --- Quick Memory Upload Kiosk ---
  const kiosk = new THREE.Group();
  kiosk.position.set(WORLD_COORDS.uploadKiosk.x, 0, WORLD_COORDS.uploadKiosk.z);
  kiosk.rotation.y = Math.PI / 5;
  group.add(kiosk);
  const kBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.0, 1.16, 0.36, 12)), weatheredTrimMat);
  kBase.position.y = 0.18;
  kBase.castShadow = true;
  kiosk.add(kBase);
  const kPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.56, 2.28, 0.44)), bathMat);
  kPost.position.y = 1.48;
  kPost.castShadow = true;
  kiosk.add(kPost);
  const kRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.38, 0.48, 4)), copperMat);
  kRoof.rotation.y = Math.PI / 4;
  kRoof.scale.set(1.0, 1.0, 0.55);
  kRoof.position.y = 2.86;
  kiosk.add(kRoof);
  const kPlaqueTex = textures.signPlaque("ADD MEMORY", "Upload photos & videos", "#69c7b8");
  const kPlaque = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.42, 0.44)),
    trackMat(new THREE.MeshBasicMaterial({ map: kPlaqueTex })),
  );
  kPlaque.position.set(0, 2.15, 0.23);
  kiosk.add(kPlaque);
  const kOrb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.22, 0)), brassMat);
  kOrb.position.set(0, 3.36, 0);
  kiosk.add(kOrb);
  physics.addCylinder(WORLD_COORDS.uploadKiosk.x, WORLD_COORDS.uploadKiosk.z, 1.08, 3.2, 0, "upload_kiosk", "prop");
  interactables.push({
    id: "upload-kiosk",
    kind: "upload_kiosk",
    label: "Community Memory Drop",
    hint: "Press E to upload photos or videos",
    x: WORLD_COORDS.uploadKiosk.x,
    y: 1.5,
    z: WORLD_COORDS.uploadKiosk.z,
    radius: 4.5,
  });

  // --- Ornate MEMORY GALLERY PORTAL ARCH (North Boulevard z=-42) ---
  const portalGroup = new THREE.Group();
  portalGroup.position.set(WORLD_COORDS.museumPortal.x, 0, WORLD_COORDS.museumPortal.z);
  group.add(portalGroup);

  for (const sx of [-4.8, 4.8]) {
    const pier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.3, 8.8, 2.5)), edwardMat);
    pier.position.set(sx, 4.4, 0);
    pier.castShadow = true;
    pier.receiveShadow = true;
    portalGroup.add(pier);
    physics.addBox(sx, 4.4, WORLD_COORDS.museumPortal.z, 2.3, 8.8, 2.5, "portal_pier", "wall");

    // Decorative engaged pilasters on piers
    const pilaster = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.7, 7.6, 2.85)), trimStoneMat);
    pilaster.position.set(sx, 4.1, 0);
    portalGroup.add(pilaster);
    const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.9, 1.2, 3.1)), weatheredTrimMat);
    plinth.position.set(sx, 0.6, 0);
    portalGroup.add(plinth);
    const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.5, 16, 14)), brassMat);
    finial.position.set(sx, 9.45, 0);
    portalGroup.add(finial);
    const lamp = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 12, 12)), lanternGlowMat);
    lamp.position.set(sx > 0 ? sx - 1.45 : sx + 1.45, 5.2, 1.35);
    portalGroup.add(lamp);
  }
  const archLintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.8, 1.9, 2.9)), trimStoneMat);
  archLintel.position.set(0, 8.8, 0);
  archLintel.castShadow = true;
  portalGroup.add(archLintel);
  const archCornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(13.6, 0.45, 3.4)), weatheredTrimMat);
  archCornice.position.set(0, 9.95, 0);
  portalGroup.add(archCornice);

  const portalSignTex = textures.signPlaque("MEMORY GALLERY", "Enter the Heritage Museum", "#e3c072");
  const portalSign = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(7.6, 1.48)),
    trackMat(new THREE.MeshBasicMaterial({ map: portalSignTex })),
  );
  portalSign.position.set(0, 8.8, 1.48);
  portalGroup.add(portalSign);
  const portalSignBack = portalSign.clone();
  portalSignBack.position.z = -1.48;
  portalSignBack.rotation.y = Math.PI;
  portalGroup.add(portalSignBack);

  const portalMat = trackMat(createPortalEnergyMaterial());
  const portalVeil = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(7.3, 7.8)), portalMat);
  portalVeil.position.set(0, 3.9, 0);
  portalGroup.add(portalVeil);

  interactables.push({
    id: "museum-portal",
    kind: "portal_museum",
    label: "Memory Gallery Portal",
    hint: "Press E to enter the Heritage Museum",
    x: WORLD_COORDS.museumPortal.x,
    y: 2.2,
    z: WORLD_COORDS.museumPortal.z,
    radius: 6.4,
  });

  // --- HELPER: Detailed Heritage Institutional Hall with Pilasters, Stairs, Balconies & Interiors ---
  const buildHeritageHall = (
    landmark: typeof CAMPUS_LANDMARKS[number],
    wallMat: THREE.Material,
    style: "rotunda" | "gothic" | "edwardian" | "venetian",
  ) => {
    const bGroup = new THREE.Group();
    bGroup.position.set(landmark.x, 0, landmark.z);
    bGroup.rotation.y = landmark.facingYaw;
    group.add(bGroup);

    const w = landmark.footprintW;
    const d = landmark.footprintD;
    const wallH = style === "edwardian" ? 13.4 : style === "gothic" ? 12.8 : 11.4;
    const wallT = 1.45;
    const doorW = 6.6;

    // Stepped stone plinth & ceremonial entrance stair apron
    const floorSlab = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 2.8, 0.34, d + 2.8)), marbleMat);
    floorSlab.position.y = 0.08;
    floorSlab.receiveShadow = true;
    bGroup.add(floorSlab);

    for (let si = 0; si < 3; si++) {
      const step = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(doorW + 6.4 - si * 0.8, 0.14, 1.0 + si * 0.7)),
        weatheredTrimMat,
      );
      step.position.set(0, 0.07 + (2 - si) * 0.06, d / 2 + 4.4 - si * 0.4);
      step.receiveShadow = true;
      bGroup.add(step);
    }

    const cosY = Math.cos(landmark.facingYaw);
    const sinY = Math.sin(landmark.facingYaw);
    const addLocalBox = (lx: number, ly: number, lz: number, lw: number, lh: number, ld: number) => {
      const wx = landmark.x + lx * cosY + lz * sinY;
      const wz = landmark.z - lx * sinY + lz * cosY;
      const isSwapped = Math.abs(sinY) > 0.7;
      physics.addBox(wx, ly, wz, isSwapped ? ld : lw, lh, isSwapped ? lw : ld, `${landmark.id}_wall`, "wall");
    };

    const isSwapped = Math.abs(sinY) > 0.7;
    physics.addFloorBox(landmark.x, 0.25, landmark.z, isSwapped ? d + 2.2 : w + 2.2, isSwapped ? w + 2.2 : d + 2.2, "marble");

    // 4 exterior walls with wide arched entrance
    const frontSegW = (w - doorW) / 2;
    for (const side of [-1, 1]) {
      const seg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(frontSegW, wallH, wallT)), wallMat);
      seg.position.set(side * (doorW / 2 + frontSegW / 2), wallH / 2, d / 2 - wallT / 2);
      seg.castShadow = true;
      seg.receiveShadow = true;
      bGroup.add(seg);
      addLocalBox(side * (doorW / 2 + frontSegW / 2), wallH / 2, d / 2 - wallT / 2, frontSegW, wallH, wallT);
    }
    const lintel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(doorW + 0.6, wallH - 5.6, wallT)), wallMat);
    lintel.position.set(0, 5.6 + (wallH - 5.6) / 2, d / 2 - wallT / 2);
    lintel.castShadow = true;
    bGroup.add(lintel);

    const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, wallH, wallT)), wallMat);
    backWall.position.set(0, wallH / 2, -d / 2 + wallT / 2);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    bGroup.add(backWall);
    addLocalBox(0, wallH / 2, -d / 2 + wallT / 2, w, wallH, wallT);

    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(wallT, wallH, d - wallT * 2)), wallMat);
      sideWall.position.set(side * (w / 2 - wallT / 2), wallH / 2, 0);
      sideWall.castShadow = true;
      sideWall.receiveShadow = true;
      bGroup.add(sideWall);
      addLocalBox(side * (w / 2 - wallT / 2), wallH / 2, 0, wallT, wallH, d - wallT * 2);
    }

    // Rusticated ground-floor water-table band + mid string course + overhanging cornice
    const baseBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.6, 1.35, d + 0.6)), weatheredTrimMat);
    baseBand.position.y = 0.85;
    baseBand.receiveShadow = true;
    bGroup.add(baseBand);

    const midBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.85, 0.42, d + 0.85)), trimStoneMat);
    midBand.position.y = 6.2;
    bGroup.add(midBand);

    const cornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 1.9, 0.9, d + 1.9)), trimStoneMat);
    cornice.position.y = wallH + 0.45;
    cornice.castShadow = true;
    bGroup.add(cornice);

    // Corner quoined pilasters framing the building mass
    for (const cx of [-w / 2, w / 2]) {
      for (const cz of [-d / 2, d / 2]) {
        const quoin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, wallH + 0.2, 1.15)), trimStoneMat);
        quoin.position.set(cx, wallH / 2, cz);
        quoin.castShadow = true;
        bGroup.add(quoin);
      }
    }

    // Recessed architectural windows with stone sills, keystones & flanking pilasters
    const winCountX = Math.max(3, Math.floor((w - 8) / 5.2));
    for (let i = 0; i < winCountX; i++) {
      const wx = -w / 2 + 3.8 + (i * (w - 7.6)) / Math.max(1, winCountX - 1);
      if (Math.abs(wx) < doorW * 0.72) continue;
      for (const wy of [4.1, 8.6]) {
        if (wy > wallH - 2.1) continue;
        const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.15, 3.25, 0.22)), windowMat);
        win.position.set(wx, wy, d / 2 + 0.04);
        bGroup.add(win);
        const sill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.26, 0.54)), trimStoneMat);
        sill.position.set(wx, wy - 1.68, d / 2 + 0.16);
        bGroup.add(sill);
        const hood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.65, 0.34, 0.42)), trimStoneMat);
        hood.position.set(wx, wy + 1.72, d / 2 + 0.14);
        bGroup.add(hood);
        const keystone = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.52, 0.48)), brassMat);
        keystone.position.set(wx, wy + 1.78, d / 2 + 0.18);
        bGroup.add(keystone);
      }
      // Vertical engaged facade pilaster between window bays
      const pil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, wallH - 1.2, 0.38)), trimStoneMat);
      pil.position.set(wx + 2.25, wallH / 2 + 0.2, d / 2 + 0.14);
      if (Math.abs(wx + 2.25) < w / 2 - 1.2 && Math.abs(wx + 2.25) > doorW * 0.6) bGroup.add(pil);
    }

    const winCountZ = Math.max(3, Math.floor((d - 6) / 5.6));
    for (const side of [-1, 1]) {
      for (let i = 0; i < winCountZ; i++) {
        const wz = -d / 2 + 4.4 + (i * (d - 8.8)) / Math.max(1, winCountZ - 1);
        const win = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 4.9, 2.2)), windowMat);
        win.position.set(side * (w / 2 + 0.04), 5.6, wz);
        bGroup.add(win);
        const sill = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.26, 2.6)), trimStoneMat);
        sill.position.set(side * (w / 2 + 0.12), 3.1, wz);
        bGroup.add(sill);
        const pil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, wallH - 1.2, 0.55)), trimStoneMat);
        pil.position.set(side * (w / 2 + 0.12), wallH / 2 + 0.2, wz + 2.6);
        if (Math.abs(wz + 2.6) < d / 2 - 1.2) bGroup.add(pil);
      }
    }

    // Grand entrance portico with fluted-ratio columns, balcony railing & pediment
    for (const cx of [-4.8, -2.5, 2.5, 4.8]) {
      const colBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.72, 1.15)), weatheredTrimMat);
      colBase.position.set(cx, 0.36, d / 2 + 2.8);
      bGroup.add(colBase);
      const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.44, 0.52, 7.2, 18)), trimStoneMat);
      col.position.set(cx, 4.3, d / 2 + 2.8);
      col.castShadow = true;
      bGroup.add(col);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.24, 0.42, 1.24)), trimStoneMat);
      cap.position.set(cx, 7.95, d / 2 + 2.8);
      bGroup.add(cap);
      addLocalBox(cx, 4.0, d / 2 + 2.8, 1.05, 8.0, 1.05);
    }
    const porticoRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.2, 0.88, 5.4)), trimStoneMat);
    porticoRoof.position.set(0, 8.5, d / 2 + 1.9);
    porticoRoof.castShadow = true;
    bGroup.add(porticoRoof);

    // Wrought-iron balcony railing crowning portico
    const railBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.6, 0.1, 0.12)), ironMat);
    railBar.position.set(0, 9.65, d / 2 + 4.4);
    bGroup.add(railBar);
    for (let rx = -5.4; rx <= 5.4; rx += 0.9) {
      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.82, 6)), ironMat);
      post.position.set(rx, 9.25, d / 2 + 4.4);
      bGroup.add(post);
    }

    const pediment = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(6.8, 2.5, 3)), trimStoneMat);
    pediment.rotation.y = Math.PI / 2;
    pediment.scale.set(0.18, 1.0, 1.68);
    pediment.position.set(0, 10.1, d / 2 + 3.2);
    pediment.castShadow = true;
    bGroup.add(pediment);

    // Flanking bronze entrance lanterns
    for (const lx of [-3.65, 3.65]) {
      const lamp = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 12, 12)), lanternGlowMat);
      lamp.position.set(lx, 5.1, d / 2 + 0.55);
      bGroup.add(lamp);
    }

    // Engraved building plaque
    const plaqueTex = textures.signPlaque(landmark.name, landmark.subtitle, "#e0be70");
    const plaque = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(7.2, 1.6)),
      trackMat(new THREE.MeshBasicMaterial({ map: plaqueTex })),
    );
    plaque.position.set(0, 7.1, d / 2 + 0.24);
    bGroup.add(plaque);

    // Interior lobby reception desk & warm hall light
    const desk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.8, 1.15, 1.4)), darkWoodMat);
    desk.position.set(0, 0.78, -d / 2 + 6.5);
    desk.castShadow = true;
    bGroup.add(desk);
    addLocalBox(0, 0.78, -d / 2 + 6.5, 4.8, 1.15, 1.4);
    const deskTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.1, 0.14, 1.65)), brassMat);
    deskTop.position.set(0, 1.38, -d / 2 + 6.5);
    bGroup.add(deskTop);

    const interiorBanner = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(5.8, 2.9)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.exhibitPlaqueTexture(landmark.name, landmark.architecturalStyle, "UNVI 2K26 Founding Campus Hall"),
        }),
      ),
    );
    interiorBanner.position.set(0, 4.8, -d / 2 + 1.54);
    bGroup.add(interiorBanner);

    if (shadowQuality !== "low") {
      const lobbyLight = new THREE.PointLight(0xffdca8, 26, 28, 1.5);
      lobbyLight.position.set(0, 7.6, 0);
      bGroup.add(lobbyLight);
    }

    // --- DISTINCT ARCHITECTURAL ROOFLINES ---
    if (style === "rotunda") {
      const drum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8.4, 8.9, 4.8, 28)), trimStoneMat);
      drum.position.y = wallH + 2.9;
      drum.castShadow = true;
      bGroup.add(drum);
      const drumRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(8.5, 0.35, 10, 32)), brassMat);
      drumRing.rotation.x = Math.PI / 2;
      drumRing.position.y = wallH + 5.2;
      bGroup.add(drumRing);
      const dome = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(8.2, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2)),
        copperMat,
      );
      dome.position.y = wallH + 5.1;
      dome.castShadow = true;
      bGroup.add(dome);
      const lantern = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.6, 1.9, 3.4, 14)), trimStoneMat);
      lantern.position.y = wallH + 13.8;
      bGroup.add(lantern);
      const spire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.65, 3.9, 12)), brassMat);
      spire.position.y = wallH + 17.4;
      bGroup.add(spire);
    } else if (style === "gothic") {
      const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(d * 0.62, 7.2, 4)), slateMat);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(0.86, 1, 1.02);
      roof.position.y = wallH + 4.1;
      roof.castShadow = true;
      bGroup.add(roof);
      for (const tx of [-w / 2 + 2.5, w / 2 - 2.5]) {
        const tower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.0, 9.8, 5.0)), wallMat);
        tower.position.set(tx, wallH + 4.9, d / 2 - 2.5);
        tower.castShadow = true;
        bGroup.add(tower);
        const tCornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.55, 5.6)), trimStoneMat);
        tCornice.position.set(tx, wallH + 9.8, d / 2 - 2.5);
        bGroup.add(tCornice);
        const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.6, 7.0, 4)), slateMat);
        cap.rotation.y = Math.PI / 4;
        cap.position.set(tx, wallH + 13.4, d / 2 - 2.5);
        bGroup.add(cap);
      }
      const rose = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.2, 0.28, 12, 28)), brassMat);
      rose.position.set(0, 9.6, d / 2 + 0.16);
      bGroup.add(rose);
    } else if (style === "edwardian") {
      const mansard = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(w * 0.34, w * 0.48, 4.4, 4)), slateMat);
      mansard.rotation.y = Math.PI / 4;
      mansard.scale.set(1.38, 1.0, 0.85);
      mansard.position.y = wallH + 2.8;
      mansard.castShadow = true;
      bGroup.add(mansard);
      const clockTower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.0, 9.6, 7.0)), trimStoneMat);
      clockTower.position.set(0, wallH + 6.0, 0);
      clockTower.castShadow = true;
      bGroup.add(clockTower);
      const clockRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.05, 0.18, 10, 28)), brassMat);
      clockRim.position.set(0, wallH + 7.4, 3.55);
      bGroup.add(clockRim);
      const clockFace = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(1.96, 28)), lanternGlowMat);
      clockFace.position.set(0, wallH + 7.4, 3.52);
      bGroup.add(clockFace);
      const turretRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(5.2, 6.6, 4)), copperMat);
      turretRoof.rotation.y = Math.PI / 4;
      turretRoof.position.set(0, wallH + 14.0, 0);
      bGroup.add(turretRoof);
    } else {
      const baseRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w + 0.8, 1.45, d + 0.8)), copperMat);
      baseRoof.position.y = wallH + 1.2;
      bGroup.add(baseRoof);
      const glassCupola = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(6.8, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2)),
        windowMat,
      );
      glassCupola.position.y = wallH + 1.85;
      bGroup.add(glassCupola);
      const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(6.8, 0.36, 10, 32)), brassMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = wallH + 1.85;
      bGroup.add(ring);
      const finial = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.95, 4.1, 14)), brassMat);
      finial.position.y = wallH + 10.1;
      bGroup.add(finial);
    }

    interactables.push({
      id: `building-${landmark.id}`,
      kind: "building",
      label: `${landmark.name} — ${landmark.subtitle}`,
      hint: `Press E to inspect ${landmark.name}`,
      x: landmark.doorX,
      y: 2.0,
      z: landmark.doorZ,
      radius: 4.6,
      data: {
        landmarkId: landmark.id,
        name: landmark.name,
        subtitle: landmark.subtitle,
        description: landmark.description,
      },
    });
  };

  buildHeritageHall(CAMPUS_LANDMARKS[0], bathMat, "rotunda");
  buildHeritageHall(CAMPUS_LANDMARKS[1], honeyMat, "gothic");
  buildHeritageHall(CAMPUS_LANDMARKS[2], edwardMat, "edwardian");
  buildHeritageHall(CAMPUS_LANDMARKS[3], ochreMat, "venetian");

  // --- Ornamental Street Lamps & Overhead Boulevard String-Lights ---
  const lampPositions: Array<[number, number]> = [
    [-8.2, 10], [8.2, 10],
    [-8.2, -26], [8.2, -26],
    [-8.2, -38], [8.2, -38],
    [-24, -18.5], [-24, -5.5],
    [24, -18.5], [24, -5.5],
    [-38, -18.5], [38, -18.5],
    [-8.2, 32], [8.2, 32],
    [13, -2], [-13, -2],
    [-13, -22], [13, -22],
  ];
  const lampBaseGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.32, 0.55, 8));
  const lampPostGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.14, 4.1, 10));
  const lampHeadGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.16, 0.48, 6));
  const lampCapGeo = trackGeo(new THREE.ConeGeometry(0.38, 0.32, 6));

  for (const [lx, lz] of lampPositions) {
    const lamp = new THREE.Group();
    lamp.position.set(lx, 0, lz);
    const b = new THREE.Mesh(lampBaseGeo, ironMat);
    b.position.y = 0.27;
    lamp.add(b);
    const pole = new THREE.Mesh(lampPostGeo, ironMat);
    pole.position.y = 2.4;
    pole.castShadow = shadowQuality === "high";
    lamp.add(pole);
    const glass = new THREE.Mesh(lampHeadGeo, lanternGlowMat);
    glass.position.y = 4.6;
    lamp.add(glass);
    const cap = new THREE.Mesh(lampCapGeo, ironMat);
    cap.position.y = 4.98;
    lamp.add(cap);
    group.add(lamp);
    physics.addCylinder(lx, lz, 0.26, 4.8, 0, "lamp", "prop");
  }

  // Warm overhead festoon light catenaries crossing the North boulevard
  const festoonPairs: Array<number> = [-26, -34];
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.09, 6, 6));
  for (const fz of festoonPairs) {
    const wire = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-8.2, 4.7, fz),
      new THREE.Vector3(0, 3.85, fz),
      new THREE.Vector3(8.2, 4.7, fz),
    );
    const cord = new THREE.Mesh(trackGeo(new THREE.TubeGeometry(wire, 16, 0.025, 4, false)), ironMat);
    group.add(cord);
    for (let bi = 1; bi < 8; bi++) {
      const p = wire.getPoint(bi / 8);
      const bulb = new THREE.Mesh(bulbGeo, lanternGlowMat);
      bulb.position.copy(p).setY(p.y - 0.12);
      group.add(bulb);
    }
  }

  // --- Cast-iron & Slatted Oak Benches around Plaza ---
  const benchPositions: Array<[number, number, number]> = [
    [-12, -12, Math.PI / 2],
    [12, -12, -Math.PI / 2],
    [-8.5, -20.5, Math.PI / 4],
    [8.5, -20.5, -Math.PI / 4],
    [-8.5, -3.5, (3 * Math.PI) / 4],
    [8.5, -3.5, (-3 * Math.PI) / 4],
  ];
  for (const [bx, bz, ry] of benchPositions) {
    const bench = new THREE.Group();
    bench.position.set(bx, 0, bz);
    bench.rotation.y = ry;
    for (const sz of [-0.17, 0, 0.17]) {
      const slat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.18, 0.055, 0.13)), darkWoodMat);
      slat.position.set(0, 0.48, sz);
      slat.castShadow = true;
      bench.add(slat);
    }
    const back = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.18, 0.42, 0.075)), darkWoodMat);
    back.position.set(0, 0.78, -0.24);
    back.rotation.x = -0.15;
    bench.add(back);
    for (const sx of [-0.94, 0.94]) {
      const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.48, 0.56)), ironMat);
      leg.position.set(sx, 0.24, 0);
      bench.add(leg);
      const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.07, 0.54)), ironMat);
      arm.position.set(sx, 0.66, 0);
      bench.add(arm);
    }
    group.add(bench);
    physics.addBox(bx, 0.45, bz, 1.4, 0.9, 1.4, "bench", "prop");
  }

  // --- Heraldic Flagpoles ---
  const bannerMat1 = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e3547, roughness: 0.85, side: THREE.DoubleSide }),
  );
  const bannerMat2 = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8f2d38, roughness: 0.85, side: THREE.DoubleSide }),
  );
  for (const [fx, fz, bm] of [
    [-11, -34, bannerMat1],
    [11, -34, bannerMat2],
    [-11, 28, bannerMat2],
    [11, 28, bannerMat1],
  ] as Array<[number, number, THREE.Material]>) {
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.115, 9.4, 10)), brassMat);
    pole.position.set(fx, 4.7, fz);
    pole.castShadow = true;
    group.add(pole);
    const fin = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 10, 10)), brassMat);
    fin.position.set(fx, 9.5, fz);
    group.add(fin);
    const flag = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.35, 1.2, 8, 2)), bm);
    flag.position.set(fx + 1.18, 8.35, fz);
    group.add(flag);
    banners.push(flag);
    physics.addCylinder(fx, fz, 0.22, 9.2, 0, "flagpole", "prop");
  }

  // --- Composite Multi-Tier Natural Trees with PBR Wind-Sway Shader ---
  const treeCoords: Array<{ x: number; z: number; kind: "oak" | "cypress" | "blossom"; scale: number }> = [];
  const curated: Array<[number, number, "oak" | "cypress" | "blossom", number]> = [
    [-22, 14, "oak", 1.12], [22, 14, "oak", 1.04],
    [-28, 22, "blossom", 0.98], [28, 22, "blossom", 1.06],
    [-22, -32, "oak", 1.15], [22, -32, "oak", 1.08],
    [-34, -36, "cypress", 1.22], [-28, -42, "cypress", 1.08],
    [34, -36, "cypress", 1.16], [28, -42, "cypress", 1.1],
    [-38, 12, "oak", 1.2], [38, 12, "oak", 1.16],
    [-22, 40, "cypress", 1.12], [22, 40, "cypress", 1.18],
    [-34, 42, "oak", 1.06], [34, 42, "oak", 1.12],
    [-46, -42, "oak", 1.2], [46, -42, "oak", 1.25],
    [-48, 24, "blossom", 0.98], [48, 24, "blossom", 1.04],
  ];
  curated.forEach(([x, z, k, s]) => treeCoords.push({ x, z, kind: k, scale: s }));

  // Natural woodland perimeter grove
  const groveCount = 72;
  for (let i = 0; i < groveCount; i++) {
    const a = (i / groveCount) * Math.PI * 2;
    const rad = 84 + ((i * 37) % 19);
    const tx = Math.cos(a) * rad;
    const tz = Math.sin(a) * rad;
    if (Math.abs(tx) < 22 && tz < -55) continue;
    const kind = i % 5 === 0 ? "cypress" : i % 7 === 0 ? "blossom" : "oak";
    treeCoords.push({ x: tx, z: tz, kind, scale: 0.9 + ((i * 19) % 34) / 100 });
  }

  const oaks = treeCoords.filter((t) => t.kind === "oak");
  const cypresses = treeCoords.filter((t) => t.kind === "cypress");
  const blossoms = treeCoords.filter((t) => t.kind === "blossom");

  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.44, 4.3, 9));
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.93 }));
  const leafClusterGeo = trackGeo(new THREE.IcosahedronGeometry(2.15, 2));
  const oakCanopyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }));
  windUpdaters.push(attachFoliageWind(oakCanopyMat, 0.14, 1.5).update);

  const blossomMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf2cad2, roughness: 0.82 }));
  windUpdaters.push(attachFoliageWind(blossomMat, 0.16, 1.65).update);

  const cypressTierGeo = trackGeo(new THREE.ConeGeometry(1.5, 4.4, 10));
  const cypressMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2d4a35, roughness: 0.86 }));
  windUpdaters.push(attachFoliageWind(cypressMat, 0.12, 1.35).update);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Trunks for oaks & blossoms
  const oakTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, oaks.length + blossoms.length);
  oakTrunks.castShadow = shadowQuality === "high";
  // 4 overlapping foliage clusters per oak tree (natural irregular silhouette!)
  const oakCrowns = new THREE.InstancedMesh(leafClusterGeo, oakCanopyMat, oaks.length * 4);
  oakCrowns.castShadow = shadowQuality !== "low";
  oakCrowns.receiveShadow = true;

  const crownOffsets: Array<[number, number, number, number]> = [
    [0, 5.9, 0, 1.15],
    [-1.4, 5.0, 0.9, 0.88],
    [1.35, 5.2, -0.75, 0.92],
    [0.2, 6.7, 0.65, 0.78],
  ];

  oaks.forEach((t, i) => {
    const gy = physics.groundHeightFn!(t.x, t.z);
    dummy.position.set(t.x, gy + 2.0 * t.scale, t.z);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.rotation.set(0, i * 1.1, 0);
    dummy.updateMatrix();
    oakTrunks.setMatrixAt(i, dummy.matrix);

    crownOffsets.forEach(([ox, oy, oz, os], ci) => {
      const rot = i * 1.7;
      const rx = ox * Math.cos(rot) - oz * Math.sin(rot);
      const rz = ox * Math.sin(rot) + oz * Math.cos(rot);
      dummy.position.set(t.x + rx * t.scale, gy + oy * t.scale, t.z + rz * t.scale);
      dummy.scale.set(t.scale * os * 1.12, t.scale * os * 0.82, t.scale * os);
      dummy.rotation.set(ci * 0.5, rot + ci, 0);
      dummy.updateMatrix();
      oakCrowns.setMatrixAt(i * 4 + ci, dummy.matrix);
      color.setHSL(0.26 + ((i * 7 + ci * 3) % 10) * 0.008, 0.34, 0.28 + ((i * 5 + ci * 7) % 10) * 0.014);
      oakCrowns.setColorAt(i * 4 + ci, color);
    });
    if (Math.hypot(t.x, t.z) < 86) {
      physics.addCylinder(t.x, t.z, 0.45 * t.scale, 4.5, gy, "tree_trunk", "tree");
    }
  });
  oakCrowns.computeBoundingSphere();

  const blossomCrowns = new THREE.InstancedMesh(leafClusterGeo, blossomMat, blossoms.length * 3);
  blossomCrowns.castShadow = shadowQuality === "high";
  const bOffsets: Array<[number, number, number, number]> = [
    [0, 5.1, 0, 1.05],
    [-1.2, 4.5, 0.6, 0.78],
    [1.15, 4.7, -0.5, 0.82],
  ];
  blossoms.forEach((t, i) => {
    const gy = physics.groundHeightFn!(t.x, t.z);
    dummy.position.set(t.x, gy + 1.85 * t.scale, t.z);
    dummy.scale.set(t.scale * 0.85, t.scale * 0.9, t.scale * 0.85);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.updateMatrix();
    oakTrunks.setMatrixAt(oaks.length + i, dummy.matrix);

    bOffsets.forEach(([ox, oy, oz, os], ci) => {
      dummy.position.set(t.x + ox * t.scale, gy + oy * t.scale, t.z + oz * t.scale);
      dummy.scale.set(t.scale * os * 1.1, t.scale * os * 0.72, t.scale * os);
      dummy.rotation.set(0, i + ci * 1.2, 0);
      dummy.updateMatrix();
      blossomCrowns.setMatrixAt(i * 3 + ci, dummy.matrix);
      color.setHSL(0.95 + ((i + ci) % 3) * 0.014, 0.42, 0.77 + (ci % 2) * 0.04);
      blossomCrowns.setColorAt(i * 3 + ci, color);
    });
    if (Math.hypot(t.x, t.z) < 86) {
      physics.addCylinder(t.x, t.z, 0.4 * t.scale, 4.0, gy, "tree_trunk", "tree");
    }
  });
  oakTrunks.computeBoundingSphere();
  blossomCrowns.computeBoundingSphere();

  // Multi-tier cypress conifers (3 stacked cones per tree)
  const cypressInst = new THREE.InstancedMesh(cypressTierGeo, cypressMat, cypresses.length * 3);
  cypressInst.castShadow = shadowQuality !== "low";
  cypresses.forEach((t, i) => {
    const gy = physics.groundHeightFn!(t.x, t.z);
    [
      [2.6, 1.12],
      [5.0, 0.86],
      [7.3, 0.58],
    ].forEach(([oy, os], ci) => {
      dummy.position.set(t.x, gy + oy * t.scale, t.z);
      dummy.scale.set(t.scale * os, t.scale, t.scale * os);
      dummy.rotation.set(0, i * 0.9 + ci * 0.6, 0);
      dummy.updateMatrix();
      cypressInst.setMatrixAt(i * 3 + ci, dummy.matrix);
    });
    if (Math.hypot(t.x, t.z) < 86) {
      physics.addCylinder(t.x, t.z, 0.48 * t.scale, 6.0, gy, "cypress", "tree");
    }
  });
  cypressInst.computeBoundingSphere();

  group.add(oakTrunks, oakCrowns, blossomCrowns, cypressInst);

  // --- Instanced Swaying Grass Tufts across Lawns ---
  const grassBladeGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.55, 4));
  grassBladeGeo.translate(0, 0.275, 0);
  const grassBladeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c7f49, roughness: 0.9 }));
  windUpdaters.push(attachFoliageWind(grassBladeMat, 0.08, 2.3).update);

  const tuftCount = 260;
  const tufts = new THREE.InstancedMesh(grassBladeGeo, grassBladeMat, tuftCount);
  let placed = 0;
  for (let i = 0; i < tuftCount * 2 && placed < tuftCount; i++) {
    const rx = Math.sin(i * 12.9898) * 43758.5453;
    const rz = Math.sin(i * 78.233) * 43758.5453;
    const fx = (rx - Math.floor(rx) - 0.5) * 108;
    const fz = (rz - Math.floor(rz) - 0.5) * 108;
    // Skip paved paths, plaza, and building footprints
    if (Math.hypot(fx, fz + 12) < WORLD_COORDS.plazaRadius + 2.5) continue;
    if (Math.abs(fx) < 9.5 || Math.abs(fz + 12) < 8.5) continue;
    if (Math.hypot(fx, fz - 14) < 14) continue;
    if (Math.abs(fx) > 44 && Math.abs(fz + 12) < 18) continue;
    const sc = 0.7 + ((i * 13) % 10) * 0.07;
    dummy.position.set(fx, 0, fz);
    dummy.scale.set(sc, sc, sc);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.updateMatrix();
    tufts.setMatrixAt(placed, dummy.matrix);
    color.setHSL(0.25 + (i % 5) * 0.012, 0.32, 0.34 + (i % 4) * 0.03);
    tufts.setColorAt(placed, color);
    placed++;
  }
  tufts.count = placed;
  tufts.computeBoundingSphere();
  group.add(tufts);

  // --- Sculpted Stone Planters with Layered Boxwood & Warm Blossoms ---
  const planterMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b653c, roughness: 0.9 }));
  const flowerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdd7c88, roughness: 0.8 }));
  for (const [px, pz] of [[-12, 11], [12, 11], [-12, 18], [12, 18], [-11, -3.5], [11, -3.5]]) {
    const pBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.75, 0.72, 1.75)), trimStoneMat);
    pBox.position.set(px, 0.36, pz);
    pBox.castShadow = true;
    pBox.receiveShadow = true;
    group.add(pBox);
    const pLip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.94, 0.14, 1.94)), weatheredTrimMat);
    pLip.position.set(px, 0.75, pz);
    group.add(pLip);
    const soil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.1, 1.5)), soilMat);
    soil.position.set(px, 0.74, pz);
    group.add(soil);
    const bush = new THREE.Mesh(trackGeo(new THREE.IcosahedronGeometry(0.72, 1)), planterMat);
    bush.position.set(px, 1.12, pz);
    bush.scale.set(1.05, 0.72, 1.05);
    group.add(bush);
    for (const [fx, fz] of [[-0.3, 0.2], [0.28, -0.25], [0.1, 0.35]]) {
      const fl = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 6, 6)), flowerMat);
      fl.position.set(px + fx, 1.48, pz + fz);
      group.add(fl);
    }
    physics.addBox(px, 0.45, pz, 1.85, 0.9, 1.85, "planter", "prop");
  }

  // --- Floating Sunlit Pollen / Atmosphere Motes (subtle depth cue) ---
  const moteCount = 90;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (Math.sin(i * 19.3) * 0.5) * 92;
    motePositions[i * 3 + 1] = 1.4 + ((i * 7) % 10) * 1.1;
    motePositions[i * 3 + 2] = (Math.cos(i * 31.7) * 0.5) * 92;
  }
  const moteGeo = trackGeo(new THREE.BufferGeometry());
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
  const moteMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xfff3d4,
      size: 0.14,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const motes = new THREE.Points(moteGeo, moteMat);
  group.add(motes);

  return {
    group,
    interactables,
    boardHoloGroup,
    portalVeil,
    update(elapsed: number, _dt: number, boardActive: boolean) {
      waterShaderMat.uniforms.uTime.value = elapsed;
      portalMat.uniforms.uTime.value = elapsed;
      for (const fn of windUpdaters) fn(elapsed);

      for (let i = 0; i < banners.length; i++) {
        banners[i].rotation.y = Math.sin(elapsed * 1.9 + i * 1.2) * 0.15;
      }

      boardHoloGroup.visible = boardActive;
      if (boardActive) {
        boardHoloGroup.position.y = 2.65 + Math.sin(elapsed * 2.0) * 0.05;
        holoRing1.rotation.z = elapsed * 0.18;
      }
      kOrb.rotation.y = elapsed * 1.15;
      kOrb.position.y = 3.36 + Math.sin(elapsed * 2.1) * 0.07;

      motes.position.y = Math.sin(elapsed * 0.35) * 0.25;
      motes.rotation.y = elapsed * 0.012;
    },
    locationAt(x: number, z: number): string {
      if (Math.hypot(x - WORLD_COORDS.museumPortal.x, z - WORLD_COORDS.museumPortal.z) < 8) return "Memory Gallery Gate";
      if (Math.hypot(x - WORLD_COORDS.board.x, z - WORLD_COORDS.board.z) < 6.5) return "Registration Board";
      for (const lm of CAMPUS_LANDMARKS) {
        if (Math.hypot(x - lm.x, z - lm.z) < 22) return `${lm.name} · ${lm.subtitle}`;
      }
      if (Math.hypot(x - WORLD_COORDS.plazaCenter.x, z - WORLD_COORDS.plazaCenter.z) < 20) return "Main Quadrangle Plaza";
      if (z > 8 && Math.abs(x) < 16) return "Arrival Terrace";
      return "UNVI Heritage Campus";
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
