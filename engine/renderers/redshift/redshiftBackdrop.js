import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { MAX_ENVIRONMENT_BUDGET } from '../darkMatter/qualityBudgets.js';
import { createRandom, disposeRenderable } from '../darkMatter/math.js';

const BACKGROUND_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BACKGROUND_FRAGMENT = `
  uniform float uTime;
  uniform float uAxisT;
  uniform float uMotion;
  uniform float uOpacity;
  varying vec2 vUv;

  vec3 cm_spectrumLUT(float t);
  float cm_fbm6(vec2 p);
  mat2 cm_rotate2D(float angle);

  void main() {
    vec2 uv = vUv;
    vec2 p = uv - 0.5;
    float r = length(p);
    float t = clamp(uAxisT, 0.0, 1.0);
    vec3 base = cm_spectrumLUT(t);

    float driftX = uTime * 0.02 * uMotion;
    float driftY = uTime * 0.013 * uMotion;
    float cloud1 = cm_fbm6(p * 3.2 + vec2(driftX, driftY * 0.6));
    float cloud2 = cm_fbm6(p * 5.0 + vec2(-driftX * 0.8, driftY) + vec2(4.1, 9.7));
    float cloud3 = cm_fbm6(p * 8.0 + vec2(driftX * 0.5, -driftY * 0.5) + vec2(2.2, 5.5));

    float edge = smoothstep(0.62, 0.12, r);
    float nebula = cloud1 * 0.62 + cloud2 * 0.28 + cloud3 * 0.1;
    nebula = pow(nebula, 1.35);

    vec3 cool = base * 0.42;
    vec3 warm = base * 1.15;
    vec3 color = mix(cool, warm, smoothstep(0.35, 0.85, cloud2));
    color *= 0.35 + nebula * 1.4;
    color += base * pow(cloud3, 2.0) * 0.5;

    float alpha = edge * min(1.0, nebula * 1.7 + 0.12) * uOpacity;
    float vignette = smoothstep(1.0, 0.35, r);
    alpha *= mix(0.4, 1.0, vignette);

    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

const STAR_VERTEX = `
  attribute float aLayer;
  attribute float aSeed;
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uMotion;
  uniform float uMaxSize;
  uniform float uAxisT;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float speed = .006 + aLayer * .016;
    float angle = uTime * speed * uMotion + aSeed * 6.283;
    float c = cos(angle), s = sin(angle);
    vec3 p = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c);
    float compress = 0.62 + uAxisT * 0.76;
    p *= compress;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float twinkle = mix(1.0, .7 + .3 * sin(uTime * (.35 + aSeed * 1.7) + aSeed * 57.0), uMotion);
    gl_PointSize = clamp(aSize * twinkle, .5, uMaxSize) * uPixelRatio;
    gl_Position = projectionMatrix * mv;
    vColor = aColor * (.72 + .32 * twinkle);
    vAlpha = (.4 + aLayer * .22) * twinkle;
  }
`;

const STAR_FRAGMENT = `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = abs(gl_PointCoord - .5);
    float d = p.x + p.y;
    if (d > .5) discard;
    float aa = max(fwidth(d) * .7, .025);
    float edge = 1.0 - smoothstep(.5 - aa, .5, d);
    gl_FragColor = vec4(vColor, edge * vAlpha);
  }
