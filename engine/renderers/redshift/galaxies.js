import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

function createGlowSprite() {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return null;
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  const cx = 32;
  const cy = 32;
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.22, 'rgba(255,255,255,0.7)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const GALAXY_VERTEX = `
  attribute float aSize;
  attribute float aHII;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  varying float vHII;
  varying float vPhase;
  varying vec3 vColor;
  void main() {
    vHII = aHII;
    vPhase = aPhase;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (360.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const GALAXY_FRAGMENT = `
  uniform sampler2D uSprite;
  uniform float uTime;
  varying float vHII;
  varying float vPhase;
  varying vec3 vColor;
  void main() {
    vec4 sprite = texture2D(uSprite, gl_PointCoord);
    float phase = uTime * (6.28318 / 4.0) + vPhase * 6.28318;
    float pulse = 1.0 + 0.55 * pow(max(0.0, sin(phase)), 3.0);
    if (vHII < 0.5) {
      pulse = 1.0 + 0.16 * pow(max(0.0, sin(phase + 0.9)), 5.0);
    }
    float alpha = sprite.a * pulse;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor * pulse, alpha);
  }
`;

const TIDE_VERTEX = `
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (360.0 / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const TIDE_FRAGMENT = `
  uniform sampler2D uSprite;
  varying vec3 vColor;
  void main() {
    vec4 sprite = texture2D(uSprite, gl_PointCoord);
    if (sprite.a < 0.01) discard;
    gl_FragColor = vec4(vColor, sprite.a);
  }
`;

const SPIRAL_ARMS = 2;
const TAU = Math.PI * 2;

function createGalaxyPoints(count, scale, tilt, params = {}) {
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const hii = new Float32Array(count);
  const phases = new Float32Array(count);
  const colors = new Float32Array(count * 3);
  const baseRadii = new Float32Array(count);
  const baseAngles = new Float32Array(count);

  const coreRadius = 0.14;
  const coreColor = new THREE.Color(1.0, 0.94, 0.78);
  const armColorInner = new THREE.Color(0.62, 0.82, 1.0);
  const armColorOuter = new THREE.Color(0.95, 0.58, 0.42);
  const hiiColor = new THREE.Color(0.72, 0.95, 1.0);

  for (let i = 0; i < count; i++) {
    const arm = i % SPIRAL_ARMS;
    const u = Math.pow(Math.random(), 0.75);
    const r = (coreRadius + u * 0.86) * scale;
    const theta = u * 4.6 + arm * Math.PI + (Math.random() - 0.5) * 0.22;
    const zJitter = (Math.random() - 0.5) * 0.06 * scale;
    positions[i * 3] = Math.cos(theta) * r;
    positions[i * 3 + 1] = zJitter;
    positions[i * 3 + 2] = Math.sin(theta) * r;

    const isHII = u > 0.42 && Math.random() < 0.3;
    hii[i] = isHII ? 1 : 0;
    phases[i] = (u * 2.4 + arm * 0.7) % 1;

    sizes[i] = (isHII ? 2.6 : 1.6) + Math.random() * 1.8;

    const mixT = u;
    const c = isHII ? hiiColor : armColorInner.clone().lerp(armColorOuter, mixT);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;

    baseRadii[i] = r;
    baseAngles[i] = theta;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aHII', new THREE.BufferAttribute(hii, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const sprite = createGlowSprite();
  const material = new THREE.ShaderMaterial({
    vertexShader: GALAXY_VERTEX,
    fragmentShader: GALAXY_FRAGMENT,
    uniforms: {
      uSprite: { value: sprite },
      uTime: { value: 0 },
      uPixelRatio: { value: 1 }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  if (!sprite) material.fragmentShader = material.fragmentShader.replace('texture2D(uSprite, gl_PointCoord)', 'vec4(1.0)');

  const points = new THREE.Points(geometry, material);
  points.rotation.x = tilt;

  return { points, positions, baseRadii, baseAngles, count, scale, geometry, material, sprite, params };
}

function createTideStream(count, scale, params = {}) {
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const colors = new Float32Array(count * 3);

  const state = {
    radii: new Float32Array(count),
    angles: new Float32Array(count),
    speeds: new Float32Array(count),
    radii0: new Float32Array(count)
  };

  const c = new THREE.Color(0.62, 0.82, 1.0);
  for (let i = 0; i < count; i++) {
    const u = Math.pow(Math.random(), 0.7);
    const r0 = (0.9 + u * 2.2) * scale;
    const theta = (Math.random() - 0.5) * 2.4;
    positions[i * 3] = Math.cos(theta) * r0;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 0.05 * scale;
    positions[i * 3 + 2] = Math.sin(theta) * r0;
    sizes[i] = 1.1 + Math.random() * 1.3;
    colors[i * 3] = c.r * (0.5 + u * 0.5);
    colors[i * 3 + 1] = c.g * (0.5 + u * 0.5);
    colors[i * 3 + 2] = c.b;
    state.radii[i] = r0;
    state.angles[i] = theta;
    state.radii0[i] = r0;
    state.speeds[i] = (0.25 + Math.random() * 0.5) * (1 / Math.pow(Math.max(0.35, u), 1.5));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const sprite = createGlowSprite();
  const material = new THREE.ShaderMaterial({
    vertexShader: TIDE_VERTEX,
    fragmentShader: TIDE_FRAGMENT,
    uniforms: {
      uSprite: { value: sprite },
      uPixelRatio: { value: 1 }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  if (!sprite) material.fragmentShader = material.fragmentShader.replace('texture2D(uSprite, gl_PointCoord)', 'vec4(1.0)');

  const points = new THREE.Points(geometry, material);

  const update = (dt, elapsedTime) => {
    const pos = geometry.attributes.position;
    for (let i = 0; i < count; i++) {
      state.angles[i] += state.speeds[i] * dt;
      state.radii[i] -= state.speeds[i] * 2.2 * dt;
      let r = state.radii[i];
      let a = state.angles[i];
      if (r < scale * 0.14) {
        r = state.radii0[i] * (0.9 + Math.random() * 0.25);
        a = (Math.random() - 0.5) * 2.6;
        state.radii[i] = r;
        state.angles[i] = a;
      }
      const sway = Math.sin(elapsedTime * 0.6 + i * 0.13) * 4;
      pos.setXYZ(i, Math.cos(a) * r, sway - 8, Math.sin(a) * r * 0.62);
    }
    pos.needsUpdate = true;
  };

  return { points, count, scale, geometry, material, sprite, update };
}

export function createGalaxies(options = {}) {
  const reducedMotion = Boolean(options.reducedMotion);
  const pixelRatio = options.pixelRatio || 1;
  const extentX = options.extentX || 700;
  const tideCount = options.tideCount || 6000;

  const object3D = new THREE.Group();
  const disposables = [];
  const galaxies = [];
  const tides = [];

  const galaxyDefs = [
    { x: -extentX * 0.72, y: 40, z: -520, scale: 130, tilt: 1.15, count: 520, rotationPeriod: 205 },
    { x: extentX * 0.66, y: -30, z: -600, scale: 100, tilt: -1.05, count: 420, rotationPeriod: 195 }
  ];

  for (const def of galaxyDefs) {
    const galaxy = createGalaxyPoints(def.count, def.scale, def.tilt, def);
    galaxy.points.position.set(def.x, def.y, def.z);
    galaxy.rotationPeriod = def.rotationPeriod;
    galaxy.rotAngle = Math.random() * TAU;
    object3D.add(galaxy.points);
    galaxies.push(galaxy);
    disposables.push(galaxy.geometry, galaxy.material);
    if (galaxy.sprite) disposables.push(galaxy.sprite);
  }

  const tideDef = { x: -extentX * 0.35, y: -60, z: -680, scale: 70, count: tideCount };
  const tide = createTideStream(tideDef.count, tideDef.scale, tideDef);
  tide.points.position.set(tideDef.x, tideDef.y, tideDef.z);
  object3D.add(tide.points);
  tides.push(tide);
  disposables.push(tide.geometry, tide.material);
  if (tide.sprite) disposables.push(tide.sprite);

  const api = {
    object3D,
    drawCalls: galaxies.length + tides.length,
    setPixelRatio(ratio) {
      for (const g of galaxies) g.material.uniforms.uPixelRatio.value = ratio;
      for (const t of tides) t.material.uniforms.uPixelRatio.value = ratio;
    },
    update(deltaTime, elapsedTime) {
      const dt = Math.min(Math.max(deltaTime || 0, -0.1), 0.1);
      for (const g of galaxies) {
        g.material.uniforms.uTime.value = elapsedTime;
        const spin = (dt * TAU) / g.rotationPeriod;
        g.rotAngle += spin;
        const pos = g.geometry.attributes.position;
        for (let i = 0; i < g.count; i++) {
          const r = g.baseRadii[i];
          const a = g.baseAngles[i] + g.rotAngle;
          pos.setXYZ(i, Math.cos(a) * r, pos.getY(i), Math.sin(a) * r);
        }
        pos.needsUpdate = true;
      }
      for (const t of tides) {
        t.update(dt, elapsedTime);
      }
    },
    setReducedMotion() {},
    dispose() {
      for (let i = 0; i < disposables.length; i++) disposables[i].dispose();
      disposables.length = 0;
      galaxies.length = 0;
      tides.length = 0;
      object3D.removeFromParent();
    }
  };

  return api;
}
