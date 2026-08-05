import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const TAU = Math.PI * 2;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Deterministic cosmic-web topology shared by every layer (filaments, galaxies, memory nodes).
export function buildWebTopology(options = {}) {
  const filamentCount = options.filamentCount ?? 18;
  const rand = makeRng(options.seed ?? 20240805);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const filaments = [];

  for (let i = 0; i < filamentCount; i++) {
    const y = 1 - (i / Math.max(1, filamentCount - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    const dir = new THREE.Vector3(Math.cos(theta) * radius, y * 0.72, Math.sin(theta) * radius).normalize();
    const length = 3200 + rand() * 5800;
    const width = 7 + rand() * 11;
    const wavePhase = rand() * TAU;
    const waveFreq = 1.4 + rand() * 1.8;
    const waveAmp = 1.6 + rand() * 2.6;
    // Bend each filament slightly so the web never looks like a starburst of straight rays.
    const bendAxis = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1)
      .normalize()
      .cross(dir)
      .normalize();
    const bend = (rand() * 2 - 1) * 0.16;

    const nodes = [];
    const nodeCount = 4 + Math.floor(rand() * 6);
    for (let n = 0; n < nodeCount; n++) {
      const t = (n + 1) / (nodeCount + 1) + (rand() - 0.5) * 0.05;
      nodes.push({
        t: Math.min(0.97, Math.max(0.05, t)),
        radius: 9 + rand() * 16,
        galaxies: 1 + Math.floor(rand() * 3),
        phase: rand() * TAU
      });
    }

    filaments.push({
      index: i,
      dir,
      length,
      width,
      wavePhase,
      waveFreq,
      waveAmp,
      bendAxis,
      bend,
      nodes,
      seed: rand()
    });
  }

  const topology = {
    filaments,
    coreRadius: 78,
    // Sample a point along a filament including its elastic wave, so nodes/galaxies ride the wave.
    // Pass `out` to avoid per-frame allocations in hot loops.
    pointAt(filament, t, time = 0, out = new THREE.Vector3()) {
      const d = filament.length * t;
      out.copy(filament.dir).multiplyScalar(d);
      // static bend
      out.addScaledVector(filament.bendAxis, filament.bend * d * t);
      // elastic string wave, pinned at the core (t=0) so the centre never detaches
      const wave = Math.sin(t * filament.waveFreq * Math.PI * 2 + filament.wavePhase + time * 0.6);
      const envelope = Math.sin(Math.min(1, t) * Math.PI);
      out.addScaledVector(filament.bendAxis, wave * filament.waveAmp * envelope);
      return out;
    },
    tangentAt(filament, t, time = 0) {
      const eps = 0.004;
      const a = topologyPoint(this, filament, Math.max(0, t - eps), time);
      const b = topologyPoint(this, filament, Math.min(1, t + eps), time);
      return b.sub(a).normalize();
    }
  };

  // junction: two filaments meeting — used by the Einstein-ring memory node
  const a = filaments[3 % filaments.length];
  const b = filaments[11 % filaments.length];
  topology.junction = { a, b, tA: 0.42, tB: 0.36 };

  return topology;
}

function topologyPoint(topology, filament, t, time) {
  return topology.pointAt(filament, t, time);
}

const CORE_VERTEX = `
  varying vec2 vUv;
  varying vec3 vLocal;
  void main() {
    vUv = uv;
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Sharp-edged radial core: bright orange-gold centre, crisp falloff, no smeared bloom.
const CORE_FRAGMENT = `
  uniform float uTime;
  uniform float uPulse;
  varying vec2 vUv;
  varying vec3 vLocal;

  float cm_fbm6(vec2 p);

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float core = smoothstep(0.42, 0.0, r);
    float shell = smoothstep(0.86, 0.34, r);
    float turb = cm_fbm6(p * 3.4 + vec2(uTime * 0.05, uTime * 0.037));
    float grain = 0.72 + turb * 0.55;

    vec3 white = vec3(1.0, 0.96, 0.88);
    vec3 gold = vec3(1.0, 0.78, 0.32);
    vec3 orange = vec3(1.0, 0.46, 0.14);
    vec3 col = mix(orange, gold, shell);
    col = mix(col, white, pow(core, 1.5));
    col *= grain * (0.86 + uPulse * 0.4);

    float alpha = clamp(core * 1.1 + shell * 0.7, 0.0, 1.0);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col * (1.0 + uPulse * 0.35), alpha);
  }
