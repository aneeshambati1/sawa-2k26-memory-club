/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   PostProcessingManager: Sharp MSAA EffectComposer pipeline.
   Key sharpness fixes:
     - Allocates WebGL2 MSAA (samples: 4) render target so geometry edges stay
       razor sharp instead of blurry non-MSAA FXAA smearing.
     - Removed FXAAShader pass that blurred stone joints, mullions, & grass.
     - Raised bloom threshold (> 1.0) so ONLY emissive lamps/skylights bloom,
       never sunlit stone walls or sky.
     - Full native drawing-buffer resolution on every resize/orientation change.
     - On mobile / Balanced / Performance, bypasses composer directly to the
       crisp hardware MSAA WebGL2 framebuffer.
   ========================================================================== */

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

const FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.05 },
    uContrast: { value: 1.04 },
    uVignette: { value: 0.11 },
    uWarmth: { value: 0.018 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    uniform float uWarmth;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += vec3(uWarmth, uWarmth * 0.4, -uWarmth * 0.65) * smoothstep(0.42, 0.95, luma);
      col += vec3(-uWarmth * 0.22, -uWarmth * 0.08, uWarmth * 0.42) * (1.0 - smoothstep(0.0, 0.42, luma));

      col = (col - 0.5) * uContrast + 0.5;
      col = mix(vec3(luma), col, uSaturation);

      vec2 centered = vUv - vec2(0.5);
      float dist = length(centered * vec2(1.04, 0.9));
      float vig = 1.0 - smoothstep(0.52, 0.95, dist) * uVignette;
      col *= vig;

      gl_FragColor = vec4(max(col, vec3(0.0)), texel.a);
    }
  `,
};

export interface PostStageFlags {
  bloom: boolean;
  grade: boolean;
}

export class PostProcessingManager {
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private renderPass: RenderPass | null = null;
  private outputPass: OutputPass | null = null;
  public enabled = false;
  public flags: PostStageFlags = { bloom: true, grade: true };

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private isSoftwareGl: boolean,
  ) {
    if (!isSoftwareGl) {
      this.initComposer();
    }
  }

  private initComposer(): void {
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const pr = this.renderer.getPixelRatio();
    const bufW = Math.max(1, Math.round(size.x * pr));
    const bufH = Math.max(1, Math.round(size.y * pr));

    // WebGL2 MSAA render target preserves sharp architectural edges
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    const rt = new THREE.WebGLRenderTarget(bufW, bufH, {
      type: THREE.HalfFloatType,
      samples: isWebGL2 ? 4 : 0,
    });

    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // High threshold keeps daylight stone & sky razor crisp (only emissive lamps bloom)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(bufW, bufH),
      0.1,
      0.32,
      1.18,
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.gradePass = new ShaderPass(FilmicGradeShader);
    this.composer.addPass(this.gradePass);
  }

  setMode(useComposer: boolean, isIndoor: boolean): void {
    this.enabled = useComposer && !this.isSoftwareGl && Boolean(this.composer);
    if (this.bloomPass) {
      this.bloomPass.enabled = this.flags.bloom;
      this.bloomPass.strength = isIndoor ? 0.15 : 0.09;
      this.bloomPass.threshold = isIndoor ? 1.08 : 1.22;
    }
    if (this.gradePass) {
      this.gradePass.enabled = this.flags.grade;
      this.gradePass.uniforms.uWarmth.value = isIndoor ? 0.025 : 0.016;
      this.gradePass.uniforms.uVignette.value = isIndoor ? 0.18 : 0.09;
      this.gradePass.uniforms.uContrast.value = isIndoor ? 1.05 : 1.04;
      this.gradePass.uniforms.uSaturation.value = isIndoor ? 1.04 : 1.06;
    }
  }

  resize(width: number, height: number, pixelRatio: number): void {
    if (!this.composer) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const bufW = Math.max(1, Math.round(w * pixelRatio));
    const bufH = Math.max(1, Math.round(h * pixelRatio));
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.bloomPass?.resolution.set(bufW, bufH);
  }

  render(): boolean {
    if (this.enabled && this.composer) {
      this.composer.render();
      return true;
    }
    return false;
  }

  dispose(): void {
    this.bloomPass?.dispose();
    this.composer?.dispose();
  }
}
