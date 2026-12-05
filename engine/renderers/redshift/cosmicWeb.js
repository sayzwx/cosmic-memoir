import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const TAU = Math.PI * 2;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Deterministic cosmic-web topology v2 — real 3D tubular filaments.
// Each filament is a tube with radius 30-90 (virtual), long enough to fly through,
// bending gently so the web never reads as a flat starburst.
export function buildWebTopology(options = {}) {
  const filamentCount = options.filamentCount ?? 10;
  const rand = makeRng(options.seed ?? 20240805);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const filaments = [];

  for (let i = 0; i < filamentCount; i++) {
    const y = 1 - (i / Math.max(1, filamentCount - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const dir = new THREE.Vector3(Math.cos(theta) * radius, y * 0.72, Math.sin(theta) * radius).normalize();
    // Long tubes: 6000-14000 units, room to fly between and along them.
    const length = 6000 + rand() * 8000;
    // Tube radius tapers from the core outward (visualised per-segment).
    const tubeRadius = 30 + rand() * 60;
    const wavePhase = rand() * TAU;
    const waveFreq = 0.9 + rand() * 0.9;
    const waveAmp = 3.0 + rand() * 5.0;
    const waveVel = 0.7 + rand() * 0.5;
    const bendAxis = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1)
      .normalize()
      .cross(dir)
      .normalize();
    const bend = (rand() * 2 - 1) * 0.14;

    const nodes = [];
    const nodeCount = 3 + Math.floor(rand() * 5);
    for (let n = 0; n < nodeCount; n++) {
      const t = (n + 1) / (nodeCount + 1) + (rand() - 0.5) * 0.06;
      nodes.push({
        t: Math.min(0.97, Math.max(0.06, t)),
        // Galaxy disc scale: 60-260 units
        discRadius: 60 + rand() * 200,
        galaxyType: rand(),
        tilt: rand() * Math.PI * 0.34,
        spinPeriod: 100 + rand() * 200,
        phase: rand() * TAU,
        seed: rand()
      });
    }

    filaments.push({
      index: i,
      dir,
      length,
      tubeRadius,
      wavePhase,
      waveFreq,
      waveAmp,
      waveVel,
      bendAxis,
      bend,
      nodes,
      seed: rand()
    });
  }

  const topology = {
    filaments,
    coreRadius: 78,
    // Slow whole-web rotation around the core, period 400s.
    angleAt(time = 0) {
      return (time / 400) * TAU;
    },
    rotatePoint(p, time = 0, out = p) {
      const a = topology.angleAt(time);
      const ca = Math.cos(a), sa = Math.sin(a);
      out.set(p.x * ca - p.z * sa, p.y, p.x * sa + p.z * ca);
      return out;
    },
    // Sample a point along a filament: static bend + a travelling wave front
    // (pinned at the core, propagating outward like a plucked string).
    pointAt(filament, t, time = 0, out = new THREE.Vector3()) {
      const d = filament.length * t;
      out.copy(filament.dir).multiplyScalar(d);
      out.addScaledVector(filament.bendAxis, filament.bend * d * t);
      const wave = Math.sin(t * filament.waveFreq * TAU + filament.wavePhase - time * filament.waveVel);
      const envelope = Math.sin(Math.min(1, t) * Math.PI);
      out.addScaledVector(filament.bendAxis, wave * filament.waveAmp * envelope);
      topology.rotatePoint(out, time, out);
      return out;
    },
    tangentAt(filament, t, time = 0) {
      const eps = 0.004;
      const a = topology.pointAt(filament, Math.max(0, t - eps), time, tmpA);
      const b = topology.pointAt(filament, Math.min(1, t + eps), time, tmpB);
      return b.sub(a).normalize();
    }
  };

  // Junction for the golden-era lens node: two filaments crossing.
  topology.junction = { a: filaments[3 % filaments.length], b: filaments[7 % filaments.length], tA: 0.42, tB: 0.38 };

  return topology;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

// ---------------- shared GLSL helpers (appended after commonPrefix) ----------------

const WEB_GLSL = `
  // Filament colour along the tube: near-core gold-orange -> mid pink-purple -> far blue-white.
  vec3 cm_filamentPalette(float t) {
    vec3 gold = vec3(1.00, 0.78, 0.34);
    vec3 orange = vec3(1.00, 0.46, 0.16);
    vec3 pink = vec3(0.86, 0.44, 0.72);
    vec3 purple = vec3(0.52, 0.38, 0.88);
    vec3 blue = vec3(0.60, 0.78, 1.00);
    vec3 indigo = vec3(0.36, 0.42, 0.92);
    float e = smoothstep(0.0, 0.16, t);
    vec3 c = mix(orange, gold, 1.0 - e);
    c = mix(c, pink, smoothstep(0.16, 0.30, t));
    c = mix(c, purple, smoothstep(0.34, 0.55, t));
    c = mix(c, blue, smoothstep(0.58, 0.78, t));
    c = mix(c, indigo, smoothstep(0.80, 0.97, t));
    return c;
  }
`;

// ---------------- tube filament ----------------

const TUBE_VERTEX = `
  attribute float aT;
  uniform float uTime;
  uniform float uWaveAmp;
  uniform float uWaveFreq;
  uniform float uWavePhase;
  uniform float uWaveVel;
  uniform vec3 uWaveDir;
  varying float vT;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vDist;

  void main() {
    vT = aT;
    float wave = sin(aT * uWaveFreq * 6.28318 + uWavePhase - uTime * uWaveVel);
    float envelope = sin(clamp(aT, 0.0, 1.0) * 3.14159);
    vec3 displaced = position + uWaveDir * (wave * uWaveAmp * envelope);

    vec4 mv = modelViewMatrix * vec4(displaced, 1.0);
    vNormalW = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    vDist = max(0.001, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const TUBE_FRAGMENT = `
  uniform float uTime;
  varying float vT;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vDist;

  void main() {
    vec3 base = cm_filamentPalette(vT);
    float nd = max(0.0, dot(vNormalW, vViewDir));
    // Volume body: bright near the axis, dimmer toward the silhouette.
    float body = pow(1.0 - abs(nd), 1.4);
    // Ionisation rim: the silhouette edge glows hotter.
    float rim = pow(1.0 - abs(nd), 4.5) * 1.9;
    // Slow internal material flow (continuous, no discrete beads).
    float flow = cm_fbm6(vec2(vT * 40.0 - uTime * 0.18, vT * 7.0 + uTime * 0.05));
    // Near-core boost is gentle: the layered core shell owns the centre, the
    // filament must never stack into a white bloom where the tubes converge.
    float coreLight = smoothstep(0.30, 0.0, vT) * 0.5;

    vec3 col = base * (0.34 + body * 0.5 + flow * 0.22) * (0.55 + coreLight);
    col += vec3(1.0, 0.92, 0.78) * rim * 0.55 * (0.5 + coreLight * 0.6);
    col += base * 0.10;

    // Ends dissolve into the dark, never a hard cut. Near the core the filament
    // hands off to the layered core shell instead of stacking onto it.
    float fade = smoothstep(1.0, 0.86, vT) * smoothstep(0.0, 0.12, vT);
    float alpha = clamp((0.28 + body * 0.5 + rim * 0.4) * fade * mix(1.0, 0.35, smoothstep(6000.0, 16000.0, vDist)), 0.0, 1.0);
    if (alpha < 0.012) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// ---------------- surface star particles ----------------

const PARTICLE_VERTEX = `
  attribute float aT;
  attribute float aSeed;
  attribute vec3 aColor;
  attribute float aSize;
  uniform float uTime;
  uniform float uWaveAmp;
  uniform float uWaveFreq;
  uniform float uWavePhase;
  uniform float uWaveVel;
  uniform vec3 uWaveDir;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vSeed;
  varying float vT;

  void main() {
    vT = aT;
    vColor = aColor;
    vSeed = aSeed;
    float wave = sin(aT * uWaveFreq * 6.28318 + uWavePhase - uTime * uWaveVel);
    float envelope = sin(clamp(aT, 0.0, 1.0) * 3.14159);
    vec3 displaced = position + uWaveDir * (wave * uWaveAmp * envelope);

    vec4 mv = modelViewMatrix * vec4(displaced, 1.0);
    float dist = max(0.001, -mv.z);
    // Size: 1.2-3px world-projected, never smaller than ~1px.
    float size = aSize * uPixelRatio * (300.0 / max(dist, 1.0));
    gl_PointSize = clamp(size, 1.0, 5.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const PARTICLE_FRAGMENT = `
  uniform float uTime;
  varying vec3 vColor;
  varying float vSeed;
  varying float vT;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    float core = smoothstep(1.0, 0.0, r);
    float halo = smoothstep(1.0, 0.35, r) * 0.45;
    float twinkle = 0.72 + 0.28 * sin(uTime * (1.2 + fract(vSeed * 37.0) * 2.4) + vSeed * 57.0);
    float alpha = (core + halo) * twinkle;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(vColor * (1.0 + core * 0.8), alpha);
  }
`;

// ---------------- module ----------------

export function createCosmicWeb(options = {}) {
  const topology = options.topology;
  const commonPrefix = options.commonPrefix || '';
  const quality = options.quality === 'low' || options.quality === 'medium' ? options.quality : 'high';
  const group = new THREE.Group();
  group.name = 'cosmicWeb';
  const disposables = [];

  const tubeSegs = quality === 'low' ? 40 : quality === 'medium' ? 52 : 64;
  const tubeRing = quality === 'low' ? 6 : 8;
  const perFilParticles = quality === 'low' ? 1400 : quality === 'medium' ? 2400 : 4200;

  const tubeMeshes = [];
  const tubeUniforms = [];
  const particleMeshes = [];
  const particleUniforms = [];
  // Twin-strand rendering: each filament draws a main tube + a parallel twin
  // tube (laterally offset, phase-shifted wave) with its own particle layer.
  const drawCalls = topology.filaments.length * 4;

  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const offsetDir = new THREE.Vector3();

  // Build one strand: tube along the bent centreline shifted by `offset`,
  // particles hugging the strand's own radius profile.
  const buildStrand = (fil, offset, phaseShift, radiusScale, particleScale, seedOffset) => {
    // ---- tube geometry along the offset centreline (t=0..1), radius tapered by t ----
    const pts = [];
    for (let s = 0; s <= tubeSegs; s++) {
      const t = s / tubeSegs;
      const p = topology.pointAt(fil, t, 0, new THREE.Vector3());
      p.add(offset);
      pts.push(p);
    }
    const taper = (t) => fil.tubeRadius * radiusScale * (1.5 - 0.85 * t);
    const tubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), tubeSegs, 1, tubeRing, false);
    // Re-map: radius per vertex from taper(u along the tube); store aT + wave direction.
    const pos = tubeGeo.attributes.position;
    const uv = tubeGeo.attributes.uv;
    const count = pos.count;
    const aT = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const t = uv.getX(i);
      aT[i] = t;
      // radial direction of this vertex around the centreline (unit radius)
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      tmp.copy(fil.dir);
      tmp2.set(px, py, pz);
      const along = tmp2.dot(tmp);
      tmp2.addScaledVector(tmp, -along).normalize();
      if (tmp2.lengthSq() < 1e-6) tmp2.set(1, 0, 0);
      // centreline point = vertex - unit radial; then re-radius with taper
      const cx = px - tmp2.x, cy = py - tmp2.y, cz = pz - tmp2.z;
      const rr = taper(t);
      pos.setXYZ(i, cx + tmp2.x * rr, cy + tmp2.y * rr, cz + tmp2.z * rr);
    }
    tubeGeo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    tubeGeo.computeVertexNormals();

    const tubeMat = new THREE.ShaderMaterial({
      vertexShader: TUBE_VERTEX,
      fragmentShader: commonPrefix + '\n' + WEB_GLSL + '\n' + TUBE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uWaveAmp: { value: fil.waveAmp },
        uWaveFreq: { value: fil.waveFreq },
        uWavePhase: { value: fil.wavePhase + phaseShift },
        uWaveVel: { value: fil.waveVel },
        uWaveDir: { value: fil.bendAxis.clone().normalize() }
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.frustumCulled = false;
    tube.renderOrder = 2;
    group.add(tube);
    tubeMeshes.push(tube);
    tubeUniforms.push(tubeMat.uniforms);
    disposables.push(tubeGeo, tubeMat);

    // ---- surface star particles ----
    const pCount = Math.max(240, Math.round(perFilParticles * particleScale));
    const pPos = new Float32Array(pCount * 3);
    const pT = new Float32Array(pCount);
    const pSeed = new Float32Array(pCount);
    const pColor = new Float32Array(pCount * 3);
    const pSize = new Float32Array(pCount);

    const rand = makeRng((options.seed ?? 20240805) + fil.index * 7919 + seedOffset);
    const palette = [
      new THREE.Color(1.0, 0.78, 0.34),
      new THREE.Color(1.0, 0.46, 0.16),
      new THREE.Color(0.86, 0.44, 0.72),
      new THREE.Color(0.52, 0.38, 0.88),
      new THREE.Color(0.60, 0.78, 1.0),
      new THREE.Color(0.36, 0.42, 0.92)
    ];
    const cTmp = new THREE.Color();
    const pCenter = new THREE.Vector3();
    const b1 = new THREE.Vector3();
    const b2 = new THREE.Vector3();

    for (let i = 0; i < pCount; i++) {
      // Density bias: more particles near the core, thinning toward the end.
      // The layer starts at the core-shell surface (t=0.05), never inside it,
      // so the tube convergence region cannot bloom white.
      const u = rand();
      const t = 0.05 + Math.pow(u, 0.72) * 0.95;
      pT[i] = t;
      topology.pointAt(fil, t, 0, pCenter);
      pCenter.add(offset);
      // Radial bias: dense near the axis, sparse at the surface.
      const r1 = rand(), r2 = rand();
      const gauss = Math.sqrt(-2 * Math.log(1e-6 + r1)) * Math.cos(TAU * r2);
      const radial = Math.min(1, Math.abs(gauss) * 0.62);
      const ang = rand() * TAU;
      up.set(0, 1, 0);
      if (Math.abs(fil.dir.dot(up)) > 0.92) up.set(1, 0, 0);
      b1.crossVectors(fil.dir, up).normalize();
      b2.crossVectors(b1, fil.dir).normalize();
      const r = radial * taper(t);
      pPos[i * 3] = pCenter.x + (Math.cos(ang) * b1.x + Math.sin(ang) * b2.x) * r;
      pPos[i * 3 + 1] = pCenter.y + (Math.cos(ang) * b1.y + Math.sin(ang) * b2.y) * r;
      pPos[i * 3 + 2] = pCenter.z + (Math.cos(ang) * b1.z + Math.sin(ang) * b2.z) * r;
      pSeed[i] = rand();
      // colour along the filament palette + per-particle scatter
      const tf = Math.min(0.999, Math.max(0, t));
      const seg = tf * 5;
      const segI = Math.min(4, Math.floor(seg));
      const f = seg - segI;
      cTmp.copy(palette[segI]).lerp(palette[segI + 1], f);
      const scatter = 0.88 + rand() * 0.24;
      pColor[i * 3] = cTmp.r * scatter;
      pColor[i * 3 + 1] = cTmp.g * scatter;
      pColor[i * 3 + 2] = cTmp.b * scatter;
      pSize[i] = 1.1 + rand() * 2.2;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('aT', new THREE.BufferAttribute(pT, 1));
    pGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1));
    pGeo.setAttribute('aColor', new THREE.BufferAttribute(pColor, 3));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));

    const pMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: commonPrefix + '\n' + PARTICLE_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uWaveAmp: { value: fil.waveAmp },
        uWaveFreq: { value: fil.waveFreq },
        uWavePhase: { value: fil.wavePhase + phaseShift },
        uWaveVel: { value: fil.waveVel },
        uWaveDir: { value: fil.bendAxis.clone().normalize() },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const particles = new THREE.Points(pGeo, pMat);
    particles.frustumCulled = false;
    particles.renderOrder = 3;
    group.add(particles);
    particleMeshes.push(particles);
    particleUniforms.push(pMat.uniforms);
    disposables.push(pGeo, pMat);
  };

  for (const fil of topology.filaments) {
    // local perpendicular of the centreline: cross((0,1,0), dir)
    up.set(0, 1, 0);
    if (Math.abs(fil.dir.dot(up)) > 0.92) up.set(1, 0, 0);
    offsetDir.crossVectors(up, fil.dir).normalize();
    const off = offsetDir.clone().multiplyScalar(fil.tubeRadius * 0.6);
    // main strand on the centreline, twin strand offset laterally with a
    // phase-shifted wave and a thinner tube (braided pair along one centreline)
    buildStrand(fil, new THREE.Vector3(), 0, 1, 1, 0);
    buildStrand(fil, off, Math.PI * 0.5, 0.7, 0.45, 100003);
  }

  const api = {
    object3D: group,
    topology,
    drawCalls,
    setPixelRatio(v) {
      for (const u of particleUniforms) u.uPixelRatio.value = Math.max(1, v || 1);
    },
    update(dt, time) {
      for (const u of tubeUniforms) u.uTime.value = time;
      for (const u of particleUniforms) u.uTime.value = time;
      void dt;
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      tubeMeshes.length = 0;
      particleMeshes.length = 0;
      group.removeFromParent();
    }
  };

  return api;
}
