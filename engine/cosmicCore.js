import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// ============================================================
// cosmicCore — volumetric layered core for the M9 redshift chapter.
// Three nested translucent shells (no single-point blowout):
//   inner  : dense 3000K orange-red photosphere, tight brightness budget
//   middle : pink-purple transition shell + bipolar blue-white jet cones
//   outer  : thin golden halo with concentric ring shells (planetary-nebula scale)
// Pulse period 12s (8% amplitude); jet precession period 200s.
// ============================================================

const TAU = Math.PI * 2;

const SHELL_VERTEX = `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vDist;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalW = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    vDist = max(0.001, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

// Inner photosphere: 3000K orange-red, noise-textured, crisp rim, hard brightness cap.
const INNER_FRAGMENT = `
  uniform float uTime;
  uniform float uPulse;
  uniform float uPhase;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vDist;

  void main() {
    vec3 dir = normalize(vNormalW);
    vec3 view = normalize(vViewDir);
    float nd = max(0.0, dot(dir, view));
    // limb darkening: centre bright, limb dimmer (solar-style)
    float limb = 0.45 + 0.55 * pow(nd, 0.55);
    // convection turbulence
    float turb = cm_fbm6(normalize(vNormalW).xy * 3.2 + vec2(uTime * 0.05, uTime * 0.033));
    turb = 0.5 + 0.5 * turb;

    // 3000K blackbody-ish orange-red, never white
    vec3 hot = vec3(1.00, 0.50, 0.20);
    vec3 body = vec3(0.85, 0.28, 0.10);
    vec3 col = mix(body, hot, turb * limb);
    col *= (0.45 + uPulse * 0.22) * 0.6;
    // hard cap so the photosphere never blooms
    col = min(col, vec3(0.95, 0.55, 0.30));

    float alpha = clamp(limb * (0.5 + turb * 0.3) * (0.5 + uPulse * 0.2), 0.0, 0.85);
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Middle transition shell: pink-purple, fresnel rim, faint swirl.
const MIDDLE_FRAGMENT = `
  uniform float uTime;
  varying vec3 vNormalW;
  varying vec3 vViewDir;

  void main() {
    vec3 dir = normalize(vNormalW);
    vec3 view = normalize(vViewDir);
    float nd = max(0.0, dot(dir, view));
    float rim = pow(1.0 - nd, 2.2);
    float body = pow(nd, 0.6);
    float swirl = cm_fbm6(dir.xy * 2.6 + vec2(uTime * 0.04, 0.0));
    swirl = 0.5 + 0.5 * swirl;

    vec3 pink = vec3(0.86, 0.44, 0.72);
    vec3 purple = vec3(0.52, 0.38, 0.88);
    vec3 col = mix(purple, pink, swirl);
    col *= (0.26 + rim * 0.7 + body * 0.12) * 0.45;

    float alpha = clamp((0.08 + rim * 0.42) * (0.7 + swirl * 0.3), 0.0, 0.7);
    if (alpha < 0.012) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Outer halo: faint golden wash + concentric ring shells drifting outward.
const OUTER_FRAGMENT = `
  uniform float uTime;
  varying vec3 vNormalW;
  varying vec3 vViewDir;

  void main() {
    vec3 dir = normalize(vNormalW);
    vec3 view = normalize(vViewDir);
    float nd = max(0.0, dot(dir, view));
    float rim = pow(1.0 - nd, 2.8);

    // concentric shells around the sphere (radius bands), drifting outward
    float rad = length(dir.xy);
    float rings = sin(rad * 26.0 - uTime * 0.06) * 0.5 + 0.5;
    float ringEnv = pow(max(0.0, 1.0 - abs(rings - 0.5) * 3.0), 1.5);
    float shell = cm_fbm6(dir.xy * 1.8 - vec2(uTime * 0.012, uTime * 0.008));
    shell = 0.5 + 0.5 * shell;

    vec3 gold = vec3(1.0, 0.80, 0.42);
    vec3 col = gold * (0.10 + rim * 0.4 + ringEnv * 0.28) * (0.55 + shell * 0.45);
    float alpha = clamp((0.05 + rim * 0.22 + ringEnv * 0.16) * (0.6 + shell * 0.5), 0.0, 0.6);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Jet particles: bipolar cones, sharp blue-white 1-2px streaks.
const JET_VERTEX = `
  attribute float aSeed;
  attribute float aSize;
  uniform float uPixelRatio;
  uniform float uTime;
  varying float vSeed;
  varying float vDist;

  void main() {
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDist = max(0.001, -mv.z);
    float size = aSize * uPixelRatio * (260.0 / vDist);
    gl_PointSize = clamp(size, 1.0, 4.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const JET_FRAGMENT = `
  uniform float uTime;
  varying float vSeed;
  varying float vDist;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    float core = smoothstep(0.5, 0.0, r);
    float halo = smoothstep(1.0, 0.3, r) * 0.4;
    float flicker = 0.72 + 0.28 * sin(uTime * (3.0 + fract(vSeed * 13.0) * 5.0) + vSeed * 89.0);
    float alpha = (core + halo) * flicker;
    if (alpha < 0.03) discard;
    vec3 blue = vec3(0.62, 0.82, 1.0);
    gl_FragColor = vec4(blue * (1.0 + core * 0.9), alpha);
  }
`;

export function createCosmicCore(options = {}) {
  const commonPrefix = options.commonPrefix || '';
  const quality = options.quality === 'low' ? 'low' : options.quality === 'medium' ? 'medium' : 'high';
  const group = new THREE.Group();
  group.name = 'cosmicCore';
  const disposables = [];

  const segs = quality === 'low' ? 24 : 32;
  const innerR = options.coreRadius ?? 78;
  const middleR = innerR * 2.3;
  const outerR = innerR * 4.6;

  // ---- inner photosphere ----
  const innerGeo = new THREE.SphereGeometry(innerR, segs, segs);
  const innerMat = new THREE.ShaderMaterial({
    vertexShader: SHELL_VERTEX,
    fragmentShader: commonPrefix + '\n' + INNER_FRAGMENT,
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const inner = new THREE.Mesh(innerGeo, innerMat);
  inner.renderOrder = 5;
  group.add(inner);

  // ---- middle shell ----
  const midGeo = new THREE.SphereGeometry(middleR, segs, segs);
  const midMat = new THREE.ShaderMaterial({
    vertexShader: SHELL_VERTEX,
    fragmentShader: commonPrefix + '\n' + MIDDLE_FRAGMENT,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const mid = new THREE.Mesh(midGeo, midMat);
  mid.renderOrder = 4;
  group.add(mid);

  // ---- outer halo ----
  const outGeo = new THREE.SphereGeometry(outerR, segs, segs);
  const outMat = new THREE.ShaderMaterial({
    vertexShader: SHELL_VERTEX,
    fragmentShader: commonPrefix + '\n' + OUTER_FRAGMENT,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const outer = new THREE.Mesh(outGeo, outMat);
  outer.renderOrder = 3;
  group.add(outer);

  // ---- bipolar jets (particle cones along a precessing axis) ----
  const jetCount = quality === 'low' ? 500 : 900;
  const jPos = new Float32Array(jetCount * 3);
  const jSeed = new Float32Array(jetCount);
  const jSize = new Float32Array(jetCount);
  let j = 0;
  const jRng = (() => { let s = 77; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  for (let i = 0; i < jetCount; i++) {
    const pole = jRng() < 0.5 ? 1 : -1;
    // distance along the jet (from near the core outward), cone opening
    const dist = innerR * (1.4 + jRng() * 9.0);
    const open = (0.12 + jRng() * 0.16) * pole;
    const ang = jRng() * TAU;
    const rx = dist * open * Math.cos(ang);
    const ry = pole * dist + dist * 0.08 * Math.sin(ang) * Math.sin(jRng() * 6.28);
    const rz = dist * open * Math.sin(ang);
    jPos[j * 3] = rx;
    jPos[j * 3 + 1] = ry;
    jPos[j * 3 + 2] = rz;
    jSeed[j] = jRng();
    jSize[j] = 1.0 + jRng() * 1.6;
    j++;
  }
  const jetGeo = new THREE.BufferGeometry();
  jetGeo.setAttribute('position', new THREE.BufferAttribute(jPos, 3));
  jetGeo.setAttribute('aSeed', new THREE.BufferAttribute(jSeed, 1));
  jetGeo.setAttribute('aSize', new THREE.BufferAttribute(jSize, 1));
  const jetMat = new THREE.ShaderMaterial({
    vertexShader: JET_VERTEX,
    fragmentShader: commonPrefix + '\n' + JET_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const jets = new THREE.Points(jetGeo, jetMat);
  jets.renderOrder = 6;
  group.add(jets);

  disposables.push(innerGeo, innerMat, midGeo, midMat, outGeo, outMat, jetGeo, jetMat);

  // precession axis state
  const axis = new THREE.Quaternion();

  const api = {
    object3D: group,
    drawCalls: 4,
    setPixelRatio(v) {
      jetMat.uniforms.uPixelRatio.value = Math.max(1, v || 1);
    },
    update(dt, time) {
      const pulse = 0.5 + 0.5 * Math.sin((time / 12) * TAU); // 12s pulse
      innerMat.uniforms.uTime.value = time;
      innerMat.uniforms.uPulse.value = pulse;
      midMat.uniforms.uTime.value = time;
      outMat.uniforms.uTime.value = time;
      jetMat.uniforms.uTime.value = time;

      // precess the jet axis: 200s full revolution, slight tilt
      const precess = (time / 200) * TAU;
      const tilt = 0.28;
      axis.setFromEuler(new THREE.Euler(tilt * Math.cos(precess * 0.5), precess, tilt * Math.sin(precess * 0.5) * 0.4));
      jets.quaternion.copy(axis);
      void dt;
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      group.removeFromParent();
    }
  };

  return api;
}
