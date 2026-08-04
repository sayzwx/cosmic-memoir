import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { spectrumColor } from './redshiftColor.js';

const AXIS_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AXIS_FRAGMENT = `
  uniform float uAxisT;
  uniform float uTime;
  varying vec2 vUv;

  vec3 cm_spectrumLUT(float t);

  void main() {
    float x = vUv.x;
    vec3 color = cm_spectrumLUT(uAxisT);
    float resonance = exp(-abs(x - uAxisT) * 6.0);
    float glow = exp(-abs(x - uAxisT) * 2.2) * 0.5;
    float shimmer = 0.75 + 0.25 * sin(x * 90.0 - uTime * 2.4);
    float alpha = (resonance * 0.9 + glow * 0.5) * shimmer;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(color * (1.0 + resonance * 1.6), alpha);
  }
`;

function createLabelTexture(text, colorCss) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return null;
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = colorCss || '#ffffff';
  ctx.font = '300 22px "JetBrains Mono", monospace, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text || ''), 128, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createTimeAxis(options = {}) {
  const extentX = options.extentX || 700;
  const y = options.y ?? -70;
  const reducedMotion = Boolean(options.reducedMotion);
  let axisT = options.axisT ?? 0.5;
  const commonPrefix = options.commonPrefix || '';

  const object3D = new THREE.Group();

  const coreGeometry = new THREE.PlaneGeometry(extentX * 2, 3, 1, 1);
  const coreMaterial = new THREE.ShaderMaterial({
    vertexShader: AXIS_VERTEX,
    fragmentShader: commonPrefix + '\n' + AXIS_FRAGMENT,
    uniforms: { uAxisT: { value: axisT }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const core = new THREE.Mesh(coreGeometry, coreMaterial);
  core.renderOrder = 7;
  object3D.add(core);

  const tickCount = 25;
  const tickPositions = new Float32Array(tickCount * 6);
  const tickColors = new Float32Array(tickCount * 6);
  const tickColor = new THREE.Color();
  for (let i = 0; i < tickCount; i++) {
    const t = tickCount === 1 ? 0.5 : i / (tickCount - 1);
    const x = THREE.MathUtils.lerp(-extentX, extentX, t);
    const tickLen = 7 + (i % 5 === 0 ? 7 : 0);
    tickPositions[i * 6] = x;
    tickPositions[i * 6 + 1] = y - tickLen;
    tickPositions[i * 6 + 2] = 0;
    tickPositions[i * 6 + 3] = x;
    tickPositions[i * 6 + 4] = y + tickLen;
    tickPositions[i * 6 + 5] = 0;
    spectrumColor(t, tickColor);
    for (let v = 0; v < 2; v++) {
      tickColors[i * 6 + v * 3] = tickColor.r;
      tickColors[i * 6 + v * 3 + 1] = tickColor.g;
      tickColors[i * 6 + v * 3 + 2] = tickColor.b;
    }
  }
  const tickGeometry = new THREE.BufferGeometry();
  tickGeometry.setAttribute('position', new THREE.BufferAttribute(tickPositions, 3));
  tickGeometry.setAttribute('color', new THREE.BufferAttribute(tickColors, 3));
  const tickMaterial = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.8
  });
  const ticks = new THREE.LineSegments(tickGeometry, tickMaterial);
  ticks.renderOrder = 6;
  object3D.add(ticks);

  const sliderGroup = new THREE.Group();
  sliderGroup.position.set(THREE.MathUtils.lerp(-extentX, extentX, axisT), y, 0);
  const diamondGeometry = new THREE.OctahedronGeometry(8, 0);
  const diamondMaterial = new THREE.MeshBasicMaterial({
    color: 0xfff4e0,
    transparent: true,
    opacity: 0.95,
    depthWrite: false
  });
  const diamond = new THREE.Mesh(diamondGeometry, diamondMaterial);
  sliderGroup.add(diamond);
  const diamondGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  diamondGlow.position.z = -1;
  sliderGroup.add(diamondGlow);
  const sliderHit = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 46),
    new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
  );
  sliderHit.userData.slider = true;
  sliderGroup.add(sliderHit);
  sliderGroup.renderOrder = 8;
  object3D.add(sliderGroup);

  const labelMaterial = new THREE.SpriteMaterial({
    map: createLabelTexture('现在', '#f0d94e'),
    transparent: true,
    depthWrite: false,
    opacity: 0.92
  });
  const label = new THREE.Sprite(labelMaterial);
  label.scale.set(110, 28, 1);
  label.position.set(0, 34, 0);
  sliderGroup.add(label);

  let rotation = 0;

  const api = {
    object3D,
    core,
    diamond,
    sliderGroup,
    sliderHit,
    label,
    labelMaterial,
    drawCalls: 4,
    setAxisT(t) {
      axisT = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
      coreMaterial.uniforms.uAxisT.value = axisT;
      sliderGroup.position.x = THREE.MathUtils.lerp(-extentX, extentX, axisT);
    },
    getAxisT() {
      return axisT;
    },
    setLabel(text, colorCss) {
      if (this._lastLabel === String(text) && this._lastColor === String(colorCss)) return;
      this._lastLabel = String(text);
      this._lastColor = String(colorCss);
      const texture = createLabelTexture(text, colorCss);
      if (texture) {
        if (labelMaterial.map) labelMaterial.map.dispose();
        labelMaterial.map = texture;
        labelMaterial.needsUpdate = true;
      }
    },
    pulse(duration) {
      rotation = Math.max(rotation, duration || 0.5);
    },
    update(deltaTime, elapsedTime) {
      coreMaterial.uniforms.uTime.value = elapsedTime;
      diamond.rotation.x = elapsedTime * (reducedMotion ? 0 : 0.5);
      diamond.rotation.y = elapsedTime * (reducedMotion ? 0 : 0.7);
      const pulse = 1 + Math.sin(elapsedTime * (reducedMotion ? 0 : 3.2)) * 0.08;
      diamond.scale.setScalar(pulse);
      if (rotation > 0) {
        rotation -= deltaTime;
        diamondGlow.material.opacity = 0.35 + 0.55 * rotation;
      } else {
        diamondGlow.material.opacity = 0.35;
      }
    },
    setReducedMotion(value) {},
    dispose() {
      object3D.remove(core, ticks, sliderGroup);
      coreGeometry.dispose();
      coreMaterial.dispose();
      tickGeometry.dispose();
      tickMaterial.dispose();
      diamondGeometry.dispose();
      diamondMaterial.dispose();
      diamondGlow.geometry.dispose();
      diamondGlow.material.dispose();
      sliderHit.geometry.dispose();
      sliderHit.material.dispose();
      if (labelMaterial.map) labelMaterial.map.dispose();
      labelMaterial.dispose();
    }
  };

  return api;
}

export function ageLabelFor(t) {
  const x = Math.max(0, Math.min(1, Number(t) || 0.5));
  if (x < 0.08) return '宇宙 1 亿岁';
  if (x < 0.2) return '宇宙 10 亿岁';
  if (x < 0.34) return '宇宙 30 亿岁';
  if (x < 0.46) return '宇宙 80 亿岁';
  if (x < 0.56) return '现在 · 138 亿岁';
  if (x < 0.68) return '宇宙 200 亿岁';
  if (x < 0.82) return '宇宙 500 亿岁';
  if (x < 0.93) return '宇宙 800 亿岁';
  return '宇宙 1000 亿岁后';
}
