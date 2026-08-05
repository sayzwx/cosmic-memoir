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

    float rim = pow(1.0 - rN, 2.2);
    float density = cm_fbm6(vLocal.xz * 0.045 + vec2(uPhase, uTime * 0.008));
    density = mix(density, 1.0, hN * 0.45);
    float body = smoothstep(0.62, 0.25, rN) * (0.35 + density * 0.6);

    float edgeJitter = cm_fbm6(vLocal.xz * 0.08 + vec2(0.0, uTime * 0.012));
    float ionFront = smoothstep(0.86, 0.98, fract(hN * 0.55 + uTime * uSpeed + uPhase));
    float ionGlow = smoothstep(0.82, 0.99, fract(hN * 0.55 + uTime * uSpeed + uPhase)) 
                   * smoothstep(0.99, 0.82, fract(hN * 0.55 + uTime * uSpeed + uPhase));

    float dust = cm_fbm6(vLocal.xz * 0.15 + vec2(uPhase * 3.0, uTime * 0.006));
    float rimJitter = smoothstep(0.5, 0.15, rN + (edgeJitter - 0.5) * 0.35);

    float slit = smoothstep(0.3, 0.02, abs(hN - 0.5)) * 0.5;

    vec3 blue = vec3(0.35, 0.61, 1.0);
    vec3 base = mix(uBase, cm_spectrumLUT(clamp(uAxisT + 0.06, 0.0, 1.0)), 0.35);
    vec3 color = base * (0.4 + rim * 0.75 + dust * 0.55);
    color = mix(color, blue * 1.5, ionGlow * ionFront * 0.9);
    color = mix(color, vec3(1.0, 0.93, 0.8), pow(slit, 2.0) * 0.8);

    float alpha = (body * rimJitter + ionGlow * 0.45 + slit * 0.5) * uBrightness;
    alpha = clamp(alpha, 0.0, 0.92);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

const JET_VERTEX = `
  attribute float aSize;
  attribute float aSeed;
  varying float vSeed;
  void main() {
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const JET_FRAGMENT = `
  uniform float uTime;
  uniform float uOpacity;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = 1.0 - smoothstep(0.0, 0.9, length(p));
    float tw = 0.7 + 0.3 * sin(uTime * 3.0 + vSeed * 40.0);
    vec3 color = mix(vec3(0.35, 0.61, 1.0), vec3(0.75, 0.95, 1.0), tw);
    gl_FragColor = vec4(color, d * tw * uOpacity);
  }
