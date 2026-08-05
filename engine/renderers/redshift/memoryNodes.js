import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const TAU = Math.PI * 2;

export const NODE_KINDS = Object.freeze({
  QUAD: 'quadImage',
  RING: 'einsteinRing',
  OCTA: 'octaStar',
  HELIX: 'doubleHelix',
  HALO: 'darkHalo'
});

const BILLBOARD_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Node 1 — blue-white high-energy node with four crisp lensed cross images.
const QUAD_FRAGMENT = `
  uniform float uTime;
  uniform float uNear;
  uniform float uAlign;
  uniform float uOpen;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    // central blue-white node, splits open when unlocked
    float split = uOpen * 0.34;
    float dCore = length(vec2(abs(p.x) - split, p.y));
    float core = smoothstep(0.2, 0.0, dCore);
    float halo = smoothstep(0.62, 0.12, r) * 0.5;

    // four lensed images, rotating into a rhombus as alignment completes
    float baseAng = mix(0.0, 0.7854, uAlign) + uTime * 0.06 * (1.0 - uAlign);
    float img = 0.0;
    float cross = 0.0;
    for (int i = 0; i < 4; i++) {
      float a = baseAng + float(i) * 1.5708;
      vec2 c = vec2(cos(a), sin(a)) * 0.6;
      vec2 q = p - c;
      float d = length(q);
      img += smoothstep(0.1, 0.0, d);
      // crisp cross spikes on each image (sapphire pinned to the strand)
      cross += pow(max(0.0, 1.0 - abs(q.y) * 42.0), 2.4) * smoothstep(0.22, 0.0, d);
      cross += pow(max(0.0, 1.0 - abs(q.x) * 42.0), 2.4) * smoothstep(0.22, 0.0, d);
    }

    vec3 sapphire = vec3(0.42, 0.72, 1.0);
    vec3 white = vec3(0.92, 0.97, 1.0);
    vec3 col = sapphire * (img * 1.5 + halo);
    col += white * (core * 1.7 + cross * 1.1);
    col += white * uAlign * img * 0.5;

    float alpha = clamp(core * 1.2 + img * 1.1 + cross * 0.7 + halo * 0.5, 0.0, 1.0);
    alpha *= 0.55 + uNear * 0.45;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Node 3 — resonance pattern: eight galaxies locked in one orbit, lighting up in sequence.
const OCTA_FRAGMENT = `
  uniform float uTime;
  uniform float uNear;
  uniform float uLit;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float orbit = exp(-pow((r - 0.62) * 12.0, 2.0)) * 0.32;
    float sats = 0.0;
    float spikes = 0.0;
    float spin = uTime * 0.22;
    for (int i = 0; i < 8; i++) {
      float fi = float(i);
      float a = spin + fi * 0.7854;
      vec2 c = vec2(cos(a), sin(a)) * 0.62;
      vec2 q = p - c;
      float d = length(q);
      // each satellite brightens 30% -> 100% in sequence
      float gate = clamp((uLit * 8.0) - fi, 0.0, 1.0);
      float bright = 0.3 + 0.7 * gate;
      sats += smoothstep(0.115, 0.0, d) * bright;
      spikes += pow(max(0.0, 1.0 - abs(q.y) * 46.0), 2.6) * smoothstep(0.2, 0.0, d) * bright;
      spikes += pow(max(0.0, 1.0 - abs(q.x) * 46.0), 2.6) * smoothstep(0.2, 0.0, d) * bright;
    }
    float nucleus = smoothstep(0.15, 0.0, r) * (0.5 + uLit * 0.9);

    vec3 gold = vec3(1.0, 0.80, 0.36);
    vec3 white = vec3(1.0, 0.96, 0.88);
    vec3 col = gold * (sats * 1.4 + orbit);
    col += white * (nucleus * 1.6 + spikes * 1.0);

    float alpha = clamp(sats * 1.1 + orbit + nucleus * 1.2 + spikes * 0.7, 0.0, 1.0);
    alpha *= 0.55 + uNear * 0.45;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Node 5 — dying dark-matter halo: black centre, faint deep-red ember rim, cracks open.
