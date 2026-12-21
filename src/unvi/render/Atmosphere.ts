/* ==========================================================================
   UNVI 2K26 — MEMORY CHRONICLE (v2 Redesign)
   Custom GLSL Atmosphere: Golden-hour warm ivory & twilight-rose sky dome,
   volumetric sunlit cloud wisps, animated Fresnel reflecting pool & fountain
   water shader, and gentle waving fabric banner material.
   ========================================================================== */

import * as THREE from "three";

export interface AtmosphereRig {
  skyMesh: THREE.Mesh;
  waterMaterials: THREE.ShaderMaterial[];
  bannerMaterials: THREE.MeshStandardMaterial[];
  pollenPoints: THREE.Points;
  update(elapsed: number): void;
  dispose(): void;
}

export function createAtmosphere(sunDir: THREE.Vector3): AtmosphereRig {
  /* ---------- 1. Custom GLSL Sky Dome ---------- */
  const skyGeo = new THREE.SphereGeometry(290, 48, 28);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
      uHorizonColor: { value: new THREE.Color("#f3d9c5") }, // warm ivory-peach horizon
      uMidSkyColor: { value: new THREE.Color("#c8a8ab") },  // dusty muted rose transition
      uZenithColor: { value: new THREE.Color("#3b4c68") },  // serene twilight slate blue
      uSunGlowColor: { value: new THREE.Color("#fff0d4") },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform vec3 uHorizonColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uZenithColor;
      uniform vec3 uSunGlowColor;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);

        vec3 col = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.24, h));
        col = mix(col, uZenithColor, smoothstep(0.18, 0.82, h));

        // Soft volumetric drifting cloud bands
        if (d.y > 0.02) {
          vec2 uv = d.xz / (d.y + 0.18) * 1.45 + vec2(uTime * 0.008, uTime * 0.003);
          float cl = fbm(uv);
          float mask = smoothstep(0.46, 0.82, cl) * smoothstep(0.02, 0.18, d.y) * smoothstep(0.95, 0.35, d.y);
          vec3 cloudCol = mix(vec3(0.98, 0.88, 0.82), vec3(1.0, 0.96, 0.91), max(dot(d, uSunDir), 0.0));
          col = mix(col, cloudCol, mask * 0.58);
        }

        // Solar halo and crisp disc
        float sdot = max(dot(d, uSunDir), 0.0);
        col += uSunGlowColor * pow(sdot, 9.0) * 0.28;
        col += uSunGlowColor * pow(sdot, 180.0) * 0.95;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;

  /* ---------- 2. Animated Reflecting Water Shader Factory ---------- */
  const waterMaterials: THREE.ShaderMaterial[] = [];

  /* ---------- 3. Restrained Sunlit Golden Pollen Motes ---------- */
  const count = 140;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 90;
    positions[i * 3 + 1] = 1.0 + Math.random() * 11;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 84;
  }
  const pollenGeo = new THREE.BufferGeometry();
  pollenGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const pollenMat = new THREE.PointsMaterial({
    color: "#f4dec1",
    size: 0.16,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const pollenPoints = new THREE.Points(pollenGeo, pollenMat);

  const bannerMaterials: THREE.MeshStandardMaterial[] = [];

  return {
    skyMesh,
    waterMaterials,
    bannerMaterials,
    pollenPoints,
    update(elapsed: number) {
      skyMat.uniforms.uTime.value = elapsed;
      for (const wm of waterMaterials) {
        wm.uniforms.uTime.value = elapsed;
      }
      pollenPoints.position.y = Math.sin(elapsed * 0.25) * 0.28;
      pollenPoints.rotation.y = elapsed * 0.008;
    },
    dispose() {
      skyGeo.dispose();
      skyMat.dispose();
      pollenGeo.dispose();
      pollenMat.dispose();
      for (const wm of waterMaterials) wm.dispose();
    },
  };
}

export function createWaterShaderMaterial(sunDir: THREE.Vector3, rig: AtmosphereRig): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uDeepColor: { value: new THREE.Color("#2b4553") },
      uShallowColor: { value: new THREE.Color("#73979f") },
      uSkyColor: { value: new THREE.Color("#ebd5c8") },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      void main() {
        vUv = uv;
        vec3 p = position;
        float r1 = sin(p.x * 2.4 + uTime * 2.1) * 0.02;
        float r2 = cos(p.z * 2.1 - uTime * 1.8) * 0.02;
        p.y += r1 + r2;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(vec3(
          -cos(p.x * 2.4 + uTime * 2.1) * 0.055,
          1.0,
          sin(p.z * 2.1 - uTime * 1.8) * 0.055
        ));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 n = normalize(vNormal);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);

        float dist = length(vUv - vec2(0.5)) * 2.0;
        float ripple = sin(dist * 26.0 - uTime * 3.8) * 0.5 + 0.5;
        vec3 base = mix(uShallowColor, uDeepColor, clamp(dist, 0.0, 1.0));
        vec3 col = mix(base, uSkyColor, clamp(fresnel * 0.72 + ripple * 0.06, 0.0, 0.85));

        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(n, halfVec), 0.0), 96.0);
        col += vec3(1.0, 0.94, 0.84) * spec * 0.9;

        gl_FragColor = vec4(col, 0.88);
      }
    `,
  });
  rig.waterMaterials.push(mat);
  return mat;
}
