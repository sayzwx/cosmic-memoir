import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// ============================================================
// cosmicCore — compact star core + accretion particle ring for the M9
// redshift chapter.
//   star  : small white-hot photosphere (granulation + limb darkening,
//           12s breathing pulse) + slow-rotating glare-cross billboard
//   ring  : tilted Keplerian particle ring (inner fast/white, outer slow
//           orange-purple), CPU-updated per frame
//   jets  : faint bipolar blue-white particle cones (precession 200s)
// Pulse period 12s; jet precession period 200s; ring precession 120s.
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

// Star photosphere: white-gold granulation over an orange-red body, crisp
// limb darkening, hard brightness cap so it never blooms pure white.
const STAR_FRAGMENT = `
  uniform float uTime;
  uniform float uPulse;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vDist;

  void main() {
    vec3 dir = normalize(vNormalW);
    vec3 view = normalize(vViewDir);
    float nd = max(0.0, dot(dir, view));
    // limb darkening: centre bright, limb dimmer (solar-style)
    float limb = 0.35 + 0.65 * pow(nd, 0.5);
    // boiling granulation cells over the visible hemisphere
    float granA = cm_fbm6(dir.xy * 3.4 + vec2(uTime * 0.05, uTime * 0.033));
    float granB = cm_fbm6(dir.yz * 7.0 - vec2(uTime * 0.045, 0.0));
    float turb = 0.32 + 0.46 * granA + 0.22 * granB;

    // blackbody-ish: white-gold hotspots over the orange-red body, never white
    vec3 hot = vec3(1.00, 0.88, 0.64);
    vec3 body = vec3(0.99, 0.44, 0.14);
    vec3 col = mix(body, hot, clamp(turb * limb, 0.0, 1.0));
    col *= 0.55 + uPulse * 0.25;
    col = min(col, vec3(0.98, 0.92, 0.80));

    float alpha = clamp(limb * (0.6 + turb * 0.45) * (0.6 + uPulse * 0.35), 0.0, 1.0);
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Glare-cross billboard: 4 bright rays + 4 faint interleaved rays, rotating
// slowly, very low opacity so the star reads as a star without blooming.
const SPIKES_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SPIKES_FRAGMENT = `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x) + uTime * 0.04;
    float ray4 = pow(abs(cos(a * 2.0)), 5.0);
    float ray8 = pow(abs(cos(a * 4.0)), 12.0);
    float cross = ray4 + ray8 * 0.3;
    float spike = cross * pow(r, 1.3) * pow(max(0.0, 1.0 - r), 1.7);
    float alpha = spike * uOpacity;
    if (alpha < 0.004) discard;
    vec3 col = vec3(1.0, 0.93, 0.74);
    gl_FragColor = vec4(col * (1.0 + spike * 0.6), alpha);
  }
`;

// Ring particles: additive points, size projected by view distance.
const RING_VERTEX = `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aSeed;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vSeed;

  void main() {
    vColor = aColor;
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = max(0.001, -mv.z);
    float size = aSize * uPixelRatio * (280.0 / dist);
    gl_PointSize = clamp(size, 1.0, 4.5);
    gl_Position = projectionMatrix * mv;
  }
`;

const RING_FRAGMENT = `
  uniform float uTime;
  varying vec3 vColor;
  varying float vSeed;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    float core = smoothstep(0.5, 0.0, r);
    float halo = smoothstep(1.0, 0.3, r) * 0.4;
    float flicker = 0.72 + 0.28 * sin(uTime * (2.0 + fract(vSeed * 17.0) * 4.0) + vSeed * 71.0);
    float alpha = (core + halo) * flicker;
    if (alpha < 0.03) discard;
    gl_FragColor = vec4(vColor * (1.0 + core * 0.7), alpha);
  }
`;

// Jet particles: bipolar cones, sharp blue-white 1-2px streaks, dimmed so the
// star core owns the centre.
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
    float alpha = (core + halo) * flicker * 0.8;
    if (alpha < 0.03) discard;
    vec3 blue = vec3(0.62, 0.82, 1.0);
    gl_FragColor = vec4(blue * (0.72 + core * 0.75), alpha);
  }
`;

