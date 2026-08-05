import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const BEACON_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEACON_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uPulse;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float core = exp(-r * r * 7.0);
    float ring = exp(-pow(abs(r - 0.62), 2.0) * 260.0) * (0.7 + 0.3 * sin(uTime * 3.1));
    float rays = 1.0 - smoothstep(0.32, 1.0, abs(p.x * p.y) * 4.0);
    rays = pow(rays, 3.0) * exp(-r * r * 2.2) * 0.5;
    float alpha = (core * 0.9 + ring * 0.55 + rays * 0.4) * uOpacity;
    vec3 color = uColor * (1.0 + core * 1.6 + ring * 0.6);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(color, alpha);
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
  ctx.font = '600 30px "JetBrains Mono", "Noto Serif SC", monospace, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = colorCss || '#ffffff';
  ctx.shadowBlur = 12;
  ctx.fillText(String(text || ''), 128, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createAxisBeacons(options = {}) {
  const extentX = options.extentX || 700;
  const reducedMotion = Boolean(options.reducedMotion);
  const scaleAtDistance = options.scaleAtDistance ?? 0.045;

  const object3D = new THREE.Group();

  const blueColor = new THREE.Color(options.blueColor ?? 0x66c8ff);
  const redColor = new THREE.Color(options.redColor ?? 0xff5c6a);

  const makeBeacon = (x, color, label) => {
    const group = new THREE.Group();

    const haloGeometry = new THREE.PlaneGeometry(1, 1);
    const haloMaterial = new THREE.ShaderMaterial({
      vertexShader: BEACON_VERTEX,
      fragmentShader: BEACON_FRAGMENT,
      uniforms: {
        uColor: { value: color.clone() },
        uTime: { value: 0 },
        uPulse: { value: 0 },
        uOpacity: { value: 1 }
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    const halo = new THREE.Mesh(haloGeometry, haloMaterial);
    halo.renderOrder = 40;
    group.add(halo);

    const labelMaterial = new THREE.SpriteMaterial({
      map: createLabelTexture(label, color.getStyle()),
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: 0.95
    });
    const labelSprite = new THREE.Sprite(labelMaterial);
    labelSprite.renderOrder = 41;
    labelSprite.position.y = 0.62;
    group.add(labelSprite);

    const groupData = { group, halo, haloMaterial, labelSprite, labelMaterial };
    group.position.set(x, 0, 0);
    group.userData.beacon = groupData;
    object3D.add(group);
    return groupData;
  };

  const blue = makeBeacon(-extentX - 90, blueColor, '原初');
  const red = makeBeacon(extentX + 90, redColor, '终末');
  const beacons = [blue, red];

  const api = {
    object3D,
    beacons,
    drawCalls: 2,
    setReducedMotion(value) {
      for (const beacon of beacons) {
        if (value) beacon.haloMaterial.uniforms.uTime.value = 0;
      }
    },
    update(deltaTime, elapsedTime, camera) {
      const distance = camera?.position?.distanceTo?.(object3D.position) ?? 800;
      const worldScale = Math.max(8, distance * scaleAtDistance);
      for (const beacon of beacons) {
        const t = reducedMotion ? 0 : elapsedTime;
        beacon.haloMaterial.uniforms.uTime.value = t;
        beacon.haloMaterial.uniforms.uPulse.value = 1 + Math.sin(t * 2.2) * 0.1;
        const pulseScale = reducedMotion ? 1 : 1 + Math.sin(t * 2.2) * 0.08;
        beacon.halo.scale.setScalar(worldScale * pulseScale);
        beacon.labelSprite.scale.setScalar(worldScale * 0.28);
        beacon.labelSprite.position.y = worldScale * 0.62;
      }
    },
    dispose() {
      for (const beacon of beacons) {
        object3D.remove(beacon.group);
        beacon.halo.geometry.dispose();
        beacon.haloMaterial.dispose();
        if (beacon.labelMaterial.map) beacon.labelMaterial.map.dispose();
        beacon.labelMaterial.dispose();
      }
      beacons.length = 0;
    }
  };

  return api;
}
