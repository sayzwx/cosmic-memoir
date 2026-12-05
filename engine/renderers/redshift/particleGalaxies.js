import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// ============================================================
// particleGalaxies — 3D particle galaxies riding the cosmic web.
//   spiral    : density-wave arms, 4000 stars, disc tilt + slow spin
//   elliptical: spheroidal, dense core, shell ripples
//   irregular : scattered + starburst clusters
// Stellar populations tinted by recessional redshift:
//   near (z<0.5) blue-white young stars, mid (0.5-2) gold, far (>=2) deep red.
// ============================================================

const TAU = Math.PI * 2;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const STAR_VERTEX = `
  attribute float aSeed;
  attribute vec3 aColor;
  attribute float aSize;
  uniform float uTime;
  uniform float uSpin;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vSeed;

  void main() {
    vColor = aColor;
    vSeed = aSeed;
    // disc spin around local Z (galaxy is built flat in XY, tilted by parent)
    float ca = cos(uSpin);
    float sa = sin(uSpin);
    vec3 p = position;
    vec3 spun = vec3(p.x * ca - p.y * sa, p.x * sa + p.y * ca, p.z);

    vec4 mv = modelViewMatrix * vec4(spun, 1.0);
    float dist = max(0.001, -mv.z);
    float size = aSize * uPixelRatio * (240.0 / max(dist, 1.0));
    gl_PointSize = clamp(size, 1.0, 5.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const STAR_FRAGMENT = `
  uniform float uTime;
  varying vec3 vColor;
  varying float vSeed;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    float core = smoothstep(0.55, 0.0, r);
    float halo = smoothstep(1.0, 0.35, r) * 0.35;
    float twinkle = 0.75 + 0.25 * sin(uTime * (1.0 + fract(vSeed * 31.0) * 2.0) + vSeed * 43.0);
    float alpha = (core + halo) * twinkle;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(vColor * (1.0 + core * 0.85), alpha);
  }
