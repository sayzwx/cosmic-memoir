import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const TAU = Math.PI * 2;
const rand = (min, max) => min + Math.random() * (max - min);

// Hubble constant for the scene: recession rate grows with distance from the core.
const H0 = 0.014;

// Screen-space floor for redshifted galaxies. A 55-deg vertical FOV over ~900px means
// one pixel spans roughly (2*tan(27.5deg)/900) ~= 0.00116 world units per unit of distance.
// Far galaxies are geometrically compressed by redshift; without this floor their
// cross-section drops below a pixel and the whole deep-red population disappears.
const PX_TO_WORLD = 0.00116;
const MIN_THREAD_PX = 1.6;

const SHARED_VERTEX = `
  attribute float aRedshift;
  attribute float aSeed;
  attribute vec3 aTint;
  varying vec3 vLocal;
  varying float vZ;
  varying float vSeed;
  varying vec3 vTint;
  varying float vViewDist;
  void main() {
    vLocal = position;
    vZ = aRedshift;
    vSeed = aSeed;
    vTint = aTint;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    vViewDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

// Spiral: crisp logarithmic arms, HII knots, dark dust lane. Rendered from undeformed local
// coords so the instance's non-uniform scale performs the actual geometric elongation.
const SPIRAL_FRAGMENT = `
  uniform float uTime;
  varying vec3 vLocal;
  varying float vZ;
  varying float vSeed;
  varying vec3 vTint;
  varying float vViewDist;

  float cm_fbm6(vec2 p);

  void main() {
    vec2 p = vLocal.xy;
    float r = length(p);
    if (r > 1.0) discard;
    float a = atan(p.y, p.x);

    float spin = uTime * (0.22 + vSeed * 0.16);
    float arms = 2.0 + floor(vSeed * 2.9);
    float twist = 3.1;
    float phase = a * arms + log(max(r, 0.04)) * twist * arms - spin * arms;
    float arm = pow(max(0.0, cos(phase)), 5.0);
    arm *= smoothstep(1.0, 0.14, r) * smoothstep(0.03, 0.2, r);

    float bulge = smoothstep(0.2, 0.0, r);
    float disc = smoothstep(1.0, 0.2, r) * 0.28;

    // dust lane: dark band tracing just inside the arms
    float dust = pow(max(0.0, cos(phase + 0.55)), 8.0) * smoothstep(0.9, 0.2, r);
    // HII knots along the arms
    float knots = cm_fbm6(vec2(phase * 1.6, r * 9.0 + vSeed * 20.0));
    float hii = smoothstep(0.68, 0.95, knots) * arm;

    vec3 blueWhite = vec3(0.74, 0.87, 1.0);
    vec3 hot = vec3(1.0, 0.99, 0.95);
    vec3 hiiCol = vec3(0.45, 0.83, 1.0);
    vec3 col = vTint * (disc * 0.9 + arm * 1.15);
    col = mix(col, blueWhite * 1.15, arm * 0.55);
    col = mix(col, hot, bulge * 0.92);
    col += hiiCol * hii * 0.85;
    col *= (1.0 - dust * 0.45);

    float alpha = clamp(arm * 0.92 + bulge * 1.05 + disc, 0.0, 1.0);
    alpha *= (1.0 - dust * 0.35);
    // high-redshift instances dim as they stretch away
    alpha *= mix(1.0, 0.55, smoothstep(0.4, 2.2, vZ));
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Elliptical: smooth concentric shells, gold. Lens flattening comes from instance scale.
const ELLIPTICAL_FRAGMENT = `
  uniform float uTime;
  varying vec3 vLocal;
  varying float vZ;
  varying float vSeed;
  varying vec3 vTint;

  void main() {
    float r = length(vLocal);
    if (r > 1.0) discard;
    float core = smoothstep(0.34, 0.0, r);
    // discrete shells -> "surface with shells", crisp not blurry
    float shells = 0.5 + 0.5 * cos(r * 13.0 - uTime * 0.25 + vSeed * 6.0);
    shells *= smoothstep(1.0, 0.16, r);
    float body = smoothstep(1.0, 0.1, r);

    vec3 gold = vec3(1.0, 0.82, 0.42);
    vec3 hot = vec3(1.0, 0.96, 0.86);
    vec3 col = vTint * (body * 0.72 + shells * 0.42);
    col = mix(col, gold, 0.4);
    col = mix(col, hot, core * 0.85);

    float alpha = clamp(body * 0.62 + core * 0.9 + shells * 0.22, 0.0, 1.0);
    alpha *= mix(1.0, 0.6, smoothstep(0.8, 2.6, vZ));
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Compact far galaxy: deep red clump. This is the ONE允许 blur — physical redshift smearing.
const COMPACT_FRAGMENT = `
  uniform float uTime;
  varying vec3 vLocal;
  varying float vZ;
  varying float vSeed;
  varying vec3 vTint;

  void main() {
    float r = length(vLocal);
    if (r > 1.0) discard;
    // soft falloff = physical redshift smear, intentional
    float clump = exp(-r * r * 3.1);
    float flick = 0.86 + 0.14 * sin(uTime * 0.7 + vSeed * 30.0);
    vec3 deepRed = vec3(1.0, 0.29, 0.20);
    vec3 col = mix(vTint, deepRed, smoothstep(1.6, 3.2, vZ));
    float alpha = clamp(clump * flick, 0.0, 1.0) * 0.95;
    if (alpha < 0.006) discard;
    gl_FragColor = vec4(col * (0.8 + clump * 0.6), alpha);
  }
`;

function makeSpiralDiscGeometry(radialSegments = 56, rings = 9) {
  // Real vertex mesh (not a quad) so geometric stretch deforms actual geometry.
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const indices = [];
  verts.push(0, 0, 0);
  for (let ring = 1; ring <= rings; ring++) {
    const r = ring / rings;
    for (let s = 0; s < radialSegments; s++) {
      const a = (s / radialSegments) * TAU;
      // slight thickness so the disc reads as 3D when viewed edge-on
      verts.push(Math.cos(a) * r, Math.sin(a) * r, Math.sin(a * 3.0) * 0.035 * r);
    }
  }
  for (let s = 0; s < radialSegments; s++) {
    const next = (s + 1) % radialSegments;
    indices.push(0, 1 + s, 1 + next);
  }
  for (let ring = 1; ring < rings; ring++) {
    const base = 1 + (ring - 1) * radialSegments;
    const nextBase = 1 + ring * radialSegments;
    for (let s = 0; s < radialSegments; s++) {
      const next = (s + 1) % radialSegments;
      indices.push(base + s, nextBase + s, base + next);
      indices.push(nextBase + s, nextBase + next, base + next);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function buildClass(geometry, fragment, capacity, commonPrefix) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SHARED_VERTEX,
    fragmentShader: commonPrefix + '\n' + fragment,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const mesh = new THREE.InstancedMesh(geometry, mat, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const redshift = new Float32Array(capacity);
  const seeds = new Float32Array(capacity);
  const tint = new Float32Array(capacity * 3);
  geometry.setAttribute('aRedshift', new THREE.InstancedBufferAttribute(redshift, 1));
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
  return { mesh, mat, geometry, redshift, seeds, tint, count: 0 };
}

export function createRecessionGalaxies(options = {}) {
  const topology = options.topology;
  const commonPrefix = options.commonPrefix || '';
  const perNode = options.perNode ?? 1;
  const group = new THREE.Group();
  group.name = 'recessionGalaxies';

  // Build the galaxy roster from filament secondary nodes.
  const entries = [];
  for (const fil of topology.filaments) {
    for (const node of fil.nodes) {
      const n = Math.max(1, Math.min(3, Math.round(node.galaxies * perNode)));
      for (let k = 0; k < n; k++) {
        entries.push({
          fil,
          t: node.t + (k - (n - 1) * 0.5) * 0.022,
          baseT: node.t,
          offset: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1))
            .normalize()
            .multiplyScalar(node.radius * rand(1.6, 3.4)),
          size: rand(0.85, 1.35),
          seed: Math.random(),
          spinAxis: new THREE.Vector3(rand(-0.35, 0.35), 1, rand(-0.35, 0.35)).normalize(),
          tilt: rand(0, TAU),
          tiltAxis: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize()
        });
      }
    }
  }

  const capacity = entries.length;
  const spiral = buildClass(makeSpiralDiscGeometry(), SPIRAL_FRAGMENT, capacity, commonPrefix);
  const elliptical = buildClass(new THREE.IcosahedronGeometry(1, 3), ELLIPTICAL_FRAGMENT, capacity, commonPrefix);
  const compact = buildClass(new THREE.IcosahedronGeometry(1, 2), COMPACT_FRAGMENT, capacity, commonPrefix);
  group.add(spiral.mesh, elliptical.mesh, compact.mesh);

  const scratchPos = new THREE.Vector3();
  const scratchDir = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();
  const scratchTilt = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3();
  const scratchMat = new THREE.Matrix4();
  const scratchUp = new THREE.Vector3(0, 1, 0);
  const alignX = new THREE.Vector3(1, 0, 0);
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  // Redshift from radial distance: z grows with distance (near ~0, far >= 2).
  const zFor = distance => distance / 1350;

  const api = {
    object3D: group,
    drawCalls: 3,
    entryCount: capacity,
    hubbleAt(distance) {
      return H0 * distance;
    },
    update(dt, time, camera) {
      spiral.mat.uniforms.uTime.value = time;
      elliptical.mat.uniforms.uTime.value = time;
      compact.mat.uniforms.uTime.value = time;

      let ns = 0;
      let ne = 0;
      let nc = 0;

      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        // --- Hubble recession: outward speed proportional to distance ---
        const distNow = e.fil.length * e.t;
        e.t += dt * H0 * (0.25 + e.t * 1.75);
        if (e.t > 1.06) {
          // respawn near the inner web so the field never empties
          e.t = 0.06 + Math.random() * 0.1;
        }

        topology.pointAt(e.fil, e.t, time, scratchPos);
        scratchPos.add(e.offset);

        // recession direction = filament tangent (outward)
        topology.pointAt(e.fil, Math.max(0, e.t - 0.006), time, tmpA);
        topology.pointAt(e.fil, Math.min(1, e.t + 0.006), time, tmpB);
        scratchDir.copy(tmpB).sub(tmpA).normalize();
        if (!Number.isFinite(scratchDir.x) || scratchDir.lengthSq() < 1e-6) scratchDir.copy(e.fil.dir);

        const distance = scratchPos.length();
        const z = zFor(distance);

        // Redshifted galaxies must stay visible as 1-2px threads (spec red line).
        // Without a screen-space floor their compressed cross-section goes sub-pixel and
        // the entire deep-red population disappears.
        const camDist = Math.max(1, scratchPos.distanceTo(camera.position));
        const minWorld = camDist * MIN_THREAD_PX * PX_TO_WORLD;

        // --- geometric deformation driven by redshift (真实几何变形) ---
        // stretch along recession dir, compress across it; far ones become 1-2px red threads
        const stretch = 1 + Math.pow(Math.max(0, z), 1.35) * 2.6;
        const squash = 1 / (1 + Math.pow(Math.max(0, z), 1.15) * 0.85);

        scratchQuat.setFromUnitVectors(alignX, scratchDir);

        if (z < 0.5) {
          // near: blue-white spiral, large, arms visible, spins
          const s = e.size * 62;
          const cross = Math.max(s * squash, minWorld);
          scratchScale.set(s * stretch, cross, cross);
          scratchTilt.setFromAxisAngle(e.tiltAxis, e.tilt + time * (0.05 + e.seed * 0.05));
          scratchQuat.multiply(scratchTilt);
          scratchMat.compose(scratchPos, scratchQuat, scratchScale);
          spiral.mesh.setMatrixAt(ns, scratchMat);
          spiral.redshift[ns] = z;
          spiral.seeds[ns] = e.seed;
          spiral.tint[ns * 3] = 0.72;
          spiral.tint[ns * 3 + 1] = 0.86;
          spiral.tint[ns * 3 + 2] = 1.0;
          ns++;
        } else if (z < 2) {
          // mid: gold elliptical, flattened into a lens by recession
          const s = e.size * 34;
          scratchScale.set(
            s * stretch,
            Math.max(s * squash * 0.72, minWorld),
            Math.max(s * squash, minWorld)
          );
          scratchMat.compose(scratchPos, scratchQuat, scratchScale);
          elliptical.mesh.setMatrixAt(ne, scratchMat);
          elliptical.redshift[ne] = z;
          elliptical.seeds[ne] = e.seed;
          elliptical.tint[ne * 3] = 1.0;
          elliptical.tint[ne * 3 + 1] = 0.8;
          elliptical.tint[ne * 3 + 2] = 0.38;
          ne++;
        } else {
          // far: deep red compact clump, stretched into a thin thread.
          // The cross-section is clamped to MIN_THREAD_PX so it reads as a crisp
          // 1-2px red line instead of collapsing below one pixel and vanishing.
          const s = e.size * 15;
          const thread = 1 / (1 + (z - 2) * 1.9);
          scratchScale.set(
            Math.max(s * stretch * 1.5, minWorld * 6),
            Math.max(s * thread * 0.5, minWorld),
            Math.max(s * thread * 0.5, minWorld)
          );
          scratchMat.compose(scratchPos, scratchQuat, scratchScale);
          compact.mesh.setMatrixAt(nc, scratchMat);
          compact.redshift[nc] = z;
          compact.seeds[nc] = e.seed;
          compact.tint[nc * 3] = 1.0;
          compact.tint[nc * 3 + 1] = 0.34;
          compact.tint[nc * 3 + 2] = 0.24;
          nc++;
        }
        void distNow;
      }

      spiral.mesh.count = ns;
      elliptical.mesh.count = ne;
      compact.mesh.count = nc;
      spiral.mesh.instanceMatrix.needsUpdate = true;
      elliptical.mesh.instanceMatrix.needsUpdate = true;
      compact.mesh.instanceMatrix.needsUpdate = true;
      spiral.geometry.attributes.aRedshift.needsUpdate = true;
      spiral.geometry.attributes.aSeed.needsUpdate = true;
      spiral.geometry.attributes.aTint.needsUpdate = true;
      elliptical.geometry.attributes.aRedshift.needsUpdate = true;
      elliptical.geometry.attributes.aSeed.needsUpdate = true;
      elliptical.geometry.attributes.aTint.needsUpdate = true;
      compact.geometry.attributes.aRedshift.needsUpdate = true;
      compact.geometry.attributes.aSeed.needsUpdate = true;
      compact.geometry.attributes.aTint.needsUpdate = true;
      void camera;
      void scratchUp;
    },
    dispose() {
      for (const c of [spiral, elliptical, compact]) {
        c.geometry.dispose();
        c.mat.dispose();
      }
      entries.length = 0;
      group.removeFromParent();
    }
  };

  return api;
}
