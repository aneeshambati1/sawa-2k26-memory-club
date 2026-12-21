/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Complete new architectural university world:
   - Grand Arrival Promenade & Ceremonial Arch looking straight at Memory Wall
   - Central 28m Curved MEMORY WALL Colonnade (real 3D frames, aspect-preserved media)
   - Seamless Walkable Glass & Sandstone Memory Museum Pavilion
   - Four distinct districts: Benz Circle, HT Line, Novotel, Edupugallu
   - Animated Fountain, Swaying Banners, Instanced Layered Foliage, Lanterns
   - Ambient rigged human NPCs walking & idling along real pathways
   ========================================================================== */

import * as THREE from "three";
import { DISTRICTS, WORLD_POS } from "../constants";
import { GalleryMediaItem, InteractableDef, SystemPanel } from "../types";
import { UnviTextureLibrary } from "../textures";
import { AtmosphereRig, createWaterShaderMaterial } from "../render/Atmosphere";
import { CampusPhysics } from "./Physics";
import { CampusNpcSystem } from "./NpcSystem";

interface MemoryFrameSlot {
  index: number;
  photoMesh: THREE.Mesh;
  frameMesh: THREE.Mesh;
  matteMesh: THREE.Mesh;
  maxW: number;
  maxH: number;
  anchorPos: THREE.Vector3;
  isWall: boolean;
  interactableId: string;
}

interface FlagBanner {
  mesh: THREE.Mesh;
  basePositions: Float32Array;
  phase: number;
}

interface FountainJet {
  mesh: THREE.Mesh;
  angle: number;
  phase: number;
}

export class CampusWorld {
  public readonly group = new THREE.Group();
  public readonly physics = new CampusPhysics();
  public readonly npcs = new CampusNpcSystem();
  public readonly interactables: InteractableDef[] = [];
  public readonly frameMeshesForRaycast: THREE.Mesh[] = [];

  private textures: UnviTextureLibrary;
  private atmosphere: AtmosphereRig;
  private sunDir: THREE.Vector3;
  private frameSlots: MemoryFrameSlot[] = [];
  private flags: FlagBanner[] = [];
  private jets: FountainJet[] = [];
  private mediaTextures: THREE.Texture[] = [];
  private galleryMediaRevision = 0;
  private disposables: Array<{ dispose(): void }> = [];
  private textureLoader = new THREE.TextureLoader();
  private boardNotebookGroup: THREE.Group | null = null;

  constructor(textures: UnviTextureLibrary, atmosphere: AtmosphereRig, sunDir: THREE.Vector3) {
    this.textures = textures;
    this.atmosphere = atmosphere;
    this.sunDir = sunDir;
    this.textureLoader.setCrossOrigin("anonymous");
  }

  private track<T extends { dispose(): void }>(obj: T): T {
    this.disposables.push(obj);
    return obj;
  }

