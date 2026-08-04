import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const SLICE_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SLICE_FRAGMENT = `
  uniform float uT;
  uniform float uAxisT;
  uniform float uTime;
  uniform float uFlowSpeed;
  uniform float uBrightness;
  varying vec2 vUv;

  vec3 cm_spectrumLUT(float t);
  float cm_fbm6(vec2 p);

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float radius = length(p);
    float band = smoothstep(0.52, 0.42, radius) * smoothstep(0.0, 0.06, radius);
    float ringLines = 0.0;
    float rings = radius * 9.0 + uTime * uFlowSpeed * 0.06;
    float rng = fract(rings);
    ringLines = pow(1.0 - abs(rng - 0.5) * 2.0, 24.0) * smoothstep(0.5, 0.3, radius);
    float centered = uT - 0.5;
    float sliceColor = clamp(uAxisT + centered * 0.7, 0.0, 1.0);
    vec3 color = cm_spectrumLUT(sliceColor);
    float grain = cm_fbm6(vUv * 4.0 + vec2(uTime * uFlowSpeed * 0.05, 0.0));
    color *= 0.62 + grain * 0.5;
    float flow = cm_fbm6(vUv * 7.0 - vec2(0.0, uTime * uFlowSpeed * 0.08));
    color = mix(color, vec3(1.0), smoothstep(0.72, 0.9, flow) * 0.5);
    float proximity = exp(-abs(centered) * 3.2);
    float alpha = (band * (0.16 + proximity * 0.5) + ringLines * 0.3) * uBrightness;
    alpha = clamp(alpha, 0.0, 0.85);
    color += vec3(0.5, 0.7, 1.0) * ringLines * 0.4;
    if (alpha < 0.006) discard;
    gl_FragColor = vec4(color * (0.5 + proximity * 0.5), alpha);
  }
`;

export function createLightCone(options = {}) {
  const slices = options.slices || 56;
  const extentX = options.extentX || 700;
  const radiusMax = options.radiusMax || 560;
  const radiusNow = options.radiusNow || 150;
  const opacity = options.opacity ?? 1;
  const reducedMotion = Boolean(options.reducedMotion);
  const axisT = options.axisT ?? 0.5;
  const commonPrefix = options.commonPrefix || '';

  const object3D = new THREE.Group();
  const meshes = [];
  const uniforms = [];
  const vertexShader = SLICE_VERTEX;
  const fragmentShader = commonPrefix + '\n' + SLICE_FRAGMENT;

  const shared = { uTime: { value: 0 }, uFlowSpeed: { value: reducedMotion ? 0 : 0.1 }, uAxisT: { value: axisT }, uBrightness: { value: opacity } };

  for (let i = 0; i < slices; i++) {
    const t = slices === 1 ? 0.5 : i / (slices - 1);
    const x = THREE.MathUtils.lerp(-extentX, extentX, t);
    const radius = radiusNow + Math.abs(x) * ((radiusMax - radiusNow) / extentX);
    const geometry = new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1);
    const u = { ...shared, uT: { value: t } };
    uniforms.push(u);
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.x = x;
    mesh.renderOrder = 1;
    object3D.add(mesh);
    meshes.push(mesh);
  }

  const api = {
    object3D,
    drawCalls: slices,
    setAxisT(t) {
      shared.uAxisT.value = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
    },
    setFlowSpeed(speed) {
      shared.uFlowSpeed.value = reducedMotion ? 0 : Math.max(0, Number(speed) || 0);
    },
    setOpacity(value) {
      shared.uBrightness.value = Math.max(0, Number(value) ?? 1);
    },
    update(deltaTime, elapsedTime) {
      shared.uTime.value = elapsedTime;
    },
    setReducedMotion(value) {
      if (value) shared.uFlowSpeed.value = 0;
    },
    dispose() {
      for (let i = 0; i < meshes.length; i++) {
        object3D.remove(meshes[i]);
        meshes[i].geometry.dispose();
        meshes[i].material.dispose();
      }
      meshes.length = 0;
      uniforms.length = 0;
    }
  };

  return api;
}