`;

// Star-burst spikes: crisp analytic rays, never a blurry blob.
const BURST_FRAGMENT = `
  uniform float uTime;
  uniform float uPulse;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float a = atan(p.y, p.x);

    float spikes = 0.0;
    spikes += pow(max(0.0, 1.0 - abs(p.y) * 34.0), 2.2);
    spikes += pow(max(0.0, 1.0 - abs(p.x) * 34.0), 2.2);
    float diag = 0.7071;
    spikes += pow(max(0.0, 1.0 - abs(p.x * diag - p.y * diag) * 56.0), 2.6) * 0.6;
    spikes += pow(max(0.0, 1.0 - abs(p.x * diag + p.y * diag) * 56.0), 2.6) * 0.6;
    float fine = pow(max(0.0, 1.0 - abs(sin(a * 8.0)) * 3.4), 6.0) * 0.35;

    float radial = pow(max(0.0, 1.0 - r), 2.6);
    float glint = 0.85 + 0.15 * sin(uTime * 0.8);
    // Rays only — no broad radial wash, so the core never blooms over the web.
    float alpha = clamp((spikes + fine) * radial * glint * (0.5 + uPulse * 0.35), 0.0, 1.0);
    if (alpha < 0.006) discard;
    vec3 col = mix(vec3(1.0, 0.72, 0.3), vec3(1.0, 0.95, 0.84), radial);
    gl_FragColor = vec4(col, alpha * 0.55);
  }
`;

// Ribbon filament: camera-facing band with crisp edges + internal material flow.
const FILAMENT_VERTEX = `
  attribute float aT;
  attribute float aSide;
  attribute float aWidth;
  attribute float aFil;
  uniform float uTime;
  uniform float uMinPixels;
  uniform float uViewHeight;
  varying float vT;
  varying float vSide;
  varying float vFil;
  varying float vDist;

  void main() {
    vT = aT;
    vSide = aSide;
    vFil = aFil;

    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // tangent in view space from the packed next-point (normal slot)
    vec3 tangentView = normalize((modelViewMatrix * vec4(normal, 0.0)).xyz);
    vec3 toEye = normalize(-mv.xyz);
    vec3 side = normalize(cross(tangentView, toEye));

    float dist = max(0.001, -mv.z);
    vDist = dist;
    // world width, but never thinner than uMinPixels on screen so distant strands stay visible
    float minWorld = uMinPixels * dist / max(1.0, uViewHeight);
    float w = max(aWidth, minWorld);
    mv.xyz += side * (w * aSide);

    gl_Position = projectionMatrix * mv;
  }
