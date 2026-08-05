import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const PILLAR_VERTEX = `
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vLocal = position;
    vNormal = normalize(normalMatrix * normal);
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PILLAR_FRAGMENT = `
  uniform float uTime;
  uniform float uAxisT;
  uniform float uPhase;
  uniform float uSpeed;
  uniform vec3 uBase;
  uniform float uBrightness;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec2 vUv;

  float cm_fbm6(vec2 p);
  vec3 cm_spectrumLUT(float t);

  void main() {
    float h = vLocal.y;
    float height = 150.0;
    float hN = clamp(h / height + 0.5, 0.0, 1.0);
    float radius = length(vLocal.xz);
    float maxR = 40.0;
    float rN = clamp(radius / maxR, 0.0, 1.0);

    float column = atan(vLocal.z, vLocal.x) / 3.14159265;
    float density = cm_fbm6(vLocal.xz * 0.045 + vec2(uPhase, uTime * 0.008));

    float bodyEdge = pow(1.0 - rN, 1.2);
    float dust = cm_fbm6(vLocal.xz * 0.15 + vec2(uPhase * 3.0, uTime * 0.006));
    float body = smoothstep(0.72, 0.3, rN) * (0.3 + density * 0.7);

    float carve = cm_fbm6(vUv * 5.0 + vec2(0.0, uTime * 0.01));
    float sharp = smoothstep(0.58, 0.34, rN + (carve - 0.5) * 0.3);
    float volume = (0.32 + density * 0.68) * sharp;

    float frontCycle = fract(hN * 1.7 + column * 0.9 - uTime * uSpeed);
    float flame = smoothstep(0.86, 1.0, frontCycle);
    float glow = smoothstep(0.82, 1.0, frontCycle) * (1.0 - smoothstep(1.0, 0.88, frontCycle));
    float flameJitter = cm_fbm6(vec2(column * 3.0, uTime * 0.35));
    flame *= 0.65 + flameJitter * 0.5;
    glow *= 0.6 + flameJitter * 0.6;

    float rim = smoothstep(0.55, 0.1, rN);
    float slit = smoothstep(0.3, 0.02, abs(hN - 0.5)) * 0.5;

    vec3 blue = vec3(0.62, 0.82, 1.0);
    vec3 white = vec3(1.0, 1.0, 0.96);
    vec3 base = mix(uBase, cm_spectrumLUT(clamp(uAxisT + 0.06, 0.0, 1.0)), 0.35);
    vec3 color = base * (0.42 + rim * 0.7 + dust * 0.5);
    color = mix(color, blue * 1.6, glow * flame * 1.2);
    color = mix(color, white * 1.9, pow(glow * flame, 2.0) * 1.1);
    color = mix(color, vec3(1.0, 0.93, 0.8), pow(slit, 2.0) * 0.8);

    float alpha = (volume * bodyEdge * 0.9 + glow * flame * 0.75 + slit * 0.5) * uBrightness;
    alpha = clamp(alpha, 0.0, 0.95);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

const JET_VERTEX = `
  attribute float aWidth;
  attribute float aSeed;
  uniform float uPixelRatio;
  varying float vSeed;
  void main() {
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aWidth * uPixelRatio * (360.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const JET_FRAGMENT = `
  uniform float uTime;
  uniform float uOpacity;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = 1.0 - smoothstep(0.0, 0.85, length(p));
    float tw = 0.7 + 0.3 * sin(uTime * 3.0 + vSeed * 40.0);
    vec3 color = mix(vec3(1.0, 0.84, 0.35), vec3(0.4, 0.72, 1.0), vSeed);
    gl_FragColor = vec4(color, d * tw * uOpacity);
  }
`;

const JET_LINE_VERTEX = `
  attribute float aSeed;
  varying float vSeed;
  void main() {
    vSeed = aSeed;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const JET_LINE_FRAGMENT = `
  uniform float uTime;
  varying float vSeed;
  void main() {
    float tw = 0.55 + 0.45 * sin(uTime * 2.2 + vSeed * 31.0);
    vec3 color = vSeed < 0.5 ? vec3(1.0, 0.85, 0.4) : vec3(0.45, 0.75, 1.0);
    gl_FragColor = vec4(color, 0.25 + tw * 0.6);
  }
`;

const FILAMENT_VERTEX = `
  attribute float aPathT;
  varying float vPathT;
  void main() {
    vPathT = aPathT;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = 2.2 * (300.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const FILAMENT_FRAGMENT = `
  uniform float uTime;
  varying float vPathT;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = 1.0 - smoothstep(0.0, 0.7, length(p));
    float bead = pow(1.0 - abs(fract(vPathT * 14.0 - uTime * 0.6) * 2.0 - 1.0), 6.0);
    float alpha = d * (0.5 + bead * 0.9);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(0.55, 0.5, 0.9, alpha);
  }
