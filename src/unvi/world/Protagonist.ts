/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Stylish Male Protagonist Controller:
   - Loads verified rigged /models/protagonist.glb (detailed male face, eyes,
     beard, tailored trousers & boots, 9 retargeted Mixamo skeletal clips)
   - Sculpted dark-espresso hair + gabardine trench coat + spring-damper tails
   - Real 3D Held Notebook (hinged left/right ruled pages) + Rosewood & Brass
     Pen attached to LeftHand & RightHand skeletal sockets
   - Analytical 2-bone limb & finger-curl posing layered smoothly post-mixer:
     reach -> take -> hold_open -> write (keystroke pulse, reducedMotion-aware)
     -> close -> put_away, plus brief Memory Card placement interaction
   ========================================================================== */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { LocomotionState } from "../types";
import { UnviTextureLibrary } from "../textures";

interface CoatFlap {
  pivot: THREE.Group;
  baseRx: number;
  baseRy: number;
  baseRz: number;
  angleX: number;
  velX: number;
  angleZ: number;
  velZ: number;
  side: number;
  role: "front" | "side" | "back";
}

export type PropInteractionMode =
  | "none"
  | "notebook_reach"
  | "notebook_hold"
  | "notebook_write"
  | "notebook_close"
  | "memory_place";

export class ProtagonistController {
  public readonly root = new THREE.Group();
  public readonly contactShadow: THREE.Mesh;
  public loaded = false;

  private modelRoot: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private activeClipName = "idle";
  private activeTimeScale = 1.0;
  private state: LocomotionState = LocomotionState.Idle;
  private stateTimer = 0;
  private prevClipPhase = 0;
  private lastSpeed = 0;
  private turnRateSmooth = 0;
  private coatFlaps: CoatFlap[] = [];

  // Leg & Spine/Limb Bone Refs
  private leftThigh: THREE.Object3D | null = null;
  private rightThigh: THREE.Object3D | null = null;
  private leftKnee: THREE.Object3D | null = null;
  private rightKnee: THREE.Object3D | null = null;
  private hipsBone: THREE.Object3D | null = null;
  private neckBone: THREE.Object3D | null = null;
  private headBone: THREE.Object3D | null = null;
  private leftShoulder: THREE.Object3D | null = null;
  private leftArm: THREE.Object3D | null = null;
  private leftForeArm: THREE.Object3D | null = null;
  private leftHand: THREE.Object3D | null = null;
  private leftMidFinger: THREE.Object3D | null = null;
  private rightShoulder: THREE.Object3D | null = null;
  private rightArm: THREE.Object3D | null = null;
  private rightForeArm: THREE.Object3D | null = null;
  private rightHand: THREE.Object3D | null = null;
  private rightMidFinger: THREE.Object3D | null = null;
  private leftFingerBones: THREE.Object3D[] = [];
  private rightFingerBones: THREE.Object3D[] = [];

  // 3D Interactive Props (Notebook + Pen + Memory Card)
  private notebookRig: THREE.Group | null = null;
  private notebookLeftWing: THREE.Group | null = null;
  private notebookRightWing: THREE.Group | null = null;
  private penGroup: THREE.Group | null = null;
  private memoryCardMesh: THREE.Mesh | null = null;

  // Object-interaction pose choreography
  private propMode: PropInteractionMode = "none";
  private propWeight = 0;
  private notebookOpenAmount = 0;
  private propPhaseTimer = 0;
  private writePulseTimer = 0;
  private writePhase = 0;

  // Zero-GC math temporaries
  private thighTmpA = new THREE.Vector3();
  private thighTmpB = new THREE.Vector3();
  private hipsInvQuat = new THREE.Quaternion();
  private hipsWorldPos = new THREE.Vector3();
  private tmpV1 = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private tmpV3 = new THREE.Vector3();
  private tmpV4 = new THREE.Vector3();
  private tmpQ1 = new THREE.Quaternion();
  private tmpQ2 = new THREE.Quaternion();
  private tmpQ3 = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler();

  private disposables: Array<{ dispose(): void }> = [];
  private textures: UnviTextureLibrary;
  private onFootstep?: () => void;

  private readonly WALK_NATURAL_MPS = 2.12;
  private readonly RUN_NATURAL_MPS = 3.45;

  constructor(textures: UnviTextureLibrary, onFootstep?: () => void) {
    this.textures = textures;
    this.onFootstep = onFootstep;

    const shadowTex = textures.makeContactShadow();
    const shadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.56,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.025;
    this.root.add(this.contactShadow);
    this.disposables.push(shadowGeo, shadowMat);
  }

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync("/models/protagonist.glb");
    const model = gltf.scene;
    model.scale.setScalar(1.0);
    this.modelRoot = model;

