import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// Warp mode overlay: blue-white Doppler compression at the frame edge plus
// centre star-points stretched into streaks. Pure analytic shader — no motion blur.
const WARP_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WARP_FRAGMENT = `
  uniform float uTime;
  uniform float uWarp;
  varying vec2 vUv;

  float cm_hash(vec2 p);

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);

    // ---- edge Doppler compression: blue-white ring crushed inward ----
    float edge = smoothstep(0.52, 1.05, r);
    float ripple = 0.6 + 0.4 * sin(a * 26.0 + uTime * 6.0);
    vec3 dopplerCol = mix(vec3(0.55, 0.78, 1.0), vec3(0.92, 0.98, 1.0), edge);
    float edgeGlow = pow(edge, 2.1) * ripple;

    // ---- centre star streaks: radial lines stretched from the vanishing point ----
    float streak = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float rings = 30.0 + fi * 26.0;
      float seedA = floor(a * rings / 6.2831853);
      float h = cm_hash(vec2(seedA, fi * 7.0));
      // each streak lives in a radial band that scrolls outward fast
      float phase = fract(h + uTime * (0.6 + h * 1.4));
      float len = 0.1 + h * 0.34;
      float band = smoothstep(phase, phase + 0.012, r) * smoothstep(phase + len, phase + len - 0.05, r);
      float thin = pow(max(0.0, 1.0 - abs(fract(a * rings / 6.2831853) - 0.5) * 12.0), 3.0);
      streak += band * thin * (0.5 + h * 0.7);
    }
    streak *= smoothstep(0.06, 0.5, r);

    vec3 col = dopplerCol * edgeGlow * 0.85 + vec3(0.85, 0.94, 1.0) * streak * 1.2;
    float alpha = clamp(edgeGlow * 0.55 + streak * 0.9, 0.0, 1.0) * uWarp;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createWarpOverlay(options = {}) {
  const commonPrefix = options.commonPrefix || '';
  const group = new THREE.Group();
  group.name = 'warpOverlay';

  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    vertexShader: WARP_VERTEX,
    fragmentShader: commonPrefix + '\n' + WARP_FRAGMENT,
    uniforms: { uTime: { value: 0 }, uWarp: { value: 0 } },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });
  const quad = new THREE.Mesh(geometry, material);
  quad.frustumCulled = false;
  quad.renderOrder = 995;
  group.add(quad);

  const state = { warp: 0, target: 0 };
  const scratchDir = new THREE.Vector3();

  const api = {
    object3D: group,
    drawCalls: 1,
    setActive(on) {
      state.target = on ? 1 : 0;
    },
    isActive: () => state.target > 0.5,
    amount: () => state.warp,
    update(dt, time, camera) {
      state.warp += (state.target - state.warp) * (1 - Math.exp(-dt * 5));
      material.uniforms.uTime.value = time;
      material.uniforms.uWarp.value = state.warp;
      group.visible = state.warp > 0.004;
      if (!group.visible) return;
      // pin the quad to the camera near plane, filling the frame exactly
      camera.getWorldDirection(scratchDir);
      const dist = Math.max(0.6, camera.near * 2.2);
      const h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
      group.position.copy(camera.position).addScaledVector(scratchDir, dist);
      group.quaternion.copy(camera.quaternion);
      group.scale.set(h * camera.aspect * 0.5, h * 0.5, 1);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      group.removeFromParent();
    }
  };

  return api;
}