`;

export function createPillars(options = {}) {
  const count = options.count || 4;
  const extentX = options.extentX || 700;
  const radiusMax = options.radiusMax || 560;
  const radiusNow = options.radiusNow || 150;
  const reducedMotion = Boolean(options.reducedMotion);
  const commonPrefix = options.commonPrefix || '';
  const seed = options.seed ?? 7;

  const object3D = new THREE.Group();
  const pillars = [];
  const jets = [];
  const jetLines = [];
  const filaments = [];
  const disposables = [];

  const rand = (() => {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  const pillarCount = Math.min(count, 5);
  const positions = [];
  for (let i = 0; i < pillarCount; i++) {
    const x = (rand() * 2 - 1) * extentX * 0.42;
    const maxZ = radiusNow + Math.abs(x) * ((radiusMax - radiusNow) / extentX);
    const z = (rand() * 2 - 1) * Math.max(70, maxZ * 0.38);
    positions.push({ x, z });
  }

  const bridgePairs = [];
  for (let i = 0; i < pillarCount; i++) {
    for (let j = i + 1; j < pillarCount; j++) {
      const a = positions[i];
      const b = positions[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      if (dist > 60 && dist < 560) bridgePairs.push([a, b]);
    }
  }

  for (let i = 0; i < pillarCount; i++) {
    const { x, z } = positions[i];
    const height = 110 + rand() * 90;
    const radius = 26 + rand() * 20;
    const rotationPeriod = 60 + rand() * 60;

    const geometry = new THREE.CylinderGeometry(radius * 0.55, radius, height, 12, 20, true);
    const phase = rand() * 6.28;
    const speed = 0.012 + rand() * 0.012;

    const material = new THREE.ShaderMaterial({
      vertexShader: PILLAR_VERTEX,
      fragmentShader: commonPrefix + '\n' + PILLAR_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uAxisT: { value: options.axisT ?? 0.5 },
        uPhase: { value: phase },
        uSpeed: { value: speed },
        uBase: { value: new THREE.Color(0.45, 0.32, 0.62) },
        uBrightness: { value: 1 }
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, -70 + height * 0.5, z);
    mesh.userData.rotationPeriod = rotationPeriod;
    mesh.renderOrder = 2;
    object3D.add(mesh);

    const jetCount = 14 + Math.floor(rand() * 8);
    const jetPositions = new Float32Array(jetCount * 3);
    const jetWidths = new Float32Array(jetCount);
    const jetSeeds = new Float32Array(jetCount);
    for (let k = 0; k < jetCount; k++) {
      const a = rand() * Math.PI * 2;
      const r = (rand() * 0.7 + 0.3) * radius * 0.4;
      jetPositions[k * 3] = Math.cos(a) * r;
      jetPositions[k * 3 + 1] = height + rand() * 60;
      jetPositions[k * 3 + 2] = Math.sin(a) * r;
      jetWidths[k] = 1.4 + rand() * 2.4;
      jetSeeds[k] = rand();
    }
    const jetGeometry = new THREE.BufferGeometry();
    jetGeometry.setAttribute('position', new THREE.BufferAttribute(jetPositions, 3));
    jetGeometry.setAttribute('aWidth', new THREE.BufferAttribute(jetWidths, 1));
    jetGeometry.setAttribute('aSeed', new THREE.BufferAttribute(jetSeeds, 1));
    const jetMaterial = new THREE.ShaderMaterial({
      vertexShader: JET_VERTEX,
      fragmentShader: JET_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.8 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const jetPoints = new THREE.Points(jetGeometry, jetMaterial);
    jetPoints.position.copy(mesh.position);
    jetPoints.renderOrder = 3;
    object3D.add(jetPoints);

    const lineSegs = 4;
    const lineCount = lineSegs * 2;
    const linePositions = new Float32Array(lineCount * 6);
    const lineSeeds = new Float32Array(lineCount);
    for (let s = 0; s < lineSegs; s++) {
      const a = rand() * Math.PI * 2;
      const r = radius * 0.5;
      const bx = Math.cos(a) * r;
      const bz = Math.sin(a) * r;
      const up = s < 2 ? 1 : -1;
      for (let k = 0; k < 2; k++) {
        const idx = (s * 2 + k) * 6;
        const t = k === 0 ? 0 : 1;
        const len = (up > 0 ? height * (0.12 + s * 0.1) : height * (0.1 + s * 0.08));
        linePositions[idx] = bx;
        linePositions[idx + 1] = height * 0.5 + up * t * len;
        linePositions[idx + 2] = bz;
        linePositions[idx + 3] = bx + (rand() - 0.5) * 6;
        linePositions[idx + 4] = height * 0.5 + up * (t * len + (up > 0 ? 8 + rand() * 10 : -8 - rand() * 10));
        linePositions[idx + 5] = bz + (rand() - 0.5) * 6;
        lineSeeds[s * 2 + k] = rand();
      }
    }
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    lineGeometry.setAttribute('aSeed', new THREE.BufferAttribute(lineSeeds, 1));
    const lineMaterial = new THREE.ShaderMaterial({
      vertexShader: JET_LINE_VERTEX,
      fragmentShader: JET_LINE_FRAGMENT,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const lineSegments = new THREE.LineSegments(lineGeometry, lineMaterial);
    lineSegments.position.copy(mesh.position);
    lineSegments.renderOrder = 3;
    object3D.add(lineSegments);

    pillars.push({ mesh, phase, speed, rotationPeriod, height, radius });
    jets.push({ points: jetPoints, positions: jetPositions, seeds: jetSeeds, count: jetCount, height, radius, phase });
    jetLines.push({ segments: lineSegments, geometry: lineGeometry, seeds: lineSeeds, count: lineCount });
    disposables.push(geometry, material, jetGeometry, jetMaterial, lineGeometry, lineMaterial);
  }

  for (const [a, b] of bridgePairs) {
    const dist = Math.hypot(a.x - b.x, a.z - b.z);
    const perBridge = Math.max(28, Math.min(70, Math.round(dist / 9)));
    const fPositions = new Float32Array(perBridge * 3);
    const fPathT = new Float32Array(perBridge);
    const fGeom = new THREE.BufferGeometry();
    fGeom.setAttribute('position', new THREE.BufferAttribute(fPositions, 3));
    fGeom.setAttribute('aPathT', new THREE.BufferAttribute(fPathT, 1));
    const fMat = new THREE.ShaderMaterial({
      vertexShader: FILAMENT_VERTEX,
      fragmentShader: commonPrefix + '\n' + FILAMENT_FRAGMENT,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const fPoints = new THREE.Points(fGeom, fMat);
    fPoints.renderOrder = 1;
    object3D.add(fPoints);
    filaments.push({ points: fPoints, geom: fGeom, pos: fPositions, pathT: fPathT, count: perBridge, a, b });
    disposables.push(fGeom, fMat);
  }

  const api = {
    object3D,
    drawCalls: pillars.length * 3 + filaments.length,
    setAxisT(t) {
      const v = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
      for (const p of pillars) p.mesh.material.uniforms.uAxisT.value = v;
    },
    setOpacity(value) {
      const v = Math.max(0, Number(value) ?? 1);
      for (const p of pillars) p.mesh.material.uniforms.uBrightness.value = v;
      for (const j of jets) j.points.material.uniforms.uOpacity.value = 0.8 * v;
    },
    update(deltaTime, elapsedTime) {
      const dt = Math.min(Math.max(deltaTime || 0, -0.1), 0.1);
      for (const p of pillars) {
        p.mesh.material.uniforms.uTime.value = elapsedTime;
        p.mesh.rotation.y += (dt * Math.PI * 2) / p.rotationPeriod;
        p.mesh.position.y = -70 + p.height * 0.5 + Math.sin(elapsedTime * 0.05 + p.phase) * 4;
      }
      for (const j of jets) {
        j.points.material.uniforms.uTime.value = elapsedTime;
        const pos = j.points.geometry.attributes.position;
        for (let k = 0; k < j.count; k++) {
          let y = pos.getY(k) + dt * (18 + (j.seeds[k] * 22));
          const top = j.height + 60 + j.seeds[k] * 40;
          if (y > top) y = j.height + (j.seeds[k] * 10);
          pos.setY(k, y);
        }
        pos.needsUpdate = true;
      }
      for (const l of jetLines) {
        l.segments.material.uniforms.uTime.value = elapsedTime;
      }
      for (const f of filaments) {
        f.points.material.uniforms.uTime.value = elapsedTime;
        const pos = f.geom.attributes.position;
        for (let k = 0; k < f.count; k++) {
          f.pathT[k] = (f.pathT[k] + dt * 0.05) % 1;
          const t = f.pathT[k];
          const sway = Math.sin(t * Math.PI) * (8 + (k % 5) * 4);
          pos.setXYZ(k,
            THREE.MathUtils.lerp(f.a.x, f.b.x, t),
            -70 + sway,
            THREE.MathUtils.lerp(f.a.z, f.b.z, t)
          );
        }
        pos.needsUpdate = true;
      }
    },
    setReducedMotion() {},
    dispose() {
      for (let i = 0; i < disposables.length; i++) disposables[i].dispose();
      disposables.length = 0;
      pillars.length = 0;
      jets.length = 0;
      jetLines.length = 0;
      filaments.length = 0;
      object3D.removeFromParent();
    }
  };

  return api;
}