    const maxAniso = this.textures.anisotropy;
    const gab = this.textures.makeGabardineFabric();
    const toRemove: THREE.Object3D[] = [];
    model.traverse((obj) => {
      if (obj.name === "Wolf3D_Headwear") {
        toRemove.push(obj);
        return;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const sm = m as THREE.MeshStandardMaterial;
          if (!sm) continue;
          if (sm.map) sm.map.anisotropy = maxAniso;
          if (sm.normalMap) sm.normalMap.anisotropy = maxAniso;
          if (sm.name?.includes("Outfit_Top")) {
            sm.color.set("#362628");
            sm.normalMap = gab.normalMap;
            sm.roughness = 0.78;
            sm.metalness = 0.05;
            sm.envMapIntensity = 0.56;
          } else if (sm.name?.includes("Outfit_Bottom")) {
            sm.color.set("#261f22");
            sm.roughness = 0.8;
            sm.metalness = 0.04;
            sm.envMapIntensity = 0.45;
          } else if (sm.name?.includes("Footwear")) {
            sm.color.set("#2a1814");
            sm.roughness = 0.34;
            sm.metalness = 0.14;
            sm.envMapIntensity = 0.85;
          } else if (sm.name?.includes("Skin")) {
            sm.roughness = 0.66;
            sm.metalness = 0.0;
            sm.envMapIntensity = 0.42;
          } else if (typeof sm.envMapIntensity !== "number" || sm.envMapIntensity <= 0) {
            sm.envMapIntensity = 0.5;
          }
          sm.needsUpdate = true;
        }
      }
    });
    for (const o of toRemove) o.removeFromParent();

    // Cache skeleton bones
    this.hipsBone = model.getObjectByName("Hips") || null;
    this.leftThigh = model.getObjectByName("LeftUpLeg") || null;
    this.rightThigh = model.getObjectByName("RightUpLeg") || null;
    this.leftKnee = model.getObjectByName("LeftLeg") || null;
    this.rightKnee = model.getObjectByName("RightLeg") || null;
    this.neckBone = model.getObjectByName("Neck") || null;
    this.headBone = model.getObjectByName("Head") || null;

    this.leftShoulder = model.getObjectByName("LeftShoulder") || null;
    this.leftArm = model.getObjectByName("LeftArm") || null;
    this.leftForeArm = model.getObjectByName("LeftForeArm") || null;
    this.leftHand = model.getObjectByName("LeftHand") || null;
    this.leftMidFinger = model.getObjectByName("LeftHandMiddle1") || null;

    this.rightShoulder = model.getObjectByName("RightShoulder") || null;
    this.rightArm = model.getObjectByName("RightArm") || null;
    this.rightForeArm = model.getObjectByName("RightForeArm") || null;
    this.rightHand = model.getObjectByName("RightHand") || null;
    this.rightMidFinger = model.getObjectByName("RightHandMiddle1") || null;

    const fingerPrefixes = ["Thumb2", "Index1", "Index2", "Middle1", "Middle2", "Ring1", "Ring2", "Pinky1", "Pinky2"];
    for (const p of fingerPrefixes) {
      const lb = model.getObjectByName(`LeftHand${p}`);
      if (lb) this.leftFingerBones.push(lb);
      const rb = model.getObjectByName(`RightHand${p}`);
      if (rb) this.rightFingerBones.push(rb);
    }

    this.attachStyledHair(model);
    this.attachTrenchCoat(model, gab);
    this.attachInteractiveProps();

    this.root.add(model);

    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      if (clip.name === "jump" || clip.name === "land" || clip.name === "interact") {
        action.loop = THREE.LoopOnce;
        action.clampWhenFinished = true;
      } else {
        action.loop = THREE.LoopRepeat;
      }
      this.actions.set(clip.name, action);
    }

    const idle = this.actions.get("idle");
    if (idle) {
      idle.play();
      this.activeClipName = "idle";
    }
    this.loaded = true;
  }

  private attachInteractiveProps(): void {
    // 1. Hinged 3D Ivory & Burgundy Notebook attached to LeftHand socket
    if (this.leftHand) {
      const ruledTex = this.makeRuledPaperTexture();
      const coverMat = new THREE.MeshStandardMaterial({ color: "#6a2234", roughness: 0.64, metalness: 0.08 });
      const spineMat = new THREE.MeshStandardMaterial({ color: "#d6ba8a", roughness: 0.3, metalness: 0.85 });
      const pageMat = new THREE.MeshStandardMaterial({ map: ruledTex, roughness: 0.88, metalness: 0.0 });
      const ribbonMat = new THREE.MeshStandardMaterial({ color: "#a8465a", roughness: 0.72 });
      this.disposables.push(ruledTex, coverMat, spineMat, pageMat, ribbonMat);

      const rig = new THREE.Group();
      rig.name = "HeldNotebookRig";
      // Seated cleanly over LeftHand palm with spine angled across palm & pages facing up/inward
      rig.position.set(0.022, 0.095, 0.042);
      rig.rotation.set(-Math.PI * 0.32, Math.PI * 0.92, 0.16);

      const spineGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.255, 8);
      const spine = new THREE.Mesh(spineGeo, spineMat);
      spine.castShadow = true;
      rig.add(spine);

      // Left wing (rotates open -0.95 rad)
      const leftWing = new THREE.Group();
      const lCovGeo = new THREE.BoxGeometry(0.145, 0.25, 0.008);
      const lCov = new THREE.Mesh(lCovGeo, coverMat);
      lCov.position.set(-0.072, 0, -0.005);
      lCov.castShadow = true;
      const lPageGeo = new THREE.BoxGeometry(0.136, 0.236, 0.01);
      const lPage = new THREE.Mesh(lPageGeo, pageMat);
      lPage.position.set(-0.07, 0, 0.004);
      leftWing.add(lCov, lPage);

      // Right wing (rotates open +0.95 rad)
      const rightWing = new THREE.Group();
      const rCov = new THREE.Mesh(lCovGeo, coverMat);
      rCov.position.set(0.072, 0, -0.005);
      rCov.castShadow = true;
      const rPage = new THREE.Mesh(lPageGeo, pageMat);
      rPage.position.set(0.07, 0, 0.004);
      const ribbonGeo = new THREE.BoxGeometry(0.01, 0.27, 0.003);
      const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
      ribbon.position.set(0.09, -0.015, 0.011);
      rightWing.add(rCov, rPage, ribbon);

      rig.add(leftWing, rightWing);
      rig.visible = false;
      this.leftHand.add(rig);

      this.notebookRig = rig;
      this.notebookLeftWing = leftWing;
      this.notebookRightWing = rightWing;
      this.disposables.push(spineGeo, lCovGeo, lPageGeo, ribbonGeo);
    }

    // 2. Brass & Rosewood Fountain Pen attached to RightHand grip socket
    if (this.rightHand) {
      const barrelMat = new THREE.MeshStandardMaterial({ color: "#4d1d29", roughness: 0.4, metalness: 0.16 });
      const nibMat = new THREE.MeshStandardMaterial({ color: "#dfc08c", roughness: 0.24, metalness: 0.9 });
      this.disposables.push(barrelMat, nibMat);

      const pen = new THREE.Group();
      pen.name = "HeldPenRig";
      pen.position.set(0.015, 0.082, 0.036);
      pen.rotation.set(0.68, 0.05, -0.32);

      const bodyGeo = new THREE.CylinderGeometry(0.006, 0.005, 0.145, 8);
      const body = new THREE.Mesh(bodyGeo, barrelMat);
      body.castShadow = true;
      const nibGeo = new THREE.ConeGeometry(0.0055, 0.024, 8);
      const nib = new THREE.Mesh(nibGeo, nibMat);
      nib.position.y = -0.082;
      nib.rotation.x = Math.PI;
      const ringGeo = new THREE.CylinderGeometry(0.0066, 0.0066, 0.01, 8);
      const ring = new THREE.Mesh(ringGeo, nibMat);
      ring.position.y = -0.056;
      pen.add(body, nib, ring);
      pen.visible = false;
      this.rightHand.add(pen);

      this.penGroup = pen;
      this.disposables.push(bodyGeo, nibGeo, ringGeo);
    }

    // 3. Ivory Memory Card prop for brief Add-Memory confirmation gesture
    if (this.rightHand) {
      const cardGeo = new THREE.BoxGeometry(0.145, 0.185, 0.008);
      const cardMat = new THREE.MeshStandardMaterial({ color: "#f6efe4", roughness: 0.55 });
      const card = new THREE.Mesh(cardGeo, cardMat);
      card.position.set(0.012, 0.115, 0.036);
      card.rotation.set(0.32, 0.1, 0);
      card.visible = false;
      this.rightHand.add(card);
      this.memoryCardMesh = card;
      this.disposables.push(cardGeo, cardMat);
    }
  }

  private makeRuledPaperTexture(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 384;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#faf3e6";
    ctx.fillRect(0, 0, 256, 384);
    ctx.strokeStyle = "rgba(182, 160, 138, 0.45)";
    ctx.lineWidth = 2;
    for (let y = 36; y < 370; y += 22) {
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(242, y);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(185, 110, 125, 0.52)";
    ctx.beginPath();
    ctx.moveTo(42, 14);
    ctx.lineTo(42, 372);
    ctx.stroke();
    // Subtle handwritten header strokes
    ctx.strokeStyle = "rgba(58, 30, 38, 0.55)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(54, 48);
    ctx.quadraticCurveTo(96, 40, 146, 49);
    ctx.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  setSkeletonDebug(enabled: boolean): void {
    if (!this.modelRoot) return;
    if (enabled && !this.skeletonHelper) {
      this.skeletonHelper = new THREE.SkeletonHelper(this.modelRoot);
      const mat = this.skeletonHelper.material as THREE.LineBasicMaterial;
      mat.color.set("#f2c879");
      mat.depthTest = false;
      mat.transparent = true;
      mat.opacity = 0.92;
      this.skeletonHelper.renderOrder = 20;
      this.root.add(this.skeletonHelper);
    }
    if (this.skeletonHelper) {
      this.skeletonHelper.visible = enabled;
    }
  }

  /* ================== INTERACTION PROP STATE CONTROLS ================== */
  startNotebookSequence(): void {
    if (!this.loaded) return;
    this.propMode = "notebook_reach";
    this.propPhaseTimer = 0.34;
    this.switchClip("idle", 0.16, false);
  }

  holdNotebookOpen(): void {
    if (!this.loaded) return;
    this.propMode = "notebook_hold";
    this.propPhaseTimer = 0;
  }

  pulseNotebookWrite(reducedMotion = false): void {
    if (!this.loaded || reducedMotion) return;
    if (this.propMode === "notebook_hold" || this.propMode === "notebook_write" || this.propMode === "notebook_reach") {
      this.propMode = "notebook_write";
      this.writePulseTimer = 0.42;
    }
  }

  endNotebookSequence(): void {
    if (!this.loaded) return;
    if (this.propMode === "none") return;
    this.propMode = "notebook_close";
    this.propPhaseTimer = 0.38;
  }

  triggerMemoryPlace(): void {
    if (!this.loaded) return;
    this.propMode = "memory_place";
    this.propPhaseTimer = 1.05;
    this.switchClip("interact", 0.14, false);
  }

  triggerInteract(): void {
    if (!this.loaded) return;
    this.state = LocomotionState.Interact;
    this.stateTimer = 0.95;
    this.switchClip("interact", 0.15, false);
  }

  getPropMode(): PropInteractionMode {
    return this.propMode;
  }

  private attachStyledHair(model: THREE.Group): void {
    const head = model.getObjectByName("Head");
    if (!head) return;

    const hairGroup = new THREE.Group();
    hairGroup.name = "StyledEspressoHair";
    const hairMat = new THREE.MeshStandardMaterial({
      color: "#221614",
      roughness: 0.74,
      metalness: 0.04,
      envMapIntensity: 0.4,
    });
    const highlightMat = new THREE.MeshStandardMaterial({
      color: "#31211d",
      roughness: 0.68,
      metalness: 0.06,
      envMapIntensity: 0.45,
    });
    this.disposables.push(hairMat, highlightMat);

    const capGeo = new THREE.SphereGeometry(0.102, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const cap = new THREE.Mesh(capGeo, hairMat);
    cap.position.set(0, 0.132, -0.01);
    cap.scale.set(0.94, 0.76, 1.0);
    cap.rotation.x = -0.24;
    cap.castShadow = true;
    hairGroup.add(cap);

    const backGeo = new THREE.SphereGeometry(0.095, 18, 14);
    const back = new THREE.Mesh(backGeo, hairMat);
    back.position.set(0, 0.098, -0.028);
    back.scale.set(0.93, 0.94, 0.84);
    back.castShadow = true;
    hairGroup.add(back);

    const templeGeo = new THREE.CapsuleGeometry(0.016, 0.056, 6, 10);
    for (const side of [-1, 1]) {
      const sideLock = new THREE.Mesh(templeGeo, hairMat);
      sideLock.position.set(side * 0.076, 0.114, -0.008);
      sideLock.rotation.set(0.45, side * 0.1, side * 0.08);
      sideLock.scale.set(0.6, 1.0, 0.96);
      hairGroup.add(sideLock);
    }

    const waveGeo = new THREE.CapsuleGeometry(0.02, 0.075, 6, 10);
    const waveSpecs: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      s: [number, number, number];
      hi?: boolean;
    }> = [
      { pos: [-0.018, 0.186, 0.016], rot: [1.46, 0.16, -0.24], s: [1.35, 0.95, 0.42], hi: true },
      { pos: [0.026, 0.183, 0.014], rot: [1.48, -0.14, -0.14], s: [1.25, 0.92, 0.42] },
      { pos: [-0.048, 0.174, 0.0], rot: [1.34, 0.28, -0.35], s: [1.0, 0.88, 0.42] },
      { pos: [0.048, 0.173, -0.004], rot: [1.34, -0.22, 0.24], s: [1.0, 0.86, 0.42], hi: true },
      { pos: [0.0, 0.184, -0.022], rot: [1.18, 0.0, 0.0], s: [1.45, 0.95, 0.46] },
    ];
    for (const ws of waveSpecs) {
      const m = new THREE.Mesh(waveGeo, ws.hi ? highlightMat : hairMat);
      m.position.set(...ws.pos);
      m.rotation.set(...ws.rot);
      m.scale.set(...ws.s);
      m.castShadow = true;
      hairGroup.add(m);
    }

    this.disposables.push(capGeo, backGeo, templeGeo, waveGeo);
    head.add(hairGroup);
  }

  private attachTrenchCoat(
    model: THREE.Group,
    gab: ReturnType<UnviTextureLibrary["makeGabardineFabric"]>,
  ): void {
    const coatMat = new THREE.MeshStandardMaterial({
      map: gab.map,
      normalMap: gab.normalMap,
      roughnessMap: gab.roughnessMap,
      color: "#6b534a",
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.FrontSide,
      envMapIntensity: 0.36,
    });
    const liningMat = new THREE.MeshStandardMaterial({
      color: "#1e1214",
      roughness: 0.78,
      metalness: 0.04,
      side: THREE.BackSide,
      envMapIntensity: 0.25,
    });
    const buckleMat = new THREE.MeshStandardMaterial({
      color: "#d6ba8a",
      roughness: 0.26,
      metalness: 0.88,
      envMapIntensity: 1.0,
    });
    this.disposables.push(coatMat, liningMat, buckleMat);

    const spine = model.getObjectByName("Spine");
    if (spine) {
      const beltGeo = new THREE.TorusGeometry(0.162, 0.016, 8, 28);
      const belt = new THREE.Mesh(beltGeo, coatMat);
      belt.rotation.x = Math.PI / 2;
      belt.scale.set(1.03, 0.82, 1.25);
      belt.position.set(0, 0.008, 0.006);
      spine.add(belt);

      const buckleGeo = new THREE.BoxGeometry(0.046, 0.04, 0.015);
      const buckle = new THREE.Mesh(buckleGeo, buckleMat);
      buckle.position.set(0, 0.008, 0.145);
      spine.add(buckle);
      this.disposables.push(beltGeo, buckleGeo);
    }

    const hips = model.getObjectByName("Hips");
    if (hips) {
      const makeCurvedSkirtPanel = (
        thetaStart: number,
        thetaLen: number,
        rTop: number,
        rBot: number,
        height: number,
      ) => {
        const segW = 10;
        const segH = 10;
        const geo = new THREE.CylinderGeometry(rTop, rBot, height, segW, segH, true, thetaStart, thetaLen);
        geo.translate(0, -height * 0.5, 0);
        const pos = geo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          const fallT = Math.abs(y) / height;
          const pleat = Math.sin(Math.atan2(x, z) * 6) * fallT * 0.007;
          pos.setX(i, x * (1.03 + fallT * 0.04) + pleat);
          pos.setZ(i, z * (0.85 + fallT * 0.05));
        }
        geo.computeVertexNormals();
        return geo;
      };

      const panelSpecs: Array<{
        name: string;
        thetaStart: number;
        thetaLen: number;
        rTop: number;
        rBot: number;
        h: number;
        baseRx: number;
        baseRz: number;
        side: number;
        role: "front" | "side" | "back";
      }> = [
        { name: "BackLeft", thetaStart: Math.PI * 0.62, thetaLen: Math.PI * 0.42, rTop: 0.166, rBot: 0.238, h: 0.60, baseRx: 0.05, baseRz: -0.02, side: -1, role: "back" },
        { name: "BackRight", thetaStart: Math.PI * 0.96, thetaLen: Math.PI * 0.42, rTop: 0.166, rBot: 0.238, h: 0.60, baseRx: 0.05, baseRz: 0.02, side: 1, role: "back" },
        { name: "SideLeft", thetaStart: Math.PI * 0.30, thetaLen: Math.PI * 0.40, rTop: 0.164, rBot: 0.232, h: 0.58, baseRx: 0.01, baseRz: -0.04, side: -1, role: "side" },
        { name: "SideRight", thetaStart: -Math.PI * 0.70, thetaLen: Math.PI * 0.40, rTop: 0.164, rBot: 0.232, h: 0.58, baseRx: 0.01, baseRz: 0.04, side: 1, role: "side" },
        { name: "FrontLeft", thetaStart: Math.PI * 0.15, thetaLen: Math.PI * 0.22, rTop: 0.162, rBot: 0.222, h: 0.54, baseRx: -0.02, baseRz: -0.03, side: -1, role: "front" },
        { name: "FrontRight", thetaStart: -Math.PI * 0.37, thetaLen: Math.PI * 0.22, rTop: 0.162, rBot: 0.222, h: 0.54, baseRx: -0.02, baseRz: 0.03, side: 1, role: "front" },
      ];

      for (const spec of panelSpecs) {
        const pivot = new THREE.Group();
        pivot.name = `CoatTail_${spec.name}`;
        pivot.position.set(0, -0.01, 0.005);
        pivot.rotation.set(spec.baseRx, 0, spec.baseRz);

        const geo = makeCurvedSkirtPanel(spec.thetaStart, spec.thetaLen, spec.rTop, spec.rBot, spec.h);
        const outer = new THREE.Mesh(geo, coatMat);
        outer.castShadow = true;
        outer.receiveShadow = true;
        pivot.add(outer);

        const inner = new THREE.Mesh(geo, liningMat);
        inner.scale.set(0.992, 0.998, 0.992);
        pivot.add(inner);

        this.disposables.push(geo);
        hips.add(pivot);

        this.coatFlaps.push({
          pivot,
          baseRx: spec.baseRx,
          baseRy: 0,
          baseRz: spec.baseRz,
          angleX: spec.baseRx,
          velX: 0,
          angleZ: spec.baseRz,
          velZ: 0,
          side: spec.side,
          role: spec.role,
        });
      }
    }
  }

  private switchClip(name: string, fadeSec = 0.18, syncPhase = false): void {
    if (name === this.activeClipName) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.activeClipName);

    if (syncPhase && prev && next.getClip().duration > 0) {
      const prevDur = Math.max(0.01, prev.getClip().duration);
      const norm = (prev.time % prevDur) / prevDur;
      next.time = norm * next.getClip().duration;
    } else if (next.loop === THREE.LoopOnce) {
      next.reset();
    }

    next.enabled = true;
    next.setEffectiveWeight(1.0);
    next.fadeIn(fadeSec).play();
    if (prev && prev !== next) prev.fadeOut(fadeSec);
    this.activeClipName = name;
  }

  /**
   * Aims a parent bone's child vector toward a target position in modelRoot space,
   * then slerps by weight [0..1] cleanly with zero allocation.
   */
  private aimBoneTowardModelPos(
    bone: THREE.Object3D | null,
    childBone: THREE.Object3D | null,
    targetModelX: number,
    targetModelY: number,
    targetModelZ: number,
    weight: number,
  ): void {
    if (!bone || !childBone || !this.modelRoot || !bone.parent || weight <= 0.001) return;

    this.tmpV1.set(targetModelX, targetModelY, targetModelZ);
    this.modelRoot.localToWorld(this.tmpV1); // target in world space

    bone.getWorldPosition(this.tmpV2);
    childBone.getWorldPosition(this.tmpV3);

    this.tmpV3.sub(this.tmpV2).normalize(); // curDir world
    this.tmpV1.sub(this.tmpV2).normalize(); // desDir world

    this.tmpQ1.setFromUnitVectors(this.tmpV3, this.tmpV1);
    bone.getWorldQuaternion(this.tmpQ2);
    this.tmpQ2.premultiply(this.tmpQ1); // desired bone world quat

    bone.parent.getWorldQuaternion(this.tmpQ3).invert();
    this.tmpQ2.premultiply(this.tmpQ3); // desired bone local quat

    bone.quaternion.slerp(this.tmpQ2, weight);
    bone.updateMatrixWorld(true);
  }

  private updateObjectInteractionPose(dt: number): void {
    if (!this.modelRoot) return;

    // Advance notebook phase transitions automatically
    if (this.propPhaseTimer > 0) {
      this.propPhaseTimer = Math.max(0, this.propPhaseTimer - dt);
      if (this.propPhaseTimer === 0) {
        if (this.propMode === "notebook_reach") {
          this.propMode = "notebook_hold";
        } else if (this.propMode === "notebook_close" || this.propMode === "memory_place") {
          this.propMode = "none";
        }
      }
    }

    if (this.writePulseTimer > 0) {
      this.writePulseTimer = Math.max(0, this.writePulseTimer - dt);
      this.writePhase += dt * 16.0;
      if (this.writePulseTimer === 0 && this.propMode === "notebook_write") {
        this.propMode = "notebook_hold";
      }
    }

    const activeNb =
      this.propMode === "notebook_reach" ||
      this.propMode === "notebook_hold" ||
      this.propMode === "notebook_write" ||
      this.propMode === "notebook_close";
    const activeTargetWeight = activeNb || this.propMode === "memory_place" ? 1.0 : 0.0;
    this.propWeight = THREE.MathUtils.damp(this.propWeight, activeTargetWeight, 9.0, dt);

    const targetOpen =
      this.propMode === "notebook_hold" || this.propMode === "notebook_write"
        ? 1.0
        : this.propMode === "notebook_reach"
          ? 0.4
          : 0.0;
    this.notebookOpenAmount = THREE.MathUtils.damp(this.notebookOpenAmount, targetOpen, 10.0, dt);

    const showNotebook =
      this.propWeight > 0.18 &&
      (this.propMode === "notebook_hold" ||
        this.propMode === "notebook_write" ||
        this.propMode === "notebook_close" ||
        (this.propMode === "notebook_reach" && this.propPhaseTimer < 0.16));

    if (this.notebookRig && this.notebookLeftWing && this.notebookRightWing) {
      this.notebookRig.visible = showNotebook;
      const openAngle = THREE.MathUtils.lerp(0.08, 0.56, this.notebookOpenAmount);
      // Fold wings toward the +Z ivory-page side so book opens naturally as a cradle
      this.notebookLeftWing.rotation.y = openAngle;
      this.notebookRightWing.rotation.y = -openAngle;
    }
    if (this.penGroup) {
      this.penGroup.visible = showNotebook;
    }
    if (this.memoryCardMesh) {
      this.memoryCardMesh.visible = this.propMode === "memory_place" && this.propPhaseTimer > 0.12;
    }

    if (this.propWeight <= 0.01) return;

    this.modelRoot.updateMatrixWorld(true);
    const w = this.propWeight;

    // Gentle head look down toward notebook while reading/writing
    if (this.headBone && activeNb) {
      this.tmpEuler.set(0.24 * w, 0.04 * w, 0);
      this.tmpQ1.setFromEuler(this.tmpEuler);
      this.headBone.quaternion.multiply(this.tmpQ1);
    }

    if (this.propMode === "notebook_reach") {
      this.aimBoneTowardModelPos(this.leftArm, this.leftForeArm, 0.22, 1.24, 0.26, w);
      this.aimBoneTowardModelPos(this.leftForeArm, this.leftHand, 0.08, 1.20, 0.48, w);
      this.aimBoneTowardModelPos(this.rightArm, this.rightForeArm, -0.22, 1.24, 0.26, w);
      this.aimBoneTowardModelPos(this.rightForeArm, this.rightHand, -0.08, 1.20, 0.48, w);
      return;
    }

    if (this.propMode === "memory_place") {
      this.aimBoneTowardModelPos(this.rightArm, this.rightForeArm, -0.22, 1.28, 0.28, w);
      this.aimBoneTowardModelPos(this.rightForeArm, this.rightHand, -0.05, 1.38, 0.56, w);
      return;
    }

    // Hold open / Write / Close pose: Left hand supports open notebook at chest height
    this.aimBoneTowardModelPos(this.leftArm, this.leftForeArm, 0.25, 1.15, 0.16, w);
    this.aimBoneTowardModelPos(this.leftForeArm, this.leftHand, 0.11, 1.17, 0.36, w);
    if (this.leftHand && this.leftMidFinger) {
      this.aimBoneTowardModelPos(this.leftHand, this.leftMidFinger, 0.13, 1.24, 0.46, w);
    }

    for (let i = 0; i < this.leftFingerBones.length; i++) {
      this.tmpEuler.set(0.36 * w, 0, 0);
      this.tmpQ1.setFromEuler(this.tmpEuler);
      this.leftFingerBones[i].quaternion.multiply(this.tmpQ1);
    }

    // Right hand hovers pen cleanly above right page without intersecting spine
    const isWriting = this.propMode === "notebook_write";
    const writeDx = isWriting ? Math.sin(this.writePhase) * 0.022 : 0;
    const writeDy = isWriting ? Math.cos(this.writePhase * 2) * 0.008 - 0.012 : 0.012;
    const writeDz = isWriting ? Math.sin(this.writePhase * 0.7) * 0.014 : 0;

    this.aimBoneTowardModelPos(this.rightArm, this.rightForeArm, -0.25, 1.14, 0.18, w);
    this.aimBoneTowardModelPos(
      this.rightForeArm,
      this.rightHand,
      -0.06 + writeDx,
      1.24 + writeDy,
      0.34 + writeDz,
      w,
    );
    if (this.rightHand && this.rightMidFinger) {
      this.aimBoneTowardModelPos(
        this.rightHand,
        this.rightMidFinger,
        -0.01 + writeDx,
        1.23 + writeDy,
        0.41 + writeDz,
        w,
      );
    }

    for (let i = 0; i < this.rightFingerBones.length; i++) {
      this.tmpEuler.set(0.68 * w, 0, 0);
      this.tmpQ1.setFromEuler(this.tmpEuler);
      this.rightFingerBones[i].quaternion.multiply(this.tmpQ1);
    }
  }

  update(
    dt: number,
    elapsed: number,
    horizSpeed: number,
    velY: number,
    grounded: boolean,
    isSprinting: boolean,
    turnRateRadPerSec: number,
  ): { locomotion: LocomotionState; clip: string; timeScale: number } {
    if (!this.mixer || !this.loaded) {
      return { locomotion: this.state, clip: this.activeClipName, timeScale: 1 };
    }

    this.stateTimer = Math.max(0, this.stateTimer - dt);
    this.turnRateSmooth = THREE.MathUtils.lerp(this.turnRateSmooth, turnRateRadPerSec, Math.min(1, dt * 8));

    let desiredState = this.state;
    if (!grounded) {
      desiredState = velY > 0.6 ? LocomotionState.Jump : LocomotionState.Fall;
      this.switchClip(velY > 0.6 ? "jump" : "fall", 0.14, false);
    } else if (this.state === LocomotionState.Jump || this.state === LocomotionState.Fall) {
      desiredState = LocomotionState.Land;
      this.stateTimer = 0.24;
      this.switchClip("land", 0.09, false);
    } else if (this.state === LocomotionState.Land && this.stateTimer > 0 && horizSpeed < 1.2) {
      desiredState = LocomotionState.Land;
    } else if (this.state === LocomotionState.Interact && this.stateTimer > 0 && horizSpeed < 0.25) {
      desiredState = LocomotionState.Interact;
    } else if (horizSpeed < 0.26) {
      if (this.lastSpeed > 1.8) {
        desiredState = LocomotionState.Stop;
        this.stateTimer = 0.16;
        this.switchClip("idle", 0.2, false);
      } else if (Math.abs(this.turnRateSmooth) > 1.8) {
        desiredState = LocomotionState.Turn;
        this.switchClip("idle", 0.22, false);
      } else {
        desiredState = LocomotionState.Idle;
        this.switchClip("idle", 0.24, false);
      }
    } else if (isSprinting && horizSpeed > 2.65) {
      desiredState = LocomotionState.Run;
      this.switchClip("run", 0.18, this.activeClipName === "walk");
    } else {
      desiredState = this.lastSpeed < 0.22 ? LocomotionState.Start : LocomotionState.Walk;
      this.switchClip("walk", 0.18, this.activeClipName === "run");
    }

    this.state = desiredState;
    this.lastSpeed = horizSpeed;

    const active = this.actions.get(this.activeClipName);
    if (active) {
      if (this.activeClipName === "walk") {
        const ts = horizSpeed < 0.22 ? 0.65 : THREE.MathUtils.clamp(horizSpeed / this.WALK_NATURAL_MPS, 0.55, 1.95);
        active.timeScale = ts;
        this.activeTimeScale = ts;
      } else if (this.activeClipName === "run") {
        const ts = THREE.MathUtils.clamp(horizSpeed / this.RUN_NATURAL_MPS, 0.72, 2.05);
        active.timeScale = ts;
        this.activeTimeScale = ts;
      } else {
        active.timeScale = 1.0;
        this.activeTimeScale = 1.0;
      }

      if (grounded && (this.activeClipName === "walk" || this.activeClipName === "run") && horizSpeed > 0.35) {
        const dur = Math.max(0.05, active.getClip().duration);
        const phase = (active.time % dur) / dur;
        const crossedA = this.prevClipPhase < 0.22 && phase >= 0.22;
        const crossedB = this.prevClipPhase < 0.72 && phase >= 0.72;
        if (crossedA || crossedB) this.onFootstep?.();
        this.prevClipPhase = phase;
      }
    }

    if (this.modelRoot) {
      const targetBank = grounded ? THREE.MathUtils.clamp(-this.turnRateSmooth * horizSpeed * 0.012, -0.09, 0.09) : 0;
      this.modelRoot.rotation.z = THREE.MathUtils.lerp(this.modelRoot.rotation.z, targetBank, Math.min(1, dt * 10));
    }

    this.mixer.update(dt);

    // Layer procedural upper-limb & prop animation cleanly post-mixer
    this.updateObjectInteractionPose(dt);

    // Coat cloth simulation
    this.updateCoatCloth(dt, elapsed, horizSpeed, velY, grounded);

    return {
      locomotion: this.state,
      clip: this.activeClipName,
      timeScale: this.activeTimeScale,
    };
  }

  private measureLegSwing(thigh: THREE.Object3D | null, knee: THREE.Object3D | null): number {
    if (!this.hipsBone || !thigh || !knee) return 0;
    thigh.getWorldPosition(this.thighTmpA);
    knee.getWorldPosition(this.thighTmpB);
    this.hipsBone.getWorldQuaternion(this.hipsInvQuat).invert();
    this.thighTmpB.sub(this.thighTmpA).applyQuaternion(this.hipsInvQuat);
    return Math.atan2(this.thighTmpB.z, Math.max(0.1, -this.thighTmpB.y));
  }

  private updateCoatCloth(
    dt: number,
    elapsed: number,
    horizSpeed: number,
    velY: number,
    grounded: boolean,
  ): void {
    const stiff = 48.0;
    const damp = 8.4;
    const breeze = Math.sin(elapsed * 1.8) * 0.032 + Math.cos(elapsed * 2.9) * 0.016;
    const speedFactor = THREE.MathUtils.clamp(horizSpeed / 6.0, 0, 1.2);

    const leftLegFwd = this.measureLegSwing(this.leftThigh, this.leftKnee);
    const rightLegFwd = this.measureLegSwing(this.rightThigh, this.rightKnee);
    if (this.hipsBone) this.hipsBone.getWorldPosition(this.hipsWorldPos);

    for (const f of this.coatFlaps) {
      const legFwd = f.side < 0 ? leftLegFwd : rightLegFwd;
      const forwardPush = Math.max(0, legFwd);
      const backwardPush = Math.max(0, -legFwd);
      const turnSwing = THREE.MathUtils.clamp(this.turnRateSmooth * speedFactor * 0.07, -0.26, 0.26);

      let targetX = f.baseRx;
      let targetZ = f.baseRz;

      if (f.role === "back") {
        targetX += speedFactor * 0.48 + backwardPush * 0.78 + breeze;
        if (!grounded) targetX += THREE.MathUtils.clamp(-velY * 0.07, -0.18, 0.42);
        targetZ += f.side * (speedFactor * 0.08 + (!grounded ? 0.14 : 0)) - turnSwing;
      } else if (f.role === "front") {
        targetX -= forwardPush * 0.92 + speedFactor * 0.14 - breeze * 0.4;
        if (!grounded) targetX -= THREE.MathUtils.clamp(-velY * 0.04, -0.12, 0.24);
        targetZ += f.side * (speedFactor * 0.1 + forwardPush * 0.26) - turnSwing * 0.5;
      } else {
        targetZ += f.side * (speedFactor * 0.14 + Math.abs(legFwd) * 0.34 + breeze * 0.6) - turnSwing * 0.7;
        targetX += (forwardPush - backwardPush) * 0.12;
      }

      const accX = (targetX - f.angleX) * stiff - f.velX * damp;
      f.velX += accX * dt;
      f.angleX += f.velX * dt;

      const accZ = (targetZ - f.angleZ) * stiff - f.velZ * damp;
      f.velZ += accZ * dt;
      f.angleZ += f.velZ * dt;

      f.pivot.rotation.set(
        THREE.MathUtils.clamp(f.angleX, -0.95, 1.05),
        f.baseRy,
        THREE.MathUtils.clamp(f.angleZ, -0.68, 0.68),
      );
    }
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}
