import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

function createStarSprite() {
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
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.9)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.18)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(32, 1); ctx.lineTo(32, 63);
  ctx.moveTo(1, 32); ctx.lineTo(63, 32);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const FLOW_VERTEX = `
  attribute vec2 aUZ;
  attribute float aTailFactor;
  attribute vec3 aDir;
  attribute float aDist;
  varying vec2 vUZ;
  varying float vTail;
  void main() {
    vUZ = aUZ;
    vTail = aTailFactor;
    vec3 offset = aDir * aTailFactor * (3.0 + aDist * 0.05);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position + offset, 1.0);
  }
`;

const FLOW_FRAGMENT = `
  uniform float uPixelRatio;
  varying vec2 vUZ;
  varying float vTail;

  vec3 cm_spectrumLUT(float t);

  void main() {
    float z = vUZ.y;
    float t = clamp(z * 0.34, 0.0, 1.0);
    vec3 color = cm_spectrumLUT(t);
    float dim = clamp(1.0 - z * 0.18, 0.22, 1.0);
    color *= dim;
    float alpha = (1.0 - vTail * 0.82) * 0.85;
    alpha *= clamp(1.0 - z * 0.14, 0.35, 1.0);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

const POINT_VERTEX = `
  attribute vec2 aUZ;
  attribute vec3 aDir;
  uniform float uPixelRatio;
  varying vec2 vUZ;
  void main() {
    vUZ = aUZ;
    gl_PointSize = (2.6 - vUZ.y * 0.5) * uPixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const POINT_FRAGMENT = `
  uniform sampler2D uSprite;
  uniform float uPixelRatio;
  varying vec2 vUZ;

  vec3 cm_spectrumLUT(float t);

  void main() {
    float z = vUZ.y;
    float t = clamp(z * 0.34, 0.0, 1.0);
    vec3 color = cm_spectrumLUT(t);
    float dim = clamp(1.0 - z * 0.22, 0.18, 1.0);
    vec4 sprite = texture2D(uSprite, gl_PointCoord);
    float alpha = sprite.a * dim;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color * sprite.rgb * dim * 1.6, alpha);
  }
`;

export function createHubbleFlow(options = {}) {
  const count = options.count || 3000;
  const extentX = options.extentX || 700;
  const extentY = options.extentY || 420;
  const extentZ = options.extentZ || 420;
  const axisCenter = options.axisCenter || 0;
  const pixelRatio = options.pixelRatio || 1;
  const commonPrefix = options.commonPrefix || '';

  const positions = new Float32Array(count * 3);
  const origins = new Float32Array(count * 3);
  const directions = new Float32Array(count * 3);
  const uz = new Float32Array(count * 2);
  const tailFactors = new Float32Array(count * 2);
  const linePositions = new Float32Array(count * 6);
  const speeds = new Float32Array(count);
  const lens = new Float32Array(count);
  const dists = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const x0 = (Math.random() * 2 - 1) * extentX * 0.92 + axisCenter;
    const phi = Math.random() * Math.PI * 2;
    const radial = 0.12 + Math.random() * 0.88;
    const dirX = (x0 / extentX) * 0.22 + (Math.random() - 0.5) * 0.14;
    const dirY = Math.sin(phi) * (0.35 + radial * 0.65);
    const dirZ = Math.cos(phi) * (0.35 + radial * 0.65);
    const dirLen = Math.hypot(dirX, dirY, dirZ);
    const u = Math.random();
    const len = 220 + radial * 620;
    origins[i * 3] = x0;
    origins[i * 3 + 1] = 0;
    origins[i * 3 + 2] = 0;
    positions[i * 3] = x0 + dirX / dirLen * u * len * 0.4;
    positions[i * 3 + 1] = dirY / dirLen * u * len * 0.4;
    positions[i * 3 + 2] = dirZ / dirLen * u * len * 0.4;
    directions[i * 3] = dirX / dirLen;
    directions[i * 3 + 1] = dirY / dirLen;
    directions[i * 3 + 2] = dirZ / dirLen;
    const z = radial * radial * 3.4;
    uz[i * 2] = u;
    uz[i * 2 + 1] = z;
    speeds[i] = (0.4 + z * 1.5) * (0.5 + Math.random() * 0.7);
    lens[i] = len;
    dists[i] = Math.hypot(x0, positions[i * 3 + 1], positions[i * 3 + 2]);
    tailFactors[i * 2] = 0;
    tailFactors[i * 2 + 1] = 1;
    linePositions[i * 6] = positions[i * 3];
    linePositions[i * 6 + 1] = positions[i * 3 + 1];
    linePositions[i * 6 + 2] = positions[i * 3 + 2];
    linePositions[i * 6 + 3] = positions[i * 3];
    linePositions[i * 6 + 4] = positions[i * 3 + 1];
    linePositions[i * 6 + 5] = positions[i * 3 + 2];
  }

  const sprite = createStarSprite();

  const pointGeometry = new THREE.BufferGeometry();
  pointGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  pointGeometry.setAttribute('aUZ', new THREE.BufferAttribute(uz, 2));
  pointGeometry.setAttribute('aDir', new THREE.BufferAttribute(directions, 3));

  const pointMaterial = new THREE.ShaderMaterial({
    vertexShader: POINT_VERTEX,
    fragmentShader: commonPrefix + '\n' + POINT_FRAGMENT,
    uniforms: {
      uSprite: { value: sprite },
      uPixelRatio: { value: pixelRatio }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  if (!sprite) pointMaterial.fragmentShader = pointMaterial.fragmentShader.replace('texture2D(uSprite, gl_PointCoord)', 'vec4(1.0)');
  const points = new THREE.Points(pointGeometry, pointMaterial);
  points.renderOrder = 3;

  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  lineGeometry.setAttribute('aUZ', new THREE.BufferAttribute(uz, 2));
  lineGeometry.setAttribute('aTailFactor', new THREE.BufferAttribute(tailFactors, 1));
  lineGeometry.setAttribute('aDir', new THREE.BufferAttribute(directions, 3));
  lineGeometry.setAttribute('aDist', new THREE.BufferAttribute(dists, 1));
  lineGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const lineMaterial = new THREE.ShaderMaterial({
    vertexShader: FLOW_VERTEX,
    fragmentShader: commonPrefix + '\n' + FLOW_FRAGMENT,
    uniforms: { uPixelRatio: { value: pixelRatio } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const lines = new THREE.LineSegments(lineGeometry, lineMaterial);
  lines.renderOrder = 2;

  const object3D = new THREE.Group();
  object3D.add(lines, points);

  let timeScale = 1;
  let reduced = false;

  const api = {
    object3D,
    drawCalls: 2,
    setReducedMotion(value) {
      reduced = Boolean(value);
      if (reduced) timeScale = 0;
    },
    setFlowSpeed(speed) {
      timeScale = reduced ? 0 : Math.max(0.05, Number(speed) || 1);
    },
    setPixelRatio(ratio) {
      pointMaterial.uniforms.uPixelRatio.value = ratio;
      lineMaterial.uniforms.uPixelRatio.value = ratio;
    },
    update(deltaTime) {
      if (reduced || !deltaTime) return;
      const dt = Math.min(Math.max(deltaTime, -0.05), 0.05) * timeScale;
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        let u = uz[i * 2] + speeds[i] * dt * 0.004;
        if (u > 1) u -= 1;
        uz[i * 2] = u;
        const len = lens[i];
        const goalX = origins[i3] + directions[i3] * (u * len * 0.4);
        const goalY = origins[i3 + 1] + directions[i3 + 1] * (u * len * 0.4);
        const goalZ = origins[i3 + 2] + directions[i3 + 2] * (u * len * 0.4);
        const step = Math.min(1, dt * 3);
        positions[i3] += (goalX - positions[i3]) * step;
        positions[i3 + 1] += (goalY - positions[i3 + 1]) * step;
        positions[i3 + 2] += (goalZ - positions[i3 + 2]) * step;
      }
      pointGeometry.attributes.position.needsUpdate = true;
      lineGeometry.attributes.position.needsUpdate = true;
    },
    dispose() {
      object3D.remove(lines, points);
      pointGeometry.dispose();
      pointMaterial.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();
      if (sprite) sprite.dispose();
    }
  };

  return api;
}