`;

// stellar palette per redshift band
function populationColor(z, rng, c = new THREE.Color()) {
  if (z < 0.5) {
    // young blue population
    c.setRGB(0.62 + rng() * 0.2, 0.78 + rng() * 0.16, 0.96 + rng() * 0.04);
    if (rng() < 0.12) c.setRGB(0.85, 0.92, 1.0); // hot blue giants
  } else if (z < 2.0) {
    c.setRGB(1.0, 0.72 + rng() * 0.18, 0.30 + rng() * 0.2);
    if (rng() < 0.08) c.setRGB(1.0, 0.95, 0.8);
  } else {
    // old red-dwarf population
    c.setRGB(0.92 + rng() * 0.06, 0.30 + rng() * 0.12, 0.14 + rng() * 0.1);
    if (rng() < 0.05) c.setRGB(1.0, 0.55, 0.35);
  }
  return c;
}

function buildGalaxyStars(type, count, rng, z) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const size = new Float32Array(count);
  const c = new THREE.Color();

  const addStar = (x, y, zz, s) => {
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = zz;
    populationColor(z, rng, c);
    const v = 0.75 + rng() * 0.55;
    col[i * 3] = c.r * v;
    col[i * 3 + 1] = c.g * v;
    col[i * 3 + 2] = c.b * v;
    seed[i] = rng();
    size[i] = s;
    i++;
  };

  let i = 0;
  if (type < 0.5) {
    // ---- spiral: density-wave arms ----
    const arms = 2;
    const coils = 1.4 + rng() * 0.6;
    for (let k = 0; k < count; k++) {
      const r = Math.pow(rng(), 0.6);
      if (r < 0.03) { addStar(0, 0, 0, 1.6); continue; }
      // arm membership: 78% on arms, 22% smooth inter-arm haze
      if (rng() < 0.78) {
        const arm = Math.floor(rng() * arms);
        const base = (arm * TAU) / arms + coils * r * TAU;
        const gauss = Math.sqrt(-2 * Math.log(1e-6 + rng())) * Math.cos(TAU * rng());
        const scatter = gauss * (0.05 + 0.22 * (1 - r));
        const a = base + scatter;
        const thickness = (0.03 + 0.05 * (1 - r)) * gauss * 0.5;
        addStar(Math.cos(a) * r, thickness, Math.sin(a) * r, 1.0 + rng() * 1.4);
      } else {
        const a = rng() * TAU;
        const thickness = (rng() - 0.5) * 0.08;
        addStar(Math.cos(a) * r, thickness, Math.sin(a) * r, 0.8 + rng());
      }
    }
  } else if (type < 0.8) {
    // ---- elliptical: r^1/4 profile + shell ripples ----
    for (let k = 0; k < count; k++) {
      const r = Math.pow(rng(), 0.55);
      const theta = Math.acos(2 * rng() - 1);
      const phi = rng() * TAU;
      // shell ripples: small radius clumping (merger remnants)
      const ripple = 1.0 + 0.06 * Math.sin(r * 34.0 + rng() * 6.0);
      const rr = r * ripple;
      const x = rr * Math.sin(theta) * Math.cos(phi);
      const y = rr * Math.cos(theta);
      const zz = rr * Math.sin(theta) * Math.sin(phi);
      addStar(x, y, zz, 0.8 + (1 - rr) * 1.2 + rng());
    }
  } else {
    // ---- irregular: scattered + starburst clumps ----
    const clumps = 3 + Math.floor(rng() * 3);
    const clumpCenters = [];
    for (let cI = 0; cI < clumps; cI++) {
      clumpCenters.push({ x: (rng() - 0.5) * 1.6, y: (rng() - 0.5) * 0.5, z: (rng() - 0.5) * 1.2, s: 0.12 + rng() * 0.2 });
    }
    for (let k = 0; k < count; k++) {
      if (k < count * 0.42 && clumpCenters.length) {
        const cl = clumpCenters[Math.floor(rng() * clumpCenters.length)];
        const gx = Math.sqrt(-2 * Math.log(1e-6 + rng())) * Math.cos(TAU * rng());
        const gy = Math.sqrt(-2 * Math.log(1e-6 + rng())) * Math.sin(TAU * rng());
        const gz = Math.sqrt(-2 * Math.log(1e-6 + rng())) * Math.cos(TAU * rng() + 1.0);
        const s = cl.s;
        // starburst: brighter, hotter stars
        const hot = rng() < 0.3;
        addStar(cl.x + gx * s, cl.y + gy * s * 0.7, cl.z + gz * s, (hot ? 1.8 : 1.1) + rng());
        if (hot) { const li = (i - 1) * 3; col[li] = 0.9; col[li + 1] = 0.95; col[li + 2] = 1.0; }
      } else {
        const r = Math.pow(rng(), 0.75);
        const theta = Math.acos(2 * rng() - 1);
        const phi = rng() * TAU;
        const x = r * Math.sin(theta) * Math.cos(phi);
        const y = r * Math.cos(theta) * 0.6;
        const zz = r * Math.sin(theta) * Math.sin(phi);
        addStar(x, y, zz, 0.7 + rng() * 1.2);
      }
    }
  }

  return { pos, col, seed, size, count: i };
}

export function createParticleGalaxies(options = {}) {
  const topology = options.topology;
  const commonPrefix = options.commonPrefix || '';
  const quality = options.quality === 'low' ? 'low' : options.quality === 'medium' ? 'medium' : 'high';
  const group = new THREE.Group();
  group.name = 'particleGalaxies';
  const disposables = [];

  const scaleCount = quality === 'low' ? 0.35 : quality === 'medium' ? 0.6 : 1;
  const SPIRAL = Math.round(4200 * scaleCount);
  const ELLIP = Math.round(2400 * scaleCount);
  const IRREG = Math.round(1600 * scaleCount);

  const galaxyList = [];
  let drawCalls = 0;

  const tmp = new THREE.Vector3();
  const rotX = new THREE.Quaternion();

  for (const fil of topology.filaments) {
    for (const node of fil.nodes) {
      const rng = makeRng(Math.round(node.seed * 1e9) + fil.index * 104729);
      const z = Math.min(3.0, node.t * 2.6 + 0.12);
      const type = node.galaxyType;
      const count = type < 0.5 ? SPIRAL : type < 0.8 ? ELLIP : IRREG;
      const stars = buildGalaxyStars(type, count, rng, z);

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(stars.pos, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(stars.seed, 1));
      geo.setAttribute('aColor', new THREE.BufferAttribute(stars.col, 3));
      geo.setAttribute('aSize', new THREE.BufferAttribute(stars.size, 1));

      const spinPeriod = node.spinPeriod || 180;
      const mat = new THREE.ShaderMaterial({
        vertexShader: STAR_VERTEX,
        fragmentShader: commonPrefix + '\n' + STAR_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uSpin: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });

      const mesh = new THREE.Points(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      // galaxy group holds the disc tilt; spin happens in the shader around local Z
      const holder = new THREE.Group();
      rotX.setFromAxisAngle(new THREE.Vector3(1, 0, 0), node.tilt || 0);
      holder.quaternion.copy(rotX);
      holder.add(mesh);
      group.add(holder);

      galaxyList.push({
        holder,
        mesh,
        mat,
        fil,
        node,
        spinPeriod,
        geo
      });
      disposables.push(geo, mat);
      drawCalls++;
    }
  }

  const api = {
    object3D: group,
    drawCalls,
    galaxyCount: galaxyList.length,
    setPixelRatio(v) {
      for (const g of galaxyList) g.mat.uniforms.uPixelRatio.value = Math.max(1, v || 1);
    },
    update(dt, time) {
      for (const g of galaxyList) {
        topology.pointAt(g.fil, g.node.t, time, tmp);
        g.holder.position.copy(tmp);
        g.mat.uniforms.uTime.value = time;
        g.mat.uniforms.uSpin.value = (time / g.spinPeriod) * TAU;
      }
      void dt;
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      galaxyList.length = 0;
      group.removeFromParent();
    }
  };

  return api;
}