  build(): void {
    /* ---------- Shared architectural PBR materials ---------- */
    const travSet = this.textures.makeTravertine(3, 2);
    const terraSet = this.textures.makeTerracotta(3, 2);
    const stoneSet = this.textures.makeCourtyardStone(16, 16);
    const grassSet = this.textures.makeMeadowGrass(52, 52);
    const marbleSet = this.textures.makeMuseumMarble(6, 6);
    const woodSet = this.textures.makeWalnutWood(2, 1);
    const roadSet = this.textures.makePromenadeSlate(1, 18);
    const glassTex = this.textures.makeGlassWindowGrid();
    glassTex.repeat.set(2, 1);

    const matGrass = this.track(new THREE.MeshStandardMaterial({
      map: grassSet.map, normalMap: grassSet.normalMap, roughnessMap: grassSet.roughnessMap,
      roughness: 0.94, metalness: 0.0, envMapIntensity: 0.35,
    }));
    const matCourtyard = this.track(new THREE.MeshStandardMaterial({
      map: stoneSet.map, normalMap: stoneSet.normalMap, roughnessMap: stoneSet.roughnessMap,
      roughness: 0.82, metalness: 0.02, envMapIntensity: 0.4,
    }));
    const matTrav = this.track(new THREE.MeshStandardMaterial({
      map: travSet.map, normalMap: travSet.normalMap, roughnessMap: travSet.roughnessMap,
      roughness: 0.72, metalness: 0.03, envMapIntensity: 0.48,
    }));
    const matTerra = this.track(new THREE.MeshStandardMaterial({
      map: terraSet.map, normalMap: terraSet.normalMap, roughnessMap: terraSet.roughnessMap,
      roughness: 0.84, metalness: 0.02, envMapIntensity: 0.4,
    }));
    const matMarble = this.track(new THREE.MeshStandardMaterial({
      map: marbleSet.map, normalMap: marbleSet.normalMap, roughnessMap: marbleSet.roughnessMap,
      roughness: 0.24, metalness: 0.06, envMapIntensity: 0.75,
    }));
    const matWood = this.track(new THREE.MeshStandardMaterial({
      map: woodSet.map, normalMap: woodSet.normalMap, roughnessMap: woodSet.roughnessMap,
      roughness: 0.65, metalness: 0.04,
    }));
    const matRoad = this.track(new THREE.MeshStandardMaterial({
      map: roadSet.map, normalMap: roadSet.normalMap, roughnessMap: roadSet.roughnessMap,
      roughness: 0.88, metalness: 0.04,
    }));
    const matBurgundy = this.track(new THREE.MeshStandardMaterial({
      color: "#521d2a", roughness: 0.62, metalness: 0.08,
    }));
    const matChampagne = this.track(new THREE.MeshStandardMaterial({
      color: "#d1b27e", roughness: 0.3, metalness: 0.85, envMapIntensity: 1.0,
    }));
    const matBronze = this.track(new THREE.MeshStandardMaterial({
      color: "#432f28", roughness: 0.36, metalness: 0.78, envMapIntensity: 0.9,
    }));
    const matSlate = this.track(new THREE.MeshStandardMaterial({
      color: "#3d3336", roughness: 0.68, metalness: 0.14,
    }));
    const matGlass = this.track(new THREE.MeshPhysicalMaterial({
      map: glassTex,
      color: "#b8c7d4",
      roughness: 0.1,
      metalness: 0.12,
      transmission: 0,
      transparent: true,
      opacity: 0.82,
      clearcoat: 0.9,
      envMapIntensity: 1.1,
    }));
    const matRoseFoliage = this.track(new THREE.MeshStandardMaterial({
      color: "#b96d7e", roughness: 0.82,
    }));
    const matIvoryPlaster = this.track(new THREE.MeshStandardMaterial({
      color: "#f0e6d8", roughness: 0.82, metalness: 0.01,
    }));
    const matWarmGlow = this.track(new THREE.MeshStandardMaterial({
      color: "#ffe7c2", emissive: "#ffcb82", emissiveIntensity: 1.55, roughness: 0.2,
    }));

    const mats = {
      matGrass, matCourtyard, matTrav, matTerra, matMarble, matWood,
      matRoad, matBurgundy, matChampagne, matBronze, matSlate, matGlass,
      matRoseFoliage, matIvoryPlaster, matWarmGlow,
    };

    /* ---------- 1. Continuous Ground & Ceremonial Stone Network ---------- */
    const ground = new THREE.Mesh(this.track(new THREE.PlaneGeometry(360, 360)), matGrass);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.group.add(ground);

    // Central circular heritage courtyard plaza around Memory Wall & Fountain
    const mainPlaza = new THREE.Mesh(this.track(new THREE.CylinderGeometry(24, 24.4, 0.08, 64)), matCourtyard);
    mainPlaza.position.set(0, -0.02, 10);
    mainPlaza.receiveShadow = true;
    this.group.add(mainPlaza);

    // North-south grand Arrival Promenade leading straight to Memory Wall
    const prom = new THREE.Mesh(this.track(new THREE.BoxGeometry(11.6, 0.08, 56)), matRoad);
    prom.position.set(0, -0.01, 22);
    prom.receiveShadow = true;
    this.group.add(prom);
    // Ivory kerb trims
    for (const side of [-1, 1]) {
      const kerb = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.45, 0.14, 56)), matTrav);
      kerb.position.set(side * 6.0, 0.03, 22);
      kerb.receiveShadow = true;
      this.group.add(kerb);
    }

    // East-west boulevard linking Benz Circle <-> Memory Wall <-> HT Line
    const ewRoad = new THREE.Mesh(this.track(new THREE.BoxGeometry(98, 0.07, 7.6)), matRoad);
    ewRoad.position.set(0, -0.015, 2);
    ewRoad.receiveShadow = true;
    this.group.add(ewRoad);

    // Diagonal avenues to Novotel & Edupugallu
    this.addPathway(-17, -19, 34, 6.2, Math.PI * 0.25, matCourtyard);
    this.addPathway(17, -19, 34, 6.2, -Math.PI * 0.25, matCourtyard);
    this.addPathway(-36, -18, 36, 5.4, Math.PI * 0.06, matCourtyard);
    this.addPathway(36, -18, 36, 5.4, -Math.PI * 0.06, matCourtyard);

    // District circular stone plazas
    for (const d of DISTRICTS) {
      if (d.id === "arrival_plaza" || d.id === "memory_wall" || d.id === "memory_museum") continue;
      const dp = new THREE.Mesh(this.track(new THREE.CylinderGeometry(14.5, 14.9, 0.09, 40)), matCourtyard);
      dp.position.set(d.center.x, -0.015, d.center.z);
      dp.receiveShadow = true;
      this.group.add(dp);
      const ring = new THREE.Mesh(this.track(new THREE.RingGeometry(13.6, 14.3, 40)), matChampagne);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(d.center.x, 0.035, d.center.z);
      this.group.add(ring);
    }

    /* ---------- 2. Ceremonial Arrival Arch (behind player spawn) ---------- */
    this.buildArrivalArch(mats);

    /* ---------- 3. Tiered Reflecting Fountain (center of arrival promenade) ---------- */
    this.buildReflectingFountain(mats);

    /* ---------- 4. Registration Board & Add Memory Kiosk ---------- */
    this.buildRegistrationKiosk(WORLD_POS.registrationBoard.x, WORLD_POS.registrationBoard.z, mats);
    this.buildAddMemoryKiosk(WORLD_POS.addMemoryKiosk.x, WORLD_POS.addMemoryKiosk.z, mats);

    /* ---------- 5. THE GRAND MEMORY WALL (Major Central Landmark!) ---------- */
    this.buildMemoryWall(mats);

    /* ---------- 6. Seamless Walkable Memory Museum Pavilion ---------- */
    this.buildMemoryMuseum(mats);

    /* ---------- 7. Four Recognizable Campus Districts ---------- */
    this.buildBenzCircle(mats);
    this.buildHTLine(mats);
    this.buildNovotel(mats);
    this.buildEdupugallu(mats);

    /* ---------- 8. Swaying Banners, Heritage Lanterns, Benches & Planters ---------- */
    this.buildBannersAndLanterns(mats);

    /* ---------- 9. Instanced Layered Campus Trees & Horizon Perimeter ---------- */
    this.buildInstancedFoliage();
  }

  private addPathway(cx: number, cz: number, len: number, width: number, rotY: number, mat: THREE.Material): void {
    const p = new THREE.Mesh(this.track(new THREE.BoxGeometry(width, 0.06, len)), mat);
    p.position.set(cx, -0.018, cz);
    p.rotation.y = rotY;
    p.receiveShadow = true;
    this.group.add(p);
  }

  private buildArrivalArch(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const g = new THREE.Group();
    g.position.set(WORLD_POS.arrivalArch.x, 0, WORLD_POS.arrivalArch.z);

    // Twin classical stone piers with bronze caps
    for (const side of [-1, 1]) {
      const pier = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.2, 7.2, 2.2)), mats.matTrav);
      pier.position.set(side * 6.8, 3.6, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      g.add(pier);

      const base = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.7, 0.9, 2.7)), mats.matBurgundy);
      base.position.set(side * 6.8, 0.45, 0);
      g.add(base);

      const cap = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.6, 0.45, 2.6)), mats.matChampagne);
      cap.position.set(side * 6.8, 7.35, 0);
      g.add(cap);

      this.physics.addBox(side * 6.8, WORLD_POS.arrivalArch.z, 2.6, 2.6, 8, "arch_pier");
    }

    // Lintel & frieze sign
    const beam = new THREE.Mesh(this.track(new THREE.BoxGeometry(16.8, 1.8, 2.1)), mats.matTrav);
    beam.position.set(0, 8.2, 0);
    beam.castShadow = true;
    g.add(beam);
    const cornice = new THREE.Mesh(this.track(new THREE.BoxGeometry(17.6, 0.36, 2.6)), mats.matChampagne);
    cornice.position.set(0, 9.2, 0);
    g.add(cornice);

    const signTex = this.textures.makeSignTexture("UNVI 2K26", "The Memory Club · Four Campuses", "burgundy");
    const signMat = this.track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }));
    for (const dir of [-1, 1]) {
      const plaque = new THREE.Mesh(this.track(new THREE.PlaneGeometry(11.6, 1.45)), signMat);
      plaque.position.set(0, 8.2, dir * 1.07);
      if (dir < 0) plaque.rotation.y = Math.PI;
      g.add(plaque);
    }

    this.group.add(g);
  }

  private buildReflectingFountain(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const g = new THREE.Group();
    const { x, z } = WORLD_POS.fountain;
    g.position.set(x, 0, z);

    // Outer carved stone basin
    const rim = new THREE.Mesh(this.track(new THREE.CylinderGeometry(4.1, 4.35, 0.65, 36)), mats.matTrav);
    rim.position.y = 0.325;
    rim.castShadow = true;
    rim.receiveShadow = true;
    g.add(rim);

    const trim = new THREE.Mesh(this.track(new THREE.TorusGeometry(4.1, 0.11, 10, 48)), mats.matChampagne);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.66;
    g.add(trim);

    // Animated Fresnel shader water surface
    const waterMat = createWaterShaderMaterial(this.sunDir, this.atmosphere);
    const water = new THREE.Mesh(this.track(new THREE.CircleGeometry(3.82, 42)), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.56;
    g.add(water);

    // Center bronze tiered sculpture
    const col = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.42, 0.68, 2.2, 20)), mats.matBronze);
    col.position.y = 1.4;
    col.castShadow = true;
    g.add(col);
    const bowl = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.55, 0.55, 0.45, 24)), mats.matTrav);
    bowl.position.y = 2.45;
    bowl.castShadow = true;
    g.add(bowl);
    const finial = new THREE.Mesh(this.track(new THREE.OctahedronGeometry(0.42, 1)), mats.matChampagne);
    finial.position.y = 3.25;
    g.add(finial);

    // Animated rising/falling water arc jets
    const jetMat = this.track(new THREE.MeshBasicMaterial({
      color: "#edf6fa", transparent: true, opacity: 0.62, depthWrite: false,
    }));
    const jetGeo = this.track(new THREE.SphereGeometry(0.08, 8, 8));
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(jetGeo, jetMat);
      g.add(m);
      this.jets.push({ mesh: m, angle: (i / 16) * Math.PI * 2, phase: (i % 4) * 0.25 });
    }

    this.physics.addCyl(x, z, 4.35, 3, "fountain");
    this.group.add(g);
  }

  private buildRegistrationKiosk(x: number, z: number, mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = Math.PI * 0.22;

    const plinth = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.4, 0.4, 1.3)), mats.matBurgundy);
    plinth.position.y = 0.2;
    plinth.castShadow = true;
    g.add(plinth);

    const frame = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.1, 2.7, 0.36)), mats.matBronze);
    frame.position.y = 1.75;
    frame.castShadow = true;
    g.add(frame);

    const border = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.26, 2.86, 0.22)), mats.matChampagne);
    border.position.y = 1.75;
    g.add(border);

    const signTex = this.textures.makeSignTexture("REGISTRY", "Student & Staff IDs · Sign In", "ivory");
    const face = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(3.86, 2.38)),
      this.track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42 })),
    );
    face.position.set(0, 1.75, 0.19);
    g.add(face);

    const cap = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.6, 0.26, 1.0)), mats.matTrav);
    cap.position.y = 3.22;
    g.add(cap);

    // Subtle warm uplight bar
    const lamp = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.2, 0.08, 0.12)), mats.matWarmGlow);
    lamp.position.set(0, 3.07, 0.35);
    g.add(lamp);

    // Brass desk shelf & 3D physical Registry Notebook + Pen resting on the board!
    const shelf = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.4, 0.08, 0.56)), mats.matWood);
    shelf.position.set(0, 1.08, 0.44);
    shelf.rotation.x = 0.24;
    shelf.castShadow = true;
    g.add(shelf);

    const boardNb = new THREE.Group();
    boardNb.position.set(0, 1.15, 0.45);
    boardNb.rotation.set(0.24, 0.14, 0);
    const nbCover = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.42, 0.045, 0.54)),
      this.track(new THREE.MeshStandardMaterial({ color: "#6d2536", roughness: 0.65, metalness: 0.08 })),
    );
    nbCover.castShadow = true;
    const nbPages = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(0.39, 0.036, 0.50)),
      this.track(new THREE.MeshStandardMaterial({ color: "#f6efe4", roughness: 0.85 })),
    );
    nbPages.position.set(0.01, 0.01, 0);
    const nbSpine = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.028, 0.028, 0.545, 10)),
      mats.matChampagne,
    );
    nbSpine.rotation.x = Math.PI / 2;
    nbSpine.position.set(-0.20, 0, 0);
    const nbPen = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.011, 0.008, 0.34, 8)),
      mats.matChampagne,
    );
    nbPen.rotation.set(Math.PI / 2, 0, -0.3);
    nbPen.position.set(0.28, 0.022, 0.04);
    boardNb.add(nbCover, nbPages, nbSpine, nbPen);
    g.add(boardNb);
    this.boardNotebookGroup = boardNb;

    this.physics.addBox(x, z, 3.2, 2.2, 3.6, "reg_kiosk");
    this.interactables.push({
      id: "registration_board",
      kind: "registration_board",
      label: "Registration Notebook",
      actionText: "Open Notebook",
      openNoun: "Notebook",
      subtitle: "Student & Staff Registration · Sign In",
      owningPanel: SystemPanel.Registration,
      position: { x, y: 1.8, z },
      facingYaw: Math.atan2(0, 1) - Math.PI * 0.22,
      radius: 5.4,
    });
    this.group.add(g);
  }

  private buildAddMemoryKiosk(x: number, z: number, mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = -Math.PI * 0.22;

    const plinth = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.4, 0.4, 1.3)), mats.matBurgundy);
    plinth.position.y = 0.2;
    plinth.castShadow = true;
    g.add(plinth);

    const frame = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.1, 2.7, 0.36)), mats.matBronze);
    frame.position.y = 1.75;
    frame.castShadow = true;
    g.add(frame);

    const border = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.26, 2.86, 0.22)), mats.matChampagne);
    border.position.y = 1.75;
    g.add(border);

    const signTex = this.textures.makeSignTexture("ADD MEMORY", "Share Photos & Videos", "burgundy");
    const face = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(3.86, 2.38)),
      this.track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.42 })),
    );
    face.position.set(0, 1.75, 0.19);
    g.add(face);

    const cap = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.6, 0.26, 1.0)), mats.matTrav);
    cap.position.y = 3.22;
    g.add(cap);

    const lamp = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.2, 0.08, 0.12)), mats.matWarmGlow);
    lamp.position.set(0, 3.07, 0.35);
    g.add(lamp);

    this.physics.addBox(x, z, 3.2, 2.2, 3.6, "add_kiosk");
    this.interactables.push({
      id: "add_memory_kiosk",
      kind: "add_memory_kiosk",
      label: "Add Memory",
      actionText: "Add Memory",
      openNoun: "Add Memory",
      subtitle: "Take photo/video or choose from gallery",
      owningPanel: SystemPanel.AddMemory,
      position: { x, y: 1.8, z },
      radius: 5.4,
    });
    this.group.add(g);
  }

  /* ================== GRAND CENTRAL MEMORY WALL LANDMARK ================== */
  private buildMemoryWall(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const g = new THREE.Group();
    g.position.set(0, 0, 0);

    // Raised stepped travertine podium (walkable! player climbs slightly for monumental feel)
    const step1 = new THREE.Mesh(this.track(new THREE.BoxGeometry(31, 0.24, 9.2)), mats.matTrav);
    step1.position.set(0, 0.12, 0);
    step1.receiveShadow = true;
    g.add(step1);
    this.physics.addZone(-15.5, 15.5, -4.6, 4.6, 0.24, "stone");

    // Two grand curved wing walls framing the dramatic central portal arch into the Memory Museum!
    for (const side of [-1, 1]) {
      const wing = new THREE.Group();
      wing.position.set(side * 9.0, 0.24, 0.2);
      wing.rotation.y = -side * 0.14; // gently cradles the viewer facing north!

      // Main travertine backing wall
      const wall = new THREE.Mesh(this.track(new THREE.BoxGeometry(10.8, 6.2, 1.4)), mats.matTrav);
      wall.position.y = 3.1;
      wall.castShadow = true;
      wall.receiveShadow = true;
      wing.add(wall);

      // Deep burgundy recessed gallery velvet band
      const band = new THREE.Mesh(this.track(new THREE.BoxGeometry(10.2, 4.1, 0.16)), mats.matBurgundy);
      band.position.set(0, 3.05, 0.72);
      band.receiveShadow = true;
      wing.add(band);

      // Champagne bronze cornice & base plinth
      const plinth = new THREE.Mesh(this.track(new THREE.BoxGeometry(11.1, 0.65, 1.7)), mats.matSlate);
      plinth.position.y = 0.325;
      wing.add(plinth);
      const topTrim = new THREE.Mesh(this.track(new THREE.BoxGeometry(11.2, 0.36, 1.85)), mats.matChampagne);
      topTrim.position.y = 6.32;
      wing.add(topTrim);

      // Architectural pilasters + warm uplight sconces
      for (const px of [-5.2, 0, 5.2]) {
        const pil = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.62, 6.2, 1.62)), mats.matIvoryPlaster);
        pil.position.set(px, 3.1, 0.05);
        pil.castShadow = true;
        wing.add(pil);

        const sconce = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.28, 0.18, 0.2)), mats.matWarmGlow);
        sconce.position.set(px, 5.35, 0.88);
        wing.add(sconce);
      }

      // 6 Real 3D Bevelled Bronze Memory Frames per wing (12 total on main Memory Wall!)
      const localFrames = [
        { lx: -3.2, ly: 3.9, w: 2.35, h: 1.68 }, // landscape
        { lx: -0.9, ly: 3.9, w: 1.55, h: 1.9 },  // portrait
        { lx: 1.65, ly: 3.9, w: 2.25, h: 1.62 }, // landscape
        { lx: 3.95, ly: 3.9, w: 1.48, h: 1.48 }, // square
        { lx: -2.4, ly: 1.78, w: 2.15, h: 1.55 },
        { lx: 2.4, ly: 1.78, w: 2.25, h: 1.6 },
      ];

      localFrames.forEach((lf, i) => {
        const globalIdx = (side < 0 ? 0 : 6) + i;
        this.createMemoryFrame(wing, globalIdx, lf.lx, lf.ly, 0.82, lf.w, lf.h, true, mats);
      });

      g.add(wing);

      // Wing collision boxes matching world position
      this.physics.addBox(side * 9.0, 0.2, 10.6, 2.1, 7, "memory_wall_wing");
    }

    // Central Monumental Arch Bridge spanning above the walkthrough portal
    const leftArchPier = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.5, 6.8, 2.2)), mats.matTrav);
    leftArchPier.position.set(-3.4, 3.64, 0.1);
    leftArchPier.castShadow = true;
    g.add(leftArchPier);
    const rightArchPier = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.5, 6.8, 2.2)), mats.matTrav);
    rightArchPier.position.set(3.4, 3.64, 0.1);
    rightArchPier.castShadow = true;
    g.add(rightArchPier);
    this.physics.addBox(-3.4, 0.1, 1.5, 2.2, 7.2, "mw_pier_l");
    this.physics.addBox(3.4, 0.1, 1.5, 2.2, 7.2, "mw_pier_r");

    // Grand crowned header fascia carrying illuminated "MEMORY WALL" title
    const header = new THREE.Mesh(this.track(new THREE.BoxGeometry(14.6, 2.35, 2.35)), mats.matBurgundy);
    header.position.set(0, 7.45, 0.1);
    header.castShadow = true;
    g.add(header);
    const headerTrim = new THREE.Mesh(this.track(new THREE.BoxGeometry(15.4, 0.34, 2.7)), mats.matChampagne);
    headerTrim.position.set(0, 8.75, 0.1);
    g.add(headerTrim);

    const signTex = this.textures.makeSignTexture("MEMORY WALL", "UNVI 2K26 · Shared Campus Archive", "burgundy");
    const signMat = this.track(new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: "#ffe4cc",
      emissiveIntensity: 0.38,
      roughness: 0.35,
    }));
    for (const dir of [-1, 1]) {
      const sign = new THREE.Mesh(this.track(new THREE.PlaneGeometry(13.2, 1.98)), signMat);
      sign.position.set(0, 7.45, 0.1 + dir * 1.2);
      if (dir < 0) sign.rotation.y = Math.PI;
      g.add(sign);
    }

    // Subtle glowing light strip crowning the walkthrough portal
    const portalLight = new THREE.Mesh(this.track(new THREE.BoxGeometry(5.3, 0.1, 0.18)), mats.matWarmGlow);
    portalLight.position.set(0, 6.22, 1.15);
    g.add(portalLight);

    // Subtle warm point light illuminating the Memory Wall centerpiece (1 light, high visual impact)
    const wallLight = new THREE.PointLight("#ffd6b2", 2.2, 24, 1.4);
    wallLight.position.set(0, 5.8, 5.5);
    g.add(wallLight);

    // Central Memory Wall Archive lectern (opens the paginated full Memory Wall browser!)
    const wallLectern = new THREE.Group();
    wallLectern.position.set(0, 0.24, 3.2);
    const lPed = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.1, 1.05, 0.6)), mats.matBurgundy);
    lPed.position.y = 0.525;
    lPed.castShadow = true;
    const lTop = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.3, 0.12, 0.78)), mats.matChampagne);
    lTop.position.set(0, 1.08, 0.04);
    lTop.rotation.x = 0.28;
    const lFace = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(1.16, 0.64)),
      this.track(new THREE.MeshStandardMaterial({
        map: this.textures.makeSignTexture("MEMORY WALL", "Browse & Add Memories", "ivory"),
        roughness: 0.4,
      })),
    );
    lFace.position.set(0, 1.15, 0.04);
    lFace.rotation.x = -Math.PI / 2 + 0.28;
    wallLectern.add(lPed, lTop, lFace);
    g.add(wallLectern);
    this.physics.addBox(0, 3.2, 1.3, 0.85, 1.4, "mw_lectern");
    this.interactables.push({
      id: "memory_wall_browser",
      kind: "memory_wall_plaque",
      label: "Memory Wall",
      actionText: "Open Memory Wall",
      openNoun: "Memory Wall",
      subtitle: "Browse photos & videos or add yours",
      owningPanel: SystemPanel.MemoryWall,
      position: { x: 0, y: 1.2, z: 3.2 },
      radius: 4.1,
    });

    this.group.add(g);
  }

  private createMemoryFrame(
    parent: THREE.Object3D,
    slotIndex: number,
    lx: number,
    ly: number,
    lz: number,
    maxW: number,
    maxH: number,
    isWall: boolean,
    mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>,
  ): void {
    const fg = new THREE.Group();
    fg.position.set(lx, ly, lz);

    const frameMesh = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(maxW + 0.24, maxH + 0.24, 0.14)),
      mats.matChampagne,
    );
    frameMesh.castShadow = true;
    fg.add(frameMesh);

    const matteMesh = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(maxW + 0.08, maxH + 0.08, 0.16)),
      mats.matIvoryPlaster,
    );
    fg.add(matteMesh);

    const defaultTex = this.textures.makeMemoryPlaqueTexture(
      slotIndex,
      `MEMORY #${String(slotIndex + 1).padStart(2, "0")}`,
      isWall ? "GRAND MEMORY WALL" : "MUSEUM ARCHIVE",
    );
    const photoMat = this.track(new THREE.MeshBasicMaterial({
      map: defaultTex,
      color: 0xffffff,
      toneMapped: false,
    }));
    const photoMesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(maxW - 0.04, maxH - 0.04)), photoMat);
    photoMesh.position.z = 0.092;
    fg.add(photoMesh);

    parent.add(fg);
    parent.updateMatrixWorld(true);
    const worldPos = new THREE.Vector3();
    fg.getWorldPosition(worldPos);

    const id = isWall ? `mw_frame_${slotIndex}` : `mus_frame_${slotIndex}`;
    photoMesh.userData = { interactableId: id, exhibitIndex: slotIndex };
    this.frameMeshesForRaycast.push(photoMesh);

    this.frameSlots.push({
      index: slotIndex,
      photoMesh,
      frameMesh,
      matteMesh,
      maxW: maxW - 0.04,
      maxH: maxH - 0.04,
      anchorPos: worldPos,
      isWall,
      interactableId: id,
    });

    this.interactables.push({
      id,
      kind: isWall ? "memory_wall_frame" : "museum_exhibit",
      label: isWall ? `Memory Frame #${slotIndex + 1}` : `Museum Exhibit #${slotIndex - 11}`,
      actionText: "Inspect Memory",
      openNoun: "Memory",
      subtitle: "View full memory, likes & attribution",
      owningPanel: SystemPanel.MemoryDetail,
      position: { x: worldPos.x, y: worldPos.y, z: worldPos.z },
      radius: 4.2,
      exhibitIndex: slotIndex,
    });
  }

  /* ================== SEAMLESS WALKABLE MEMORY MUSEUM PAVILION ================== */
  private buildMemoryMuseum(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const g = new THREE.Group();
    const mz = WORLD_POS.museumCenter.z;
    g.position.set(0, 0, mz);

    // Polished marble floor slab (slightly raised interior step)
    const floor = new THREE.Mesh(this.track(new THREE.BoxGeometry(26, 0.22, 22)), mats.matMarble);
    floor.position.y = 0.11;
    floor.receiveShadow = true;
    g.add(floor);
    this.physics.addZone(-13, 13, mz - 11, mz + 11, 0.22, "marble");

    // Central approach is a continuous, walkable transition from the Memory Wall
    // podium down to the promenade, then up into the museum's raised marble floor.
    // The meshes and physics ramps use the same world-space endpoints.
    const approachWalk = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(5.2, 0.08, 8.4)),
      mats.matCourtyard,
    );
    approachWalk.position.set(0, -0.028, 18.2);
    approachWalk.receiveShadow = true;
    approachWalk.castShadow = true;
    g.add(approachWalk);
    this.physics.addZone(-2.6, 2.6, -16.0, -7.6, 0.012, "stone");

    const wallRampAngle = Math.atan2(0.24, 3.05);
    const wallRamp = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(5.2, 0.24, 3.05)),
      mats.matCourtyard,
    );
    wallRamp.position.set(0, 0.12, 23.9);
    wallRamp.rotation.x = -wallRampAngle;
    wallRamp.receiveShadow = true;
    wallRamp.castShadow = true;
    g.add(wallRamp);
    this.physics.addRamp(-2.6, 2.6, -7.625, -4.575, 0, 0.24, "stone");

    const museumRampAngle = Math.atan2(0.22, 3.05);
    const museumRamp = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(5.2, 0.22, 3.05)),
      mats.matMarble,
    );
    museumRamp.position.set(0, 0.11, 12.5);
    museumRamp.rotation.x = museumRampAngle;
    museumRamp.receiveShadow = true;
    museumRamp.castShadow = true;
    g.add(museumRamp);
    this.physics.addRamp(-2.6, 2.6, -19.025, -15.975, 0.22, 0, "marble");

    // Colonnaded side walls with tall glass windows & interior gallery dividers
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.9, 7.6, 22)), mats.matIvoryPlaster);
      wall.position.set(side * 12.6, 3.8, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);
      this.physics.addBox(side * 12.6, mz, 1.1, 22, 8, "museum_side");

      // Burgundy lower wainscot band
      const wain = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.05, 1.1, 22)), mats.matBurgundy);
      wain.position.set(side * 12.5, 0.77, 0);
      g.add(wain);

      // Hang 4 interior museum exhibit frames on each side wall (slots 12..19!)
      for (let i = 0; i < 4; i++) {
        const sub = new THREE.Group();
        sub.position.set(side * 12.05, 3.1, -6.6 + i * 4.4);
        sub.rotation.y = -side * Math.PI / 2;
        g.add(sub);
        const slotIdx = 12 + (side < 0 ? i : i + 4);
        this.createMemoryFrame(sub, slotIdx, 0, 0, 0, 2.8, 2.0, false, mats);
      }
    }

    // Back grand wall behind museum exhibits
    const backWall = new THREE.Mesh(this.track(new THREE.BoxGeometry(26, 8.2, 1.1)), mats.matTrav);
    backWall.position.set(0, 4.1, -10.8);
    backWall.castShadow = true;
    g.add(backWall);
    this.physics.addBox(0, mz - 10.8, 26, 1.3, 8.4, "museum_back");

    const musSign = this.textures.makeSignTexture("MEMORY MUSEUM", "Curated Portraits · Fest Archive", "ivory");
    const musPlaque = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(10.5, 2.2)),
      this.track(new THREE.MeshStandardMaterial({ map: musSign, roughness: 0.35 })),
    );
    musPlaque.position.set(0, 5.4, -10.2);
    g.add(musPlaque);

    // Overhead skylight glass truss ceiling letting golden light stream onto the marble floor
    for (let z = -9; z <= 9; z += 4.5) {
      const truss = new THREE.Mesh(this.track(new THREE.BoxGeometry(25.6, 0.48, 0.52)), mats.matBronze);
      truss.position.set(0, 7.65, z);
      g.add(truss);
    }
    const roofGlass = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(25.2, 21.2)),
      this.track(new THREE.MeshPhysicalMaterial({
        color: "#f2e7dc", transparent: true, opacity: 0.24, roughness: 0.1, depthWrite: false,
      })),
    );
    roofGlass.rotation.x = Math.PI / 2;
    roofGlass.position.y = 7.9;
    g.add(roofGlass);

    // Central velvet-and-champagne bench pedestal inside the museum
    const benchBase = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.4, 0.5, 1.5)), mats.matWood);
    benchBase.position.set(0, 0.47, 0);
    benchBase.castShadow = true;
    g.add(benchBase);
    const cushion = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.2, 0.16, 1.3)), mats.matBurgundy);
    cushion.position.set(0, 0.78, 0);
    g.add(cushion);
    this.physics.addBox(0, mz, 4.4, 1.5, 1.2, "museum_bench");

    // Soft interior warm light
    const musLight = new THREE.PointLight("#ffe4c4", 1.8, 30, 1.2);
    musLight.position.set(0, 6.2, 0);
    g.add(musLight);

    this.group.add(g);
  }

  /* ================== DISTRICT 1: BENZ CIRCLE (West Academic Rotunda) ================== */
  private buildBenzCircle(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const cx = -42, cz = 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Elevated circular limestone rotunda drum
    const podium = new THREE.Mesh(this.track(new THREE.CylinderGeometry(9.6, 10.2, 0.7, 36)), mats.matTrav);
    podium.position.y = 0.35;
    podium.receiveShadow = true;
    g.add(podium);

    const drum = new THREE.Mesh(this.track(new THREE.CylinderGeometry(6.8, 7.2, 7.8, 32)), mats.matIvoryPlaster);
    drum.position.y = 4.55;
    drum.castShadow = true;
    drum.receiveShadow = true;
    g.add(drum);

    // Tall curved glass windows belt
    const glassBelt = new THREE.Mesh(this.track(new THREE.CylinderGeometry(6.95, 6.95, 3.6, 32)), mats.matGlass);
    glassBelt.position.y = 4.6;
    g.add(glassBelt);

    // Domed burgundy-copper cupola + champagne spire
    const dome = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(6.8, 32, 18, 0, Math.PI * 2, 0, Math.PI / 2)),
      mats.matBurgundy,
    );
    dome.position.y = 8.4;
    dome.castShadow = true;
    g.add(dome);
    const spire = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.12, 0.42, 4.2, 12)), mats.matChampagne);
    spire.position.y = 16.4;
    g.add(spire);

    // Outer classical columns ring
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const col = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.38, 0.44, 7.6, 12)), mats.matTrav);
      col.position.set(Math.cos(a) * 8.6, 4.5, Math.sin(a) * 8.6);
      col.castShadow = true;
      g.add(col);
    }

    this.physics.addCyl(cx, cz, 9.6, 14, "benz_rotunda");
    this.buildDistrictPylon(cx + 12.2, cz + 6.5, "BENZ CIRCLE", "Academic Rotunda", "benz_circle", mats);
    this.group.add(g);
  }

  /* ================== DISTRICT 2: HT LINE (East Innovation Terrace) ================== */
  private buildHTLine(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const cx = 42, cz = 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);

    // Stepped terracotta & glass Innovation Pavilion
    const base = new THREE.Mesh(this.track(new THREE.BoxGeometry(16, 7.4, 12)), mats.matTerra);
    base.position.y = 3.7;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const glassWing = new THREE.Mesh(this.track(new THREE.BoxGeometry(11.5, 4.4, 12.3)), mats.matGlass);
    glassWing.position.set(-1.0, 4.2, 0);
    g.add(glassWing);

    // Cantilevered espresso timber roof canopy
    const canopy = new THREE.Mesh(this.track(new THREE.BoxGeometry(21, 0.65, 16)), mats.matWood);
    canopy.position.set(-1.6, 7.8, 0);
    canopy.castShadow = true;
    g.add(canopy);
    const goldEdge = new THREE.Mesh(this.track(new THREE.BoxGeometry(21.2, 0.16, 16.2)), mats.matChampagne);
    goldEdge.position.set(-1.6, 8.18, 0);
    g.add(goldEdge);

    // Timber pergola beams projecting west toward the courtyard
    for (let i = -3; i <= 3; i++) {
      const beam = new THREE.Mesh(this.track(new THREE.BoxGeometry(6.8, 0.28, 0.28)), mats.matWood);
      beam.position.set(-10.2, 4.4, i * 1.45);
      beam.castShadow = true;
      g.add(beam);
    }
    for (const pz of [-4.2, 4.2]) {
      const post = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.4, 4.4, 0.4)), mats.matBronze);
      post.position.set(-13.2, 2.2, pz);
      g.add(post);
      this.physics.addBox(cx - 13.2, cz + pz, 0.7, 0.7, 5, "ht_post");
    }

    this.physics.addBox(cx, cz, 16.4, 12.4, 9, "ht_pavilion");
    this.buildDistrictPylon(cx - 12.2, cz + 7.2, "HT LINE", "Innovation Terrace", "ht_line", mats);
    this.group.add(g);
  }

  /* ================== DISTRICT 3: NOVOTEL (NW Heritage Auditorium & Rose Pond) ================== */
  private buildNovotel(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const cx = -34, cz = -38;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = Math.PI * 0.18;

    const hall = new THREE.Mesh(this.track(new THREE.BoxGeometry(19, 9.2, 12)), mats.matTrav);
    hall.position.y = 4.6;
    hall.castShadow = true;
    hall.receiveShadow = true;
    g.add(hall);

    // Classical front colonnade portico & pitched pediment
    for (let i = -3; i <= 3; i++) {
      const col = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.4, 0.46, 8.0, 14)), mats.matIvoryPlaster);
      col.position.set(i * 2.4, 4.2, 7.6);
      col.castShadow = true;
      g.add(col);
    }
    const pediment = new THREE.Mesh(this.track(new THREE.BoxGeometry(17.5, 1.5, 4.2)), mats.matBurgundy);
    pediment.position.set(0, 8.6, 7.2);
    g.add(pediment);
    const roofCap = new THREE.Mesh(this.track(new THREE.ConeGeometry(12.2, 3.8, 4)), mats.matSlate);
    roofCap.rotation.y = Math.PI / 4;
    roofCap.position.set(0, 11.1, 0);
    roofCap.castShadow = true;
    g.add(roofCap);

    // Reflective rose garden pool in front of portico
    const pondMat = createWaterShaderMaterial(this.sunDir, this.atmosphere);
    const pond = new THREE.Mesh(this.track(new THREE.BoxGeometry(9.2, 0.08, 4.2)), pondMat);
    pond.position.set(0, 0.14, 11.5);
    g.add(pond);
    const pondRim = new THREE.Mesh(this.track(new THREE.BoxGeometry(9.8, 0.34, 4.8)), mats.matTrav);
    pondRim.position.set(0, 0.08, 11.5);
    g.add(pondRim);

    this.physics.addBox(cx, cz, 19.6, 13.8, 12, "novotel_hall");
    this.buildDistrictPylon(cx + 11.5, cz + 11.5, "NOVOTEL", "Alumni Auditorium", "novotel", mats);
    this.group.add(g);
  }

  /* ================== DISTRICT 4: EDUPUGALLU (NE Library Cloister & Grove) ================== */
  private buildEdupugallu(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    const cx = 34, cz = -38;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = -Math.PI * 0.18;

    const mainLib = new THREE.Mesh(this.track(new THREE.BoxGeometry(17, 8.4, 11)), mats.matTerra);
    mainLib.position.y = 4.2;
    mainLib.castShadow = true;
    mainLib.receiveShadow = true;
    g.add(mainLib);

    const glassAtrium = new THREE.Mesh(this.track(new THREE.BoxGeometry(7.2, 6.2, 11.4)), mats.matGlass);
    glassAtrium.position.set(0, 3.8, 0);
    g.add(glassAtrium);

    const roof = new THREE.Mesh(this.track(new THREE.BoxGeometry(18.6, 0.75, 12.6)), mats.matWood);
    roof.position.y = 8.65;
    roof.castShadow = true;
    g.add(roof);

    // Side wing reading cloisters
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(this.track(new THREE.BoxGeometry(4.2, 4.6, 8.4)), mats.matIvoryPlaster);
      wing.position.set(s * 9.8, 2.3, 4.8);
      wing.castShadow = true;
      g.add(wing);
    }

    this.physics.addBox(cx, cz, 17.6, 12.0, 10, "edupugallu_lib");
    this.buildDistrictPylon(cx - 11.5, cz + 11.5, "EDUPUGALLU", "Library Cloister", "edupugallu", mats);
    this.group.add(g);
  }

  private buildDistrictPylon(
    x: number,
    z: number,
    title: string,
    sub: string,
    districtId: InteractableDef["districtId"],
    mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>,
  ): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.lookAt(0, 0, 10);

    const body = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.8, 3.6, 0.55)), mats.matBurgundy);
    body.position.y = 1.8;
    body.castShadow = true;
    g.add(body);
    const top = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.0, 0.25, 0.7)), mats.matChampagne);
    top.position.y = 3.7;
    g.add(top);

    const signTex = this.textures.makeSignTexture(title, sub, "charcoal");
    const face = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(2.55, 0.85)),
      this.track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4 })),
    );
    face.position.set(0, 2.45, 0.29);
    g.add(face);

    const glow = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.2, 0.08, 0.1)), mats.matWarmGlow);
    glow.position.set(0, 3.45, 0.3);
    g.add(glow);

    this.physics.addBox(x, z, 2.8, 0.8, 4, `pylon_${districtId}`);
    this.interactables.push({
      id: `pylon_${districtId}`,
      kind: "district_pylon",
      label: title,
      actionText: "District Info",
      openNoun: "District",
      subtitle: sub,
      owningPanel: SystemPanel.DistrictInfo,
      position: { x, y: 1.8, z },
      radius: 4.8,
      districtId,
    });
    this.group.add(g);
  }

  private buildBannersAndLanterns(mats: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>): void {
    // 4 Waving ceremonial banners along the grand arrival promenade
    const bannerColors = ["#521d2a", "#b46b7a", "#d6ba8a", "#521d2a"];
    const flagPositions: Array<[number, number]> = [
      [-6.8, 26], [6.8, 26], [-6.8, 12], [6.8, 12],
      [-18, 5.2], [18, 5.2],
    ];
    flagPositions.forEach(([fx, fz], i) => {
      const pole = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.08, 0.12, 7.6, 10)), mats.matBronze);
      pole.position.set(fx, 3.8, fz);
      pole.castShadow = true;
      this.group.add(pole);
      const finial = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.18, 10, 10)), mats.matChampagne);
      finial.position.set(fx, 7.7, fz);
      this.group.add(finial);

      const fGeo = this.track(new THREE.PlaneGeometry(1.5, 2.8, 6, 10));
      const fMat = this.track(new THREE.MeshStandardMaterial({
        color: bannerColors[i % bannerColors.length],
        side: THREE.DoubleSide,
        roughness: 0.78,
      }));
      const fMesh = new THREE.Mesh(fGeo, fMat);
      fMesh.position.set(fx + (fx < 0 ? 0.8 : -0.8), 6.0, fz);
      fMesh.castShadow = true;
      this.group.add(fMesh);
      this.flags.push({
        mesh: fMesh,
        basePositions: new Float32Array((fGeo.attributes.position as THREE.BufferAttribute).array),
        phase: i * 1.1,
      });
    });

    // Warm heritage street lanterns lining promenade & courtyard
    const lampCoords: Array<[number, number]> = [
      [-6.5, 32], [6.5, 32], [-6.5, 24], [6.5, 24],
      [-14, 14], [14, 14], [-22, 2], [22, 2], [-30, 2], [30, 2],
      [-19, -15], [19, -15], [-26, -24], [26, -24],
    ];
    const poleGeo = this.track(new THREE.CylinderGeometry(0.09, 0.15, 4.1, 8));
    const globeGeo = this.track(new THREE.BoxGeometry(0.42, 0.62, 0.42));
    const capGeo = this.track(new THREE.ConeGeometry(0.44, 0.35, 4));
    for (const [lx, lz] of lampCoords) {
      const pole = new THREE.Mesh(poleGeo, mats.matBronze);
      pole.position.set(lx, 2.05, lz);
      pole.castShadow = true;
      this.group.add(pole);

      const globe = new THREE.Mesh(globeGeo, mats.matWarmGlow);
      globe.position.set(lx, 4.25, lz);
      this.group.add(globe);

      const cap = new THREE.Mesh(capGeo, mats.matBronze);
      cap.rotation.y = Math.PI / 4;
      cap.position.set(lx, 4.68, lz);
      this.group.add(cap);
    }

    // Courtyard planters with dusty-rose flowering shrubs
    const planterCoords: Array<[number, number]> = [
      [-12.5, 24], [12.5, 24], [-13.5, 7], [13.5, 7],
      [-28, 12], [28, 12], [-22, -32], [22, -32],
    ];
    const pBoxGeo = this.track(new THREE.BoxGeometry(3.2, 0.72, 1.8));
    const pShrubGeo = this.track(new THREE.DodecahedronGeometry(0.75, 1));
    for (const [px, pz] of planterCoords) {
      const box = new THREE.Mesh(pBoxGeo, mats.matTrav);
      box.position.set(px, 0.36, pz);
      box.castShadow = true;
      box.receiveShadow = true;
      this.group.add(box);
      for (const ox of [-0.85, 0, 0.85]) {
        const bush = new THREE.Mesh(pShrubGeo, mats.matRoseFoliage);
        bush.position.set(px + ox, 1.05, pz);
        bush.scale.set(0.9, 0.65, 0.85);
        this.group.add(bush);
      }
      this.physics.addBox(px, pz, 3.2, 1.8, 1.4, "planter");
    }
  }

  private buildInstancedFoliage(): void {
    // Seeded placement keeping all plazas, avenues, Memory Wall & Museum clear!
    const coords: Array<{ x: number; z: number; s: number; cypress: boolean }> = [];
    let seed = 421;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const isClear = (x: number, z: number) => {
      if (Math.abs(x) < 10.5 && z > -46 && z < 44) return false; // central spine
      if (Math.abs(z - 2) < 9.5 && Math.abs(x) < 52) return false; // E-W boulevard
      for (const d of DISTRICTS) {
        if (Math.hypot(x - d.center.x, z - d.center.z) < 17) return false;
      }
      return true;
    };

    // Organic campus grove ring + outer natural forest horizon perimeter
    for (let i = 0; i < 190; i++) {
      const angle = rand() * Math.PI * 2;
      const dist = 24 + rand() * 82;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist - 6;
      if (!isClear(x, z)) continue;
      coords.push({ x, z, s: 0.78 + rand() * 0.56, cypress: rand() > 0.68 });
    }

    const trunks = new THREE.InstancedMesh(
      this.track(new THREE.CylinderGeometry(0.22, 0.34, 3.4, 8)),
      this.track(new THREE.MeshStandardMaterial({ color: "#4e392e", roughness: 0.92 })),
      coords.length,
    );
    trunks.castShadow = true;
    trunks.receiveShadow = true;

    const canopyLower = new THREE.InstancedMesh(
      this.track(new THREE.DodecahedronGeometry(2.35, 1)),
      this.track(new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.0 })),
      coords.length,
    );
    canopyLower.castShadow = true;
    canopyLower.receiveShadow = true;

    const canopyUpper = new THREE.InstancedMesh(
      this.track(new THREE.DodecahedronGeometry(1.7, 1)),
      this.track(new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.0 })),
      coords.length,
    );

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const palette = ["#4a6340", "#5b7246", "#6c7b4d", "#3e5538", "#77684b"];

    coords.forEach((c, i) => {
      dummy.position.set(c.x, 1.7 * c.s, c.z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(c.s, c.s, c.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      if (c.cypress) {
        dummy.position.set(c.x, 4.4 * c.s, c.z);
        dummy.scale.set(0.58 * c.s, 1.95 * c.s, 0.58 * c.s);
      } else {
        dummy.position.set(c.x, 4.2 * c.s, c.z);
        dummy.scale.set(1.15 * c.s, 0.85 * c.s, 1.05 * c.s);
      }
      dummy.updateMatrix();
      canopyLower.setMatrixAt(i, dummy.matrix);

      dummy.position.set(c.x + (c.cypress ? 0 : 0.45), (c.cypress ? 6.4 : 5.45) * c.s, c.z);
      dummy.scale.set(c.cypress ? 0.38 * c.s : 0.9 * c.s, c.cypress ? 1.15 * c.s : 0.72 * c.s, c.cypress ? 0.38 * c.s : 0.88 * c.s);
      dummy.updateMatrix();
      canopyUpper.setMatrixAt(i, dummy.matrix);

      tint.set(palette[i % palette.length]);
      canopyLower.setColorAt(i, tint);
      tint.offsetHSL(0.01, -0.02, 0.05);
      canopyUpper.setColorAt(i, tint);
    });

    trunks.computeBoundingSphere();
    canopyLower.computeBoundingSphere();
    canopyUpper.computeBoundingSphere();

    this.group.add(trunks, canopyLower, canopyUpper);
  }

  /* ================== AMBIENT RIGGED HUMAN NPCs ================== */
  async loadAmbientNpcs(): Promise<void> {
    await this.npcs.load(this.group, this.physics);
  }

  /* ================== DYNAMIC REAL MEDIA BINDING (Aspect-Preserved!) ================== */
  applyGalleryMedia(items: GalleryMediaItem[]): void {
    const mediaRevision = ++this.galleryMediaRevision;
    // Clear old runtime media textures
    for (const t of this.mediaTextures) t.dispose();
    this.mediaTextures = [];

    this.frameSlots.forEach((slot) => {
      const item = items[slot.index];
      const intDef = this.interactables.find((it) => it.id === slot.interactableId);
      if (!item) {
        if (intDef) {
          intDef.label = slot.isWall ? `Memory Frame #${slot.index + 1}` : `Museum Exhibit #${slot.index - 11}`;
          intDef.subtitle = "No uploaded memory yet — tap to add one!";
        }
        return;
      }

      if (intDef) {
        intDef.label = item.caption || item.contributor_name || item.name || "Shared Memory";
        intDef.subtitle = [item.contributor_name || item.name, item.campus].filter(Boolean).join(" · ") || "UNVI 2K26";
        intDef.exhibitIndex = slot.index;
      }

      const url = item.media_url || item.photo_url;
      if (!url || item.media_type === "video") {
        // Leave clean architectural card for videos until clicked into full player
        return;
      }

      this.textureLoader.load(
        url,
        (tex) => {
          if (mediaRevision !== this.galleryMediaRevision) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.anisotropy = this.textures.anisotropy;
          tex.needsUpdate = true;
          const img = tex.image as HTMLImageElement | undefined;
          const aspect = img && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1.33;
          item.aspectRatio = aspect;

          // Preserve exact portrait / landscape / square aspect ratio inside frame!
          let fitW = slot.maxW;
          let fitH = fitW / aspect;
          if (fitH > slot.maxH) {
            fitH = slot.maxH;
            fitW = fitH * aspect;
          }
          slot.photoMesh.geometry.dispose();
          slot.photoMesh.geometry = new THREE.PlaneGeometry(fitW, fitH);
          slot.matteMesh.scale.set((fitW + 0.14) / (slot.maxW + 0.12), (fitH + 0.14) / (slot.maxH + 0.12), 1);
          slot.frameMesh.scale.set((fitW + 0.28) / (slot.maxW + 0.28), (fitH + 0.28) / (slot.maxH + 0.28), 1);

          const mat = slot.photoMesh.material as THREE.MeshBasicMaterial;
          mat.map = tex;
          mat.color.set(0xffffff);
          mat.toneMapped = false;
          mat.needsUpdate = true;
          this.mediaTextures.push(tex);
        },
        undefined,
        () => {
          // Keep the frame stable if one signed media URL has expired or failed.
          // The next gallery refresh retries with a fresh URL.
          if (mediaRevision === this.galleryMediaRevision) {
            const intDef = this.interactables.find((it) => it.id === slot.interactableId);
            if (intDef) intDef.subtitle = "Preview unavailable — refresh the Memory Wall to retry.";
          }
        },
      );
    });
  }

  setBoardNotebookVisible(visible: boolean): void {
    if (this.boardNotebookGroup) {
      this.boardNotebookGroup.visible = visible;
    }
  }

  update(dt: number, elapsed: number, playerPos?: THREE.Vector3): void {
    // Sway ceremonial banners softly
    for (const f of this.flags) {
      const attr = f.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < attr.count; i++) {
        const bx = f.basePositions[i * 3];
        const by = f.basePositions[i * 3 + 1];
        const weight = Math.max(0, 1.4 - by) / 2.8;
        arr[i * 3 + 2] = Math.sin(elapsed * 2.8 + by * 1.4 + f.phase + bx) * 0.24 * (0.25 + weight);
      }
      attr.needsUpdate = true;
      f.mesh.geometry.computeVertexNormals();
    }

    // Animate fountain water arc jets
    for (const j of this.jets) {
      const t = (elapsed * 0.95 + j.phase) % 1;
      const r = 0.22 + t * 2.85;
      const y = 2.45 + Math.sin(t * Math.PI) * 1.35 - t * t * 1.85;
      j.mesh.position.set(Math.cos(j.angle) * r, Math.max(0.58, y), Math.sin(j.angle) * r);
    }

    // Advance collision-aware background campus citizens
    this.npcs.update(dt, this.physics, playerPos);
  }

  dispose(): void {
    this.npcs.dispose();
    for (const t of this.mediaTextures) t.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}