export function createCosmicCore(options = {}) {
  const commonPrefix = options.commonPrefix || '';
  const quality = options.quality === 'low' ? 'low' : options.quality === 'medium' ? 'medium' : 'high';
  const group = new THREE.Group();
  group.name = 'cosmicCore';
  const disposables = [];

  const segs = quality === 'low' ? 24 : 32;
  const coreR = options.coreRadius ?? 60;

  // ---- star photosphere ----
  const starGeo = new THREE.SphereGeometry(coreR, segs, segs);
  const starMat = new THREE.ShaderMaterial({
    vertexShader: SHELL_VERTEX,
    fragmentShader: commonPrefix + '\n' + STAR_FRAGMENT,
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const star = new THREE.Mesh(starGeo, starMat);
  star.renderOrder = 4;
  group.add(star);

  // ---- glare-cross billboard (slow rotation, always faces the camera) ----
  const spikeGeo = new THREE.PlaneGeometry(coreR * 10, coreR * 10);
  const spikeMat = new THREE.ShaderMaterial({
    vertexShader: SPIKES_VERTEX,
    fragmentShader: commonPrefix + '\n' + SPIKES_FRAGMENT,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.16 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const spikes = new THREE.Mesh(spikeGeo, spikeMat);
  spikes.frustumCulled = false;
  spikes.renderOrder = 3;
  spikes.onBeforeRender = function (_renderer, _scene, camera) {
    this.quaternion.copy(camera.quaternion);
  };
  group.add(spikes);

  // ---- Keplerian particle ring ----
  const ringCount = quality === 'low' ? 800 : quality === 'medium' ? 1100 : 1500;
  const rInner = coreR * 1.55;
  const rOuter = coreR * 4.4;
  const tilt = 0.5; // ~28.6° off the horizontal plane
  const cTilt = Math.cos(tilt), sTilt = Math.sin(tilt);
  // in-plane basis: u tilted from +X, v along -Z
  const bUx = cTilt, bUy = -sTilt, bUz = 0;
  const bVx = 0, bVy = 0, bVz = -1;
  // Keplerian gradient: inner orbit period ~9s, outer much slower
  const kOmega = Math.pow(rInner, 1.5) * (TAU / 9);

  const ringPos = new Float32Array(ringCount * 3);
  const rRad = new Float32Array(ringCount);
  const rAng = new Float32Array(ringCount);
  const rHgt = new Float32Array(ringCount);
  const rWobA = new Float32Array(ringCount);
  const rWobF = new Float32Array(ringCount);
  const rWobP = new Float32Array(ringCount);
  const rPulA = new Float32Array(ringCount);
  const rPulF = new Float32Array(ringCount);
  const rPulP = new Float32Array(ringCount);
  const rCol = new Float32Array(ringCount * 3);
  const rSize = new Float32Array(ringCount);
  const rSeed = new Float32Array(ringCount);

  const rRng = (() => { let s = 7919; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  const white = new THREE.Color(1.0, 0.92, 0.78);
  const orange = new THREE.Color(1.0, 0.60, 0.28);
  const purple = new THREE.Color(0.72, 0.44, 0.86);
  const cTmp = new THREE.Color();
  for (let i = 0; i < ringCount; i++) {
    const u = Math.pow(rRng(), 0.85);
    rRad[i] = rInner + (rOuter - rInner) * u;
    rAng[i] = rRng() * TAU;
    rHgt[i] = (rRng() - 0.5) * 7.0;
    rWobA[i] = 1.5 + rRng() * 4.5;
    rWobF[i] = 0.4 + rRng() * 1.2;
    rWobP[i] = rRng() * TAU;
    rPulA[i] = 0.5 + rRng() * 2.5;
    rPulF[i] = 0.25 + rRng() * 0.9;
    rPulP[i] = rRng() * TAU;
    // inner white-hot -> mid orange-red -> outer faint purple
    const t1 = Math.min(1, u * 2.2);
    const t2 = Math.min(1, Math.max(0, (u - 0.45) * 1.8));
    cTmp.copy(white).lerp(orange, t1).lerp(purple, t2);
    const bright = 1.0 - u * 0.5;
    rCol[i * 3] = cTmp.r * bright;
    rCol[i * 3 + 1] = cTmp.g * bright;
    rCol[i * 3 + 2] = cTmp.b * bright;
    rSize[i] = 0.9 + rRng() * 1.7;
    rSeed[i] = rRng();
  }

  const ringGeo = new THREE.BufferGeometry();
  ringGeo.setAttribute('position', new THREE.BufferAttribute(ringPos, 3).setUsage(THREE.DynamicDrawUsage));
  ringGeo.setAttribute('aColor', new THREE.BufferAttribute(rCol, 3));
  ringGeo.setAttribute('aSize', new THREE.BufferAttribute(rSize, 1));
  ringGeo.setAttribute('aSeed', new THREE.BufferAttribute(rSeed, 1));
  const ringMat = new THREE.ShaderMaterial({
    vertexShader: RING_VERTEX,
    fragmentShader: commonPrefix + '\n' + RING_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const ring = new THREE.Points(ringGeo, ringMat);
  ring.frustumCulled = false;
  ring.renderOrder = 5;
  group.add(ring);

  const writeRingPositions = (time) => {
    const pre = (time / 120) * TAU;
    const cp = Math.cos(pre), sp = Math.sin(pre);
    for (let i = 0; i < ringCount; i++) {
      const rad = rRad[i] + Math.sin(time * rPulF[i] + rPulP[i]) * rPulA[i];
      const ang = rAng[i] + time * kOmega * Math.pow(rRad[i], -1.5);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const hgt = rHgt[i] + Math.sin(time * rWobF[i] + rWobP[i]) * rWobA[i];
      const x0 = (bUx * ca + bVx * sa) * rad;
      const y0 = (bUy * ca + bVy * sa) * rad + hgt;
      const z0 = (bUz * ca + bVz * sa) * rad;
      ringPos[i * 3] = x0 * cp + z0 * sp;
      ringPos[i * 3 + 1] = y0;
      ringPos[i * 3 + 2] = -x0 * sp + z0 * cp;
    }
    ringGeo.attributes.position.needsUpdate = true;
  };
  writeRingPositions(0);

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
    const dist = coreR * (1.6 + jRng() * 9.0);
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

  disposables.push(starGeo, starMat, spikeGeo, spikeMat, ringGeo, ringMat, jetGeo, jetMat);

  // precession axis state
  const axis = new THREE.Quaternion();

  const api = {
    object3D: group,
    drawCalls: 4,
    setPixelRatio(v) {
      const pr = Math.max(1, v || 1);
      ringMat.uniforms.uPixelRatio.value = pr;
      jetMat.uniforms.uPixelRatio.value = pr;
    },
    update(dt, time) {
      const pulse = 0.5 + 0.5 * Math.sin((time / 12) * TAU); // 12s pulse
      starMat.uniforms.uTime.value = time;
      starMat.uniforms.uPulse.value = pulse;
      spikeMat.uniforms.uTime.value = time;
      ringMat.uniforms.uTime.value = time;
      jetMat.uniforms.uTime.value = time;

      writeRingPositions(time);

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