const HALO_FRAGMENT = `
  uniform float uTime;
  uniform float uNear;
  uniform float uCrack;
  uniform float uGuide;
  varying vec2 vUv;

  float cm_fbm6(vec2 p);

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    // black hole-like dark centre
    float dark = smoothstep(0.58, 0.2, r);
    // ember rim
    float turb = cm_fbm6(p * 4.0 + vec2(uTime * 0.03, uTime * 0.021));
    float rim = exp(-pow((r - 0.66) * 9.0, 2.0)) * (0.5 + turb * 0.7);

    // vertical crack opening through the halo
    float crackW = 0.012 + uCrack * 0.16;
    float wob = sin(p.y * 9.0 + uTime * 0.7) * 0.02;
    float crack = smoothstep(crackW, 0.0, abs(p.x + wob)) * smoothstep(0.78, 0.1, r) * uCrack;

    vec3 ember = vec3(0.72, 0.17, 0.13);
    vec3 hot = vec3(1.0, 0.62, 0.34);
    vec3 col = ember * rim * 1.5;
    col += hot * crack * 1.8;
    col += vec3(0.9, 0.4, 0.3) * uGuide * exp(-pow((r - 0.66) * 6.0, 2.0)) * 0.6;

    float alpha = clamp(rim * 0.9 + crack * 1.2 + uGuide * 0.25, 0.0, 1.0);
    // the dark core subtracts nothing (additive) but we keep it transparent
    alpha *= (1.0 - dark * 0.85);
    alpha *= 0.5 + uNear * 0.5;
    if (alpha < 0.006) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Node 2 — Einstein ring lensing background light. Real geometry (torus), shader adds arc structure.
const RING_VERTEX = `
  varying vec2 vUv;
  varying vec3 vNormalV;
  void main() {
    vUv = uv;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAGMENT = `
  uniform float uTime;
  uniform float uSharp;
  uniform float uCollapse;
  varying vec2 vUv;
  varying vec3 vNormalV;

  float cm_fbm6(vec2 p);

  void main() {
    // uv.x runs around the ring, uv.y around the tube cross-section
    float around = vUv.x;
    float tube = vUv.y * 2.0 - 1.0;

    // lensed background arcs: brightness varies around the ring
    float arcs = 0.55 + 0.45 * sin(around * TAU_C * 3.0 + uTime * 0.25);
    float grain = cm_fbm6(vec2(around * 34.0, uTime * 0.06));
    // sharpen: distant ring is soft, near ring resolves into a crisp band
    float soft = mix(0.85, 0.12, clamp(uSharp, 0.0, 1.0));
    float band = smoothstep(soft, 0.0, abs(tube));
    float edge = smoothstep(0.95, 0.55, abs(tube)) * uSharp;

    vec3 gold = vec3(1.0, 0.82, 0.36);
    vec3 white = vec3(1.0, 0.96, 0.88);
    vec3 col = gold * (band * (0.6 + arcs * 0.8) + grain * 0.25);
    col += white * pow(band, 4.0) * uSharp * 0.9;

    float alpha = clamp(band * (0.45 + arcs * 0.5) + edge * 0.3, 0.0, 1.0);
    alpha *= 1.0 - uCollapse * 0.85;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`.replace(/TAU_C/g, '6.2831853');

// Node 4 — blue comet running against the red recession flood.
const COMET_FRAGMENT = `
  uniform float uTime;
  uniform float uLock;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    // head
    float head = smoothstep(0.16, 0.0, r);
    // tail streaks to -x
    float tail = smoothstep(0.0, -1.0, p.x) * exp(-pow(p.y * 7.0, 2.0));
    float streak = pow(max(0.0, 1.0 - abs(p.y) * 22.0), 2.0) * smoothstep(0.1, -1.0, p.x);
    vec3 blue = vec3(0.48, 0.78, 1.0);
    vec3 white = vec3(0.94, 0.98, 1.0);
    vec3 col = blue * (tail * 0.9 + streak * 0.8) + white * head * 1.8;
    col += white * uLock * head * 0.8;
    float alpha = clamp(head * 1.4 + tail * 0.5 + streak * 0.45, 0.0, 1.0);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// DNA twist where the comet crosses a filament.
const HELIX_VERTEX = `
  attribute float aStrand;
  attribute float aT;
  uniform float uTighten;
  varying float vStrand;
  varying float vT;
  void main() {
    vStrand = aStrand;
    vT = aT;
    vec3 p = position;
    // tighten the helix radius when locking
    float shrink = mix(1.0, 0.38, clamp(uTighten, 0.0, 1.0));
    p.xz *= shrink;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const HELIX_FRAGMENT = `
  uniform float uTime;
  uniform float uTighten;
  varying float vStrand;
  varying float vT;
  void main() {
    float bead = pow(1.0 - abs(fract(vT * 9.0 - uTime * 0.55) * 2.0 - 1.0), 5.0);
    vec3 blue = vec3(0.45, 0.78, 1.0);
    vec3 gold = vec3(1.0, 0.80, 0.36);
    vec3 col = mix(blue, gold, vStrand);
    float alpha = 0.35 + bead * 0.65;
    alpha *= 0.45 + uTighten * 0.55;
    gl_FragColor = vec4(col * (1.0 + bead * 0.9 + uTighten), alpha);
  }
`;

function makeBillboard(fragment, uniforms, commonPrefix) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: BILLBOARD_VERTEX,
    fragmentShader: commonPrefix + '\n' + fragment,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  return { geo, mat, mesh: new THREE.Mesh(geo, mat) };
}

export function createMemoryNodes(options = {}) {
  const topology = options.topology;
  const commonPrefix = options.commonPrefix || '';
  const memories = options.memories || [];
  const group = new THREE.Group();
  group.name = 'memoryNodes';
  const disposables = [];
  const nodes = [];

  const fils = topology.filaments;

  // ---------- 1. 原初蓝焰 — near end of a filament ----------
  {
    const fil = fils[1 % fils.length];
    const uniforms = { uTime: { value: 0 }, uNear: { value: 0 }, uAlign: { value: 0 }, uOpen: { value: 0 } };
    const b = makeBillboard(QUAD_FRAGMENT, uniforms, commonPrefix);
    b.mesh.scale.setScalar(190);
    b.mesh.renderOrder = 6;
    group.add(b.mesh);
    disposables.push(b.geo, b.mat);
    nodes.push({
      kind: NODE_KINDS.QUAD,
      memoryIndex: 0,
      fil,
      t: 0.16,
      root: b.mesh,
      uniforms,
      radius: 190,
      unlockDistance: 420,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: true
    });
  }

  // ---------- 2. 金黄纪元 — junction of two filaments, Einstein ring ----------
  {
    const j = topology.junction;
    const ringGeo = new THREE.TorusGeometry(150, 16, 26, 128);
    const ringMat = new THREE.ShaderMaterial({
      vertexShader: RING_VERTEX,
      fragmentShader: commonPrefix + '\n' + RING_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uSharp: { value: 0 }, uCollapse: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.renderOrder = 6;
    group.add(ring);
    disposables.push(ringGeo, ringMat);
    nodes.push({
      kind: NODE_KINDS.RING,
      memoryIndex: 1,
      fil: j.a,
      t: j.tA,
      root: ring,
      uniforms: ringMat.uniforms,
      radius: 166,
      unlockDistance: 400,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: false
    });
  }

  // ---------- 3. 现在之锚 — main filament off the core ----------
  {
    const fil = fils[0];
    const uniforms = { uTime: { value: 0 }, uNear: { value: 0 }, uLit: { value: 0 } };
    const b = makeBillboard(OCTA_FRAGMENT, uniforms, commonPrefix);
    b.mesh.scale.setScalar(240);
    b.mesh.renderOrder = 6;
    group.add(b.mesh);
    disposables.push(b.geo, b.mat);
    nodes.push({
      kind: NODE_KINDS.OCTA,
      memoryIndex: 2,
      fil,
      t: 0.3,
      root: b.mesh,
      uniforms,
      radius: 240,
      unlockDistance: 460,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: true
    });
  }

  // ---------- 4. 逆流捕获 — blue comet + DNA twist at its crossing ----------
  {
    const fil = fils[7 % fils.length];
    const cometUniforms = { uTime: { value: 0 }, uLock: { value: 0 } };
    const comet = makeBillboard(COMET_FRAGMENT, cometUniforms, commonPrefix);
    comet.mesh.scale.set(280, 120, 1);
    comet.mesh.renderOrder = 6;
    group.add(comet.mesh);
    disposables.push(comet.geo, comet.mat);

    // helix twist geometry at the crossing point
    const segs = 130;
    const hPos = new Float32Array(segs * 2 * 3);
    const hStrand = new Float32Array(segs * 2);
    const hT = new Float32Array(segs * 2);
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const ang = t * Math.PI * 6;
      const rr = 46 * Math.sin(Math.PI * t);
      const y = (t - 0.5) * 300;
      for (let s = 0; s < 2; s++) {
        const idx = (i * 2 + s);
        const a = ang + s * Math.PI;
        hPos[idx * 3] = Math.cos(a) * rr;
        hPos[idx * 3 + 1] = y;
        hPos[idx * 3 + 2] = Math.sin(a) * rr;
        hStrand[idx] = s;
        hT[idx] = t;
      }
    }
    const hGeo = new THREE.BufferGeometry();
    hGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
    hGeo.setAttribute('aStrand', new THREE.BufferAttribute(hStrand, 1));
    hGeo.setAttribute('aT', new THREE.BufferAttribute(hT, 1));
    const idxA = [];
    const idxB = [];
    for (let i = 0; i < segs - 1; i++) {
      idxA.push(i * 2, (i + 1) * 2);
      idxB.push(i * 2 + 1, (i + 1) * 2 + 1);
    }
    hGeo.setIndex([...idxA, ...idxB]);
    const hMat = new THREE.ShaderMaterial({
      vertexShader: HELIX_VERTEX,
      fragmentShader: HELIX_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uTighten: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const helix = new THREE.LineSegments(hGeo, hMat);
    helix.renderOrder = 6;
    group.add(helix);
    disposables.push(hGeo, hMat);

    nodes.push({
      kind: NODE_KINDS.HELIX,
      memoryIndex: 3,
      fil,
      t: 0.44,
      root: helix,
      comet: comet.mesh,
      cometUniforms,
      uniforms: hMat.uniforms,
      radius: 170,
      unlockDistance: 300,
      position: new THREE.Vector3(),
      cometPos: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: false
    });
  }

  // ---------- 5. 终末红移 — end of the loneliest filament ----------
  {
    // pick the longest filament and sit at its very end
    let fil = fils[0];
    for (const f of fils) if (f.length > fil.length) fil = f;
    const uniforms = { uTime: { value: 0 }, uNear: { value: 0 }, uCrack: { value: 0 }, uGuide: { value: 0 } };
    const b = makeBillboard(HALO_FRAGMENT, uniforms, commonPrefix);
    b.mesh.scale.setScalar(520);
    b.mesh.renderOrder = 6;
    group.add(b.mesh);
    disposables.push(b.geo, b.mat);
    nodes.push({
      kind: NODE_KINDS.HALO,
      memoryIndex: 4,
      fil,
      t: 0.995,
      root: b.mesh,
      uniforms,
      radius: 520,
      unlockDistance: 700,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: true
    });
  }

  const scratch = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  const api = {
    object3D: group,
    nodes,
    drawCalls: 7,
    memories,
    setGuide(value) {
      const halo = nodes.find(n => n.kind === NODE_KINDS.HALO);
      if (halo) halo.uniforms.uGuide.value = Math.max(0, Math.min(1, value));
    },
    update(dt, time, camera, onProgress) {
      for (const node of nodes) {
        topology.pointAt(node.fil, node.t, time, scratch);
        node.position.copy(scratch);
        node.root.position.copy(scratch);
        if (node.billboard) node.root.quaternion.copy(camera.quaternion);
        node.uniforms.uTime.value = time;

        const dist = camera.position.distanceTo(node.position);
        const nearN = Math.max(0, Math.min(1, 1 - (dist - node.radius) / (node.unlockDistance * 6)));
        if (node.uniforms.uNear) node.uniforms.uNear.value = nearN;

        // orient the ring to face along the junction so it reads as a real lensed ring
        if (node.kind === NODE_KINDS.RING) {
          topology.pointAt(node.fil, Math.max(0, node.t - 0.01), time, tmpA);
          topology.pointAt(node.fil, Math.min(1, node.t + 0.01), time, tmpB);
          node.root.lookAt(camera.position);
          const sharp = Math.max(0, Math.min(1, 1 - (dist - node.radius) / 2600));
          node.uniforms.uSharp.value = sharp;
        }

        // comet runs backwards along the filament, crossing the helix
        if (node.kind === NODE_KINDS.HELIX) {
          const ct = (node.t + 0.34 - (time * 0.012) % 0.68);
          topology.pointAt(node.fil, Math.max(0.02, Math.min(0.99, ct)), time, node.cometPos);
          node.comet.position.copy(node.cometPos);
          node.comet.quaternion.copy(camera.quaternion);
          node.cometUniforms.uTime.value = time;
          // lock when the camera flies through the crossing
          const cd = camera.position.distanceTo(node.cometPos);
          const inRange = cd < node.unlockDistance;
          node.holdTime = inRange ? (node.holdTime || 0) + dt : 0;
          const lock = Math.max(0, Math.min(1, (node.holdTime || 0) / 1.0));
          node.cometUniforms.uLock.value = lock;
          node.uniforms.uTighten.value = lock;
          if (!node.revealed && lock >= 1) {
            node.revealed = true;
            onProgress?.(node, 1, true);
          }
          continue;
        }

        // proximity-driven unlock for the other nodes
        const inRange = dist < node.unlockDistance * 3;
        if (!node.revealed) {
          const target = inRange ? 1 : 0;
          node.progress += (target - node.progress) * (1 - Math.exp(-dt * (node.kind === NODE_KINDS.OCTA ? 0.5 : 1.2)));
          if (node.kind === NODE_KINDS.QUAD) {
            node.uniforms.uAlign.value = node.progress;
            node.uniforms.uOpen.value = Math.max(0, node.progress * 1.3 - 0.3);
          } else if (node.kind === NODE_KINDS.OCTA) {
            node.uniforms.uLit.value = node.progress;
          } else if (node.kind === NODE_KINDS.RING) {
            node.uniforms.uCollapse.value = Math.max(0, node.progress * 1.2 - 0.2);
          } else if (node.kind === NODE_KINDS.HALO) {
            node.uniforms.uCrack.value = node.progress;
          }
          if (node.progress > 0.985) {
            node.revealed = true;
            onProgress?.(node, 1, true);
          } else {
            onProgress?.(node, node.progress, false);
          }
        }
      }
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      nodes.length = 0;
      group.removeFromParent();
    }
  };

  void TAU;
  return api;
}