`;

const PALETTE = [[.56, .77, 1.], [.86, .91, 1.], [1., .86, .65], [.42, .84, 1.], [1., .68, .42]];

export function createRedshiftBackdrop(options = {}) {
  const commonPrefix = options.commonPrefix || '';
  const quality = options.quality || 'high';
  const mobile = Boolean(options.mobile);
  const reducedMotion = Boolean(options.reducedMotion);
  const pixelRatio = options.pixelRatio || 1;
  const axisT = options.axisT ?? 0.5;

  const object3D = new THREE.Group();

  const backgroundMaterial = new THREE.ShaderMaterial({
    vertexShader: BACKGROUND_VERTEX,
    fragmentShader: commonPrefix + '\n' + BACKGROUND_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uAxisT: { value: axisT },
      uMotion: { value: reducedMotion ? 0 : 1 },
      uOpacity: { value: 0 }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending
  });
  const background = new THREE.Mesh(new THREE.PlaneGeometry(4200, 2600), backgroundMaterial);
  background.position.set(0, 0, -1700);
  background.renderOrder = 0;
  background.frustumCulled = false;
  object3D.add(background);

  const starCapacity = Math.min(MAX_ENVIRONMENT_BUDGET.stars, mobile ? 4000 : 7000);
  const random = createRandom(options.seed ?? 2024);
  const starPositions = new Float32Array(starCapacity * 3);
  const starColors = new Float32Array(starCapacity * 3);
  const starLayers = new Float32Array(starCapacity);
  const starSeeds = new Float32Array(starCapacity);
  const starSizes = new Float32Array(starCapacity);
  const radius = 1500;
  for (let i = 0; i < starCapacity; i++) {
    const slot = i % 10;
    const layer = slot < 6 ? 0 : slot < 9 ? 1 : 2;
    const range = layer === 0 ? [.78, 1.08] : layer === 1 ? [.48, .76] : [.24, .46];
    const z = random() * 2 - 1;
    const angle = random() * Math.PI * 2;
    const planar = Math.sqrt(1 - z * z);
    const distance = radius * (range[0] + random() * (range[1] - range[0]));
    const i3 = i * 3;
    starPositions[i3] = Math.cos(angle) * planar * distance;
    starPositions[i3 + 1] = z * distance;
    starPositions[i3 + 2] = Math.sin(angle) * planar * distance;
    const palette = PALETTE[Math.min(PALETTE.length - 1, Math.floor(random() * PALETTE.length))];
    const energy = .82 + random() * .3;
    starColors[i3] = palette[0] * energy;
    starColors[i3 + 1] = palette[1] * energy;
    starColors[i3 + 2] = palette[2] * energy;
    starLayers[i] = layer;
    starSeeds[i] = random();
    const base = layer === 0 ? .5 : layer === 1 ? .8 : 1.15;
    starSizes[i] = Math.min(8, base + Math.pow(random(), layer === 2 ? 5 : 8) * (layer === 2 ? 6.85 : 4.2));
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('aColor', new THREE.BufferAttribute(starColors, 3));
  starGeometry.setAttribute('aLayer', new THREE.BufferAttribute(starLayers, 1));
  starGeometry.setAttribute('aSeed', new THREE.BufferAttribute(starSeeds, 1));
  starGeometry.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  const starMaterial = new THREE.ShaderMaterial({
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uMotion: { value: reducedMotion ? 0 : 1 },
      uMaxSize: { value: mobile ? 6 : 8 },
      uAxisT: { value: axisT }
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const stars = new THREE.Points(starGeometry, starMaterial);
  stars.frustumCulled = false;
  stars.renderOrder = 1;
  object3D.add(stars);

  const api = {
    object3D,
    drawCalls: 2,
    setAxisT(t) {
      const value = THREE.MathUtils.clamp(Number(t) || 0, 0, 1);
      backgroundMaterial.uniforms.uAxisT.value = value;
      starMaterial.uniforms.uAxisT.value = value;
    },
    setPixelRatio(value = 1) {
      starMaterial.uniforms.uPixelRatio.value = THREE.MathUtils.clamp(value || 1, .5, 2);
    },
    setReducedMotion(value = true) {
      const motion = value ? 0 : 1;
      backgroundMaterial.uniforms.uMotion.value = motion;
      starMaterial.uniforms.uMotion.value = motion;
    },
    reveal() {
      backgroundMaterial.uniforms.uOpacity.value = 1;
    },
    update(delta, elapsed) {
      const t = Number.isFinite(elapsed) ? elapsed : (backgroundMaterial.uniforms.uTime.value + (delta || 0));
      backgroundMaterial.uniforms.uTime.value = t;
      starMaterial.uniforms.uTime.value = t;
    },
    dispose() {
      disposeRenderable(background);
      disposeRenderable(stars);
      object3D.removeFromParent();
    }
  };
  return api;
}