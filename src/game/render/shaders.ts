/* ==========================================================================
   UNVI 2K26 — MEMORY CLUB
   Custom GLSL Shaders & PBR Shader Extensions.
   Zero external asset dependencies. Tuned for filmic, believable daylight
   and heritage interior atmospheres (never neon or over-glowing).
   ========================================================================== */

import * as THREE from "three";

export interface SkyUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uZenithColor: THREE.IUniform<THREE.Color>;
  uHorizonColor: THREE.IUniform<THREE.Color>;
  uGroundColor: THREE.IUniform<THREE.Color>;
  uSunColor: THREE.IUniform<THREE.Color>;
}

/** Atmospheric Rayleigh/Mie sky dome with soft drifting FBM clouds */
export function createSkyDomeMaterial(sunDir: THREE.Vector3): THREE.ShaderMaterial {
  const uniforms: SkyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
    uZenithColor: { value: new THREE.Color(0x4b79a6) },
    uHorizonColor: { value: new THREE.Color(0xdbe0df) },
    uGroundColor: { value: new THREE.Color(0x9ca497) },
    uSunColor: { value: new THREE.Color(0xffe9c2) },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = rot * p * 2.03 + vec2(11.3, 4.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -1.0, 1.0);

        // Smooth Rayleigh-inspired sky gradient
        float upT = pow(max(h, 0.0), 0.52);
        vec3 sky = mix(uHorizonColor, uZenithColor, upT);

        // Warm golden horizon haze facing the sun
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float horizonGlow = pow(1.0 - max(h, 0.0), 4.0);
        sky = mix(sky, mix(uHorizonColor, uSunColor, 0.55), horizonGlow * (0.28 + 0.45 * pow(sunDot, 2.0)));

        // Subtle Mie solar halo & crisp disc
        float mie = pow(sunDot, 12.0) * 0.28 + pow(sunDot, 96.0) * 0.55;
        float disc = smoothstep(0.9991, 0.99965, sunDot) * 1.4;
        sky += uSunColor * (mie + disc) * smoothstep(-0.04, 0.06, h);

        // Soft drifting sunlit cumulus layer above horizon
        if (h > 0.015) {
          vec2 cloudUv = dir.xz / (h + 0.24) * 1.35;
          cloudUv += vec2(uTime * 0.012, uTime * 0.005);
          float n = fbm(cloudUv);
          float cloudMask = smoothstep(0.49, 0.78, n) * smoothstep(0.015, 0.20, h);
          float litEdge = smoothstep(0.42, 0.74, fbm(cloudUv + uSunDir.xz * 0.08));
          vec3 cloudShadow = vec3(0.76, 0.80, 0.86);
          vec3 cloudLit = mix(vec3(0.98, 0.96, 0.92), uSunColor, 0.28);
          vec3 cloudCol = mix(cloudShadow, cloudLit, 0.45 + 0.55 * (1.0 - litEdge) + sunDot * 0.25);
          sky = mix(sky, cloudCol, cloudMask * 0.62);
        }

        // Below horizon blends smoothly into fogged ground tint
        if (h < 0.0) {
          sky = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.25, h));
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
}