`;

const FILAMENT_VERTEX = `
  varying vec2 vUv;
  varying vec3 vLocal;
  void main() {
    vUv = uv;
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FILAMENT_FRAGMENT = `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vLocal;

  float cm_fbm6(vec2 p);

  void main() {
    float sway = cm_fbm6(vUv * 6.0 + vec2(uTime * 0.02, vLocal.y * 0.01));
    float bead = pow(1.0 - abs(fract(vUv.x * 9.0 + uTime * 0.05) * 2.0 - 1.0), 8.0);
    float pulse = 0.55 + 0.45 * sin(uTime * 0.8 + vUv.x * 12.0);
    float alpha = (0.35 + sway * 0.4 + bead * 0.7) * uOpacity * pulse;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(0.32, 0.28, 0.55, alpha);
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

  const filamentPositions = [];
  for (let i = 0; i < pillarCount; i++) {
    for (let j = i + 1; j < pillarCount; j++) {
      const a = positions[i];
      const b = positions[j];
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      if (dist > 60 && dist < 560) filamentPositions.push([a, b]);
    }
  }

  for (let i = 0; i < pillarCount; i++) {
    const { x, z } = positions[i];
    const height = 110 + rand() * 90;
    const radius = 26 + rand() * 20;
    const rotationPeriod = 60 + rand() * 60;

    const geometry = new THREE.CylinderGeometry(radius * 0.55, radius, height, 12, 20, true);
    const phase = rand() * 6.28;
    const speed = reducedMotion ? 0 : 0.012 + rand() * 0.012;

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
    const jetSizes = new Float32Array(jetCount);
    const jetSeeds = new Float32Array(jetCount);
    for (let k = 0; k < jetCount; k++) {
      const a = rand() * Math.PI * 2;
      const r = (rand() * 0.7 + 0.3) * radius * 0.4;
      jetPositions[k * 3] = Math.cos(a) * r;
      jetPositions[k * 3 + 1] = height + rand() * 60;
      jetPositions[k * 3 + 2] = Math.sin(a) * r;
      jetSizes[k] = 2 + rand() * 5;
      jetSeeds[k] = rand();
    }
    const jetGeometry = new THREE.BufferGeometry();
    jetGeometry.setAttribute('position', new THREE.BufferAttribute(jetPositions, 3));
    jetGeometry.setAttribute('aSize', new THREE.BufferAttribute(jetSizes, 1));
    jetGeometry.setAttribute('aSeed', new THREE.BufferAttribute(jetSeeds, 1));
    const jetMaterial = new THREE.ShaderMaterial({
      vertexShader: JET_VERTEX,
      fragmentShader: JET_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: reducedMotion ? 0.35 : 0.8 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const jetPoints = new THREE.Points(jetGeometry, jetMaterial);
    jetPoints.position.copy(mesh.position);
    jetPoints.renderOrder = 3;
    object3D.add(jetPoints);

    pillars.push({ mesh, phase, speed, rotationPeriod, height, radius, jets: jetGeometry });
    jets.push({ points: jetPoints, positions: jetPositions, seeds: jetSeeds, count: jetCount, height, radius, phase });
    disposables.push(geometry, material, jetGeometry, jetMaterial);
  }

  let filamentLine = null;
  let filamentMaterial = null;
  if (filamentPositions.length) {
    const points = [];
    for (const [a, b] of filamentPositions) {
      const dist = Math.hypot(a.x - b.x, a.z - b.z);
      const segments = Math.max(3, Math.min(8, Math.round(dist / 60)));
      for (let s = 0; s <= segments; s++) {
        const t = s / segments;
        const swayY = Math.sin(t * Math.PI) * (10 + rand() * 26);
        points.push(new THREE.Vector3(
          THREE.MathUtils.lerp(a.x, b.x, t),
          -70 + swayY,
          THREE.MathUtils.lerp(a.z, b.z, t)
        ));
      }
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    filamentMaterial = new THREE.ShaderMaterial({
      vertexShader: FILAMENT_VERTEX,
      fragmentShader: commonPrefix + '\n' + FILAMENT_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: reducedMotion ? 0.2 : 0.55 }
      },
      transparent: true,
      depthWrite: false
    });
    filamentLine = new THREE.Line(geometry, filamentMaterial);
    filamentLine.renderOrder = 1;
    object3D.add(filamentLine);
    disposables.push(geometry, filamentMaterial);
  }

  const api = {
    object3D,
    drawCalls: pillars.length * 2 + (filamentLine ? 1 : 0),
    setAxisT(t) {
      const v = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
      for (const p of pillars) p.mesh.material.uniforms.uAxisT.value = v;
    },
    setOpacity(value) {
      const v = Math.max(0, Number(value) ?? 1);
      for (const p of pillars) p.mesh.material.uniforms.uBrightness.value = v;
      for (const j of jets) j.points.material.uniforms.uOpacity.value = reducedMotion ? 0.35 : 0.8 * v;
      if (filamentMaterial) filamentMaterial.uniforms.uOpacity.value = reducedMotion ? 0.2 : 0.55 * v;
    },
    update(deltaTime, elapsedTime) {
      const dt = Math.min(Math.max(deltaTime || 0, 0), 0.1);
      for (const p of pillars) {
        p.mesh.material.uniforms.uTime.value = elapsedTime;
        if (reducedMotion) continue;
        p.mesh.rotation.y += (dt * Math.PI * 2) / p.rotationPeriod;
        p.mesh.position.y = -70 + p.height * 0.5 + Math.sin(elapsedTime * 0.05 + p.phase) * 4;
      }
      for (const j of jets) {
        j.points.material.uniforms.uTime.value = elapsedTime;
        if (reducedMotion) continue;
        const pos = j.points.geometry.attributes.position;
        for (let k = 0; k < j.count; k++) {
          let y = pos.getY(k) + dt * (18 + (j.seeds[k] * 22));
          const top = j.height + 60 + j.seeds[k] * 40;
          if (y > top) y = j.height + (j.seeds[k] * 10);
          pos.setY(k, y);
        }
        pos.needsUpdate = true;
      }
      if (filamentMaterial) filamentMaterial.uniforms.uTime.value = elapsedTime;
    },
    setReducedMotion(value) {
      if (!value) return;
      for (const p of pillars) p.mesh.material.uniforms.uSpeed.value = 0;
    },
    dispose() {
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
      disposables.length = 0;
      pillars.length = 0;
      jets.length = 0;
      object3D.removeFromParent();
    }
  };

  return api;
}