`;

const FILAMENT_FRAGMENT = `
  uniform float uTime;
  uniform float uCoreGlow;
  varying float vT;
  varying float vSide;
  varying float vFil;
  varying float vDist;

  float cm_fbm6(vec2 p);
  vec3 cm_webPalette(float t);

  void main() {
    // crisp band edges
    float edge = 1.0 - abs(vSide);
    float body = smoothstep(0.0, 0.22, edge);
    float rim = smoothstep(0.55, 0.98, edge);

    // internal material flow: discrete beads, faster near the core (small vT)
    float speed = mix(2.6, 0.42, clamp(vT, 0.0, 1.0));
    float streamPhase = vT * 46.0 - uTime * speed + vFil * 3.1;
    float bead = pow(1.0 - abs(fract(streamPhase) * 2.0 - 1.0), 7.0);
    float bead2 = pow(1.0 - abs(fract(streamPhase * 0.5 + 0.37) * 2.0 - 1.0), 9.0) * 0.7;
    float strand = cm_fbm6(vec2(vT * 26.0 + vFil * 5.0, uTime * 0.12));

    // dark-matter strand is blue-white in shadow, gold where the core lights it
    float lit = smoothstep(0.52, 0.0, vT) * uCoreGlow;
    vec3 shadowCol = vec3(0.62, 0.79, 1.0);
    vec3 litCol = vec3(1.0, 0.80, 0.36);
    vec3 base = mix(shadowCol, litCol, clamp(lit, 0.0, 1.0));
    vec3 far = cm_webPalette(clamp(vT * 1.15, 0.0, 1.0));
    base = mix(base, far, smoothstep(0.35, 0.95, vT) * 0.55);

    // Additive gains are deliberately conservative: the ribbons are drawn with
    // AdditiveBlending, and any clipping here turns the whole web into flat white,
    // which swallows the redshifted galaxies rendered on top of it.
    vec3 col = base * (0.30 + strand * 0.34);
    col += base * bead * 0.85;
    col += vec3(1.0, 0.86, 0.62) * pow(bead, 3.0) * 0.40;
    col += base * bead2 * 0.42;
    col += vec3(0.7, 0.86, 1.0) * rim * 0.26;

    // Outer ends thin out (spec: the web "edge" is just sparser strands), so the
    // deep-red recession threads layered on top are not swallowed by additive ribbon.
    float fade = smoothstep(1.02, 0.72, vT) * mix(1.0, 0.34, smoothstep(0.34, 0.92, vT));
    float alpha = (body * (0.3 + strand * 0.25) + bead * 0.55 + bead2 * 0.3 + rim * 0.25) * fade;
    alpha *= mix(1.0, 0.26, smoothstep(2400.0, 9000.0, vDist));
    if (alpha < 0.006) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

const NODE_VERTEX = `
  attribute float aSeed;
  varying vec2 vUv;
  varying float vSeed;
  void main() {
    vUv = uv;
    vSeed = aSeed;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NODE_FRAGMENT = `
  uniform float uTime;
  varying vec2 vUv;
  varying float vSeed;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float core = smoothstep(0.34, 0.0, r);
    float halo = smoothstep(0.95, 0.2, r);
    float spike = pow(max(0.0, 1.0 - abs(p.y) * 12.0), 2.0) + pow(max(0.0, 1.0 - abs(p.x) * 12.0), 2.0);
    spike *= pow(max(0.0, 1.0 - r), 1.6);
    float pulse = 0.82 + 0.18 * sin(uTime * 1.6 + vSeed * 40.0);
    vec3 gold = vec3(1.0, 0.80, 0.36);
    vec3 white = vec3(1.0, 0.97, 0.9);
    vec3 col = mix(gold, white, core);
    float alpha = clamp(core * 1.15 + halo * 0.34 + spike * 0.5, 0.0, 1.0) * pulse;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createCosmicWeb(options = {}) {
  const topology = options.topology;
  const commonPrefix = options.commonPrefix || '';
  const segments = options.segments ?? 132;
  const group = new THREE.Group();
  group.name = 'cosmicWeb';
  const disposables = [];

  // ---- core node ----
  const coreGeo = new THREE.PlaneGeometry(1, 1);
  const coreMat = new THREE.ShaderMaterial({
    vertexShader: CORE_VERTEX,
    fragmentShader: commonPrefix + '\n' + CORE_FRAGMENT,
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.scale.setScalar(topology.coreRadius * 2.6);
  core.renderOrder = 4;
  group.add(core);

  const burstMat = new THREE.ShaderMaterial({
    vertexShader: CORE_VERTEX,
    fragmentShader: commonPrefix + '\n' + BURST_FRAGMENT,
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const burst = new THREE.Mesh(coreGeo, burstMat);
  // Star-burst must read as crisp rays around a small core, never a screen-filling wash.
  burst.scale.setScalar(topology.coreRadius * 4.2);
  burst.renderOrder = 3;
  group.add(burst);
  disposables.push(coreGeo, coreMat, burstMat);

  // ---- filament ribbons (single merged buffer, GPU-animated) ----
  const filaments = topology.filaments;
  const vertsPerFil = (segments + 1) * 2;
  const totalVerts = filaments.length * vertsPerFil;
  const positions = new Float32Array(totalVerts * 3);
  const tangents = new Float32Array(totalVerts * 3);
  const aT = new Float32Array(totalVerts);
  const aSide = new Float32Array(totalVerts);
  const aWidth = new Float32Array(totalVerts);
  const aFil = new Float32Array(totalVerts);
  const indices = [];

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  let v = 0;
  for (let f = 0; f < filaments.length; f++) {
    const fil = filaments[f];
    const base = v;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      p0.copy(topology.pointAt(fil, t, 0));
      p1.copy(topology.pointAt(fil, Math.min(1, t + 1 / segments), 0));
      const tangent = p1.sub(p0).normalize();
      // taper: wide near the core, thinning outward
      const width = fil.width * (1.25 - 0.72 * t);
      for (let side = 0; side < 2; side++) {
        const i3 = v * 3;
        positions[i3] = p0.x;
        positions[i3 + 1] = p0.y;
        positions[i3 + 2] = p0.z;
        tangents[i3] = tangent.x;
        tangents[i3 + 1] = tangent.y;
        tangents[i3 + 2] = tangent.z;
        aT[v] = t;
        aSide[v] = side === 0 ? -1 : 1;
        aWidth[v] = width;
        aFil[v] = f / Math.max(1, filaments.length);
        v++;
      }
      if (s < segments) {
        const a = base + s * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }

  const filGeo = new THREE.BufferGeometry();
  filGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  filGeo.setAttribute('normal', new THREE.BufferAttribute(tangents, 3));
  filGeo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  filGeo.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
  filGeo.setAttribute('aWidth', new THREE.BufferAttribute(aWidth, 1));
  filGeo.setAttribute('aFil', new THREE.BufferAttribute(aFil, 1));
  filGeo.setIndex(indices);
  filGeo.computeBoundingSphere();

  const filMat = new THREE.ShaderMaterial({
    vertexShader: FILAMENT_VERTEX,
    fragmentShader: commonPrefix + '\n' + FILAMENT_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uCoreGlow: { value: 1 },
      uMinPixels: { value: options.minFilamentPixels ?? 22 },
      uViewHeight: { value: 900 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const ribbons = new THREE.Mesh(filGeo, filMat);
  ribbons.frustumCulled = false;
  ribbons.renderOrder = 2;
  group.add(ribbons);
  disposables.push(filGeo, filMat);

  // ---- secondary nodes (billboards riding the filament wave) ----
  const nodeList = [];
  for (const fil of filaments) {
    for (const node of fil.nodes) nodeList.push({ fil, node });
  }
  const nodeGeo = new THREE.PlaneGeometry(1, 1);
  const nodeInstGeo = new THREE.InstancedBufferGeometry();
  nodeInstGeo.index = nodeGeo.index;
  nodeInstGeo.attributes.position = nodeGeo.attributes.position;
  nodeInstGeo.attributes.uv = nodeGeo.attributes.uv;
  nodeInstGeo.instanceCount = nodeList.length;
  const nodeSeeds = new Float32Array(nodeList.length);
  for (let i = 0; i < nodeList.length; i++) nodeSeeds[i] = nodeList[i].node.phase / TAU;
  nodeInstGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(nodeSeeds, 1));

  const nodeMat = new THREE.ShaderMaterial({
    vertexShader: NODE_VERTEX,
    fragmentShader: NODE_FRAGMENT,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const nodeMesh = new THREE.InstancedMesh(nodeGeo, nodeMat, nodeList.length);
  nodeMesh.frustumCulled = false;
  nodeMesh.renderOrder = 4;
  nodeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(nodeMesh);
  disposables.push(nodeGeo, nodeInstGeo, nodeMat);

  const scratchPos = new THREE.Vector3();
  const scratchMat = new THREE.Matrix4();
  const scratchQuat = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3();

  const api = {
    object3D: group,
    topology,
    nodeList,
    drawCalls: 4,
    corePulse: 0,
    setViewHeight(h) {
      filMat.uniforms.uViewHeight.value = Math.max(1, h);
    },
    // World position of a secondary node at the current wave time — galaxies hang off this.
    nodePosition(entry, time, out = new THREE.Vector3()) {
      return out.copy(topology.pointAt(entry.fil, entry.node.t, time));
    },
    update(dt, time, camera) {
      // 8s breathing pulse
      const pulse = 0.5 + 0.5 * Math.sin((time / 8) * TAU);
      api.corePulse = pulse;
      coreMat.uniforms.uTime.value = time;
      coreMat.uniforms.uPulse.value = pulse;
      burstMat.uniforms.uTime.value = time;
      burstMat.uniforms.uPulse.value = pulse;
      filMat.uniforms.uTime.value = time;
      filMat.uniforms.uCoreGlow.value = 0.82 + pulse * 0.4;
      nodeMat.uniforms.uTime.value = time;

      core.quaternion.copy(camera.quaternion);
      burst.quaternion.copy(camera.quaternion);

      for (let i = 0; i < nodeList.length; i++) {
        const entry = nodeList[i];
        api.nodePosition(entry, time, scratchPos);
        const s = entry.node.radius * (1.9 + Math.sin(time * 1.3 + entry.node.phase) * 0.16);
        scratchScale.set(s, s, s);
        scratchMat.compose(scratchPos, camera.quaternion, scratchScale);
        nodeMesh.setMatrixAt(i, scratchMat);
      }
      nodeMesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      nodeList.length = 0;
      group.removeFromParent();
    }
  };

  // silence unused-scratch lint concerns
  void scratchQuat;

  return api;
}