/** Animated fountain / reflecting pool water shader with Fresnel sky bounce & caustic shimmer */
export function createWaterMaterial(sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uDeepColor: { value: new THREE.Color(0x1f4b56) },
      uShallowColor: { value: new THREE.Color(0x3f7f8c) },
      uSkyColor: { value: new THREE.Color(0xc5dce8) },
      uSunColor: { value: new THREE.Color(0xfff0ce) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vRadial;
      void main() {
        vUv = uv;
        vec3 pos = position;
        float r = length(pos.xy);
        vRadial = r;
        float wave = sin(r * 7.0 - uTime * 2.6) * 0.018 * smoothstep(3.2, 0.6, r);
        wave += sin(pos.x * 5.2 + uTime * 1.4) * cos(pos.y * 4.7 - uTime * 1.1) * 0.009;
        pos.z += wave;
        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vRadial;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);

        // Dual concentric + diagonal capillary ripple normals
        float ring = cos(vRadial * 8.5 - uTime * 3.1);
        float dx = cos(vWorldPos.x * 6.5 + uTime * 1.8) * 0.14 + (p.x / max(0.05, r)) * ring * 0.18;
        float dz = cos(vWorldPos.z * 6.1 - uTime * 1.5) * 0.14 + (p.y / max(0.05, r)) * ring * 0.18;
        vec3 N = normalize(vec3(-dx, 1.0, -dz));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        float caustic = sin(vWorldPos.x * 9.0 + uTime * 1.7) * sin(vWorldPos.z * 9.5 - uTime * 1.4);
        caustic = smoothstep(0.35, 0.95, caustic) * 0.12;

        vec3 waterCol = mix(uDeepColor, uShallowColor, smoothstep(0.95, 0.25, r));
        waterCol += caustic * uSkyColor;
        waterCol = mix(waterCol, uSkyColor, clamp(fresnel * 0.78 + 0.12, 0.0, 0.85));

        // Crisp sun specular sparkle
        float spec = pow(max(dot(N, H), 0.0), 110.0) * 1.2;
        waterCol += uSunColor * spec;

        // Subtle animated foam ring near fountain pedestal & outer basin lip
        float innerFoam = smoothstep(0.24, 0.14, r) * (0.45 + 0.3 * sin(uTime * 4.0 + p.x * 16.0));
        float outerFoam = smoothstep(0.92, 0.99, r) * 0.24;
        float rippleRing = smoothstep(0.04, 0.0, abs(fract(vRadial * 0.52 - uTime * 0.24) - 0.5)) * (1.0 - r) * 0.22;
        waterCol = mix(waterCol, vec3(0.93, 0.96, 0.98), clamp(innerFoam + outerFoam + rippleRing, 0.0, 0.65));

        gl_FragColor = vec4(waterCol, 0.92);
      }
    `,
  });
}

/** Tasteful antique-gold portal veil shader (refined, not garish neon) */
export function createPortalEnergyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uGold: { value: new THREE.Color(0xe3bd6f) },
      uTeal: { value: new THREE.Color(0x63b8ad) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uGold;
      uniform vec3 uTeal;
      varying vec2 vUv;

      void main() {
        vec2 c = vUv - vec2(0.5);
        float edgeX = smoothstep(0.5, 0.32, abs(c.x));
        float edgeY = smoothstep(0.5, 0.28, abs(c.y));
        float rim = (1.0 - smoothstep(0.32, 0.49, abs(c.x))) * edgeY;

        float sweep = sin(vUv.y * 12.0 - uTime * 1.4 + sin(vUv.x * 6.0 + uTime * 0.7)) * 0.5 + 0.5;
        float veil = 0.08 + sweep * 0.14;
        float alpha = (veil + rim * 0.34) * edgeX * edgeY;

        vec3 col = mix(uTeal, uGold, 0.45 + 0.55 * sweep);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/** Attach subtle vertex wind-sway animation to any PBR foliage / banner material */
export function attachFoliageWind(
  material: THREE.MeshStandardMaterial,
  amplitude = 0.16,
  frequency = 1.6,
): { update: (time: number) => void } {
  const uniformTime = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = uniformTime;
    shader.uniforms.uWindAmp = { value: amplitude };
    shader.uniforms.uWindFreq = { value: frequency };
    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uWindAmp;\nuniform float uWindFreq;\n` +
      shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      /* glsl */ `
      #include <begin_vertex>
      float hFactor = clamp((position.y + 0.6) * 0.45, 0.0, 1.5);
      float sway = sin(uWindTime * uWindFreq + position.x * 1.7 + position.z * 1.3) * uWindAmp * hFactor;
      float swayZ = cos(uWindTime * (uWindFreq * 0.83) + position.z * 1.5) * uWindAmp * 0.6 * hFactor;
      #ifdef USE_INSTANCING
        float phase = instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.27;
        sway = sin(uWindTime * uWindFreq + phase + position.y * 0.8) * uWindAmp * hFactor;
        swayZ = cos(uWindTime * (uWindFreq * 0.78) + phase * 1.3) * uWindAmp * 0.65 * hFactor;
      #endif
      transformed.x += sway;
      transformed.z += swayZ;
      `,
    );
  };
  material.customProgramCacheKey = () => `foliage_wind_${amplitude}_${frequency}`;
  return {
    update(time: number) {
      uniformTime.value = time;
    },
  };
}
