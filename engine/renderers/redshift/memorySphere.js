import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// Enclosed memory sphere: the user flies through the dark-halo rift and ends up
// surrounded by the five photographs mapped onto the inside of a slowly turning sphere.
const SPHERE_VERTEX = `
  varying vec2 vUv;
  varying vec3 vLocal;
  void main() {
    vUv = uv;
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SPHERE_FRAGMENT = `
  uniform sampler2D uMap0;
  uniform sampler2D uMap1;
  uniform sampler2D uMap2;
  uniform sampler2D uMap3;
  uniform sampler2D uMap4;
  uniform float uHas[5];
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;

  vec4 pick(int i, vec2 uv) {
    if (i == 0) return texture2D(uMap0, uv);
    if (i == 1) return texture2D(uMap1, uv);
    if (i == 2) return texture2D(uMap2, uv);
    if (i == 3) return texture2D(uMap3, uv);
    return texture2D(uMap4, uv);
  }

  void main() {
    // 5 vertical panels around the equator
    float slice = vUv.x * 5.0;
    int idx = int(floor(mod(slice, 5.0)));
    float local = fract(slice);
    // letterbox each photo inside its panel, dark seams between them
    vec2 uv = vec2(local, clamp(vUv.y * 1.9 - 0.45, 0.0, 1.0));
    float seam = smoothstep(0.0, 0.035, local) * smoothstep(1.0, 0.965, local);
    float band = smoothstep(0.24, 0.3, vUv.y) * smoothstep(0.76, 0.7, vUv.y);

    vec4 tex = pick(idx, uv);
    float has = uHas[idx];
    vec3 col = tex.rgb * has;

    // gold seam lines + faint ember wash so the void reads as the dying halo interior
    vec3 ember = vec3(0.32, 0.07, 0.09) * (0.5 + 0.5 * sin(uTime * 0.4 + vUv.y * 6.0));
    float edge = (1.0 - seam) * band;
    col = mix(ember, col, seam * band * has);
    col += vec3(1.0, 0.8, 0.4) * edge * 0.5;

    float alpha = clamp(band * seam * has + edge * 0.55 + 0.16, 0.0, 1.0) * uOpacity;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createMemorySphere(options = {}) {
  const radius = options.radius ?? 260;
  const group = new THREE.Group();
  group.name = 'memorySphere';
  group.visible = false;

  const geometry = new THREE.SphereGeometry(radius, 64, 48);
  const blank = new THREE.Texture();
  const uniforms = {
    uMap0: { value: blank },
    uMap1: { value: blank },
    uMap2: { value: blank },
    uMap3: { value: blank },
    uMap4: { value: blank },
    uHas: { value: [0, 0, 0, 0, 0] },
    uOpacity: { value: 0 },
    uTime: { value: 0 }
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: SPHERE_VERTEX,
    fragmentShader: SPHERE_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide     // we are inside it
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 800;
  group.add(mesh);

  const state = { open: 0, target: 0, entered: false };

  const api = {
    object3D: group,
    drawCalls: 1,
    isOpen: () => state.entered,
    setPhotos(textures = []) {
      const keys = ['uMap0', 'uMap1', 'uMap2', 'uMap3', 'uMap4'];
      for (let i = 0; i < 5; i++) {
        const tex = textures[i];
        // Only real textures may reach a sampler2D uniform. Three uses the value
        // as a WeakMap key in WebGLTextures.setTexture2D, so a number/string here
        // throws "Invalid value used as weak map key" mid-render, which kills the
        // rAF chain and freezes the chapter. Fall back to the blank texture.
        if (tex && tex.isTexture) {
          uniforms[keys[i]].value = tex;
          uniforms.uHas.value[i] = 1;
        } else {
          uniforms[keys[i]].value = blank;
          uniforms.uHas.value[i] = 0;
        }
      }
    },
    enter(center) {
      state.entered = true;
      state.target = 1;
      group.visible = true;
      if (center) group.position.copy(center);
    },
    exit() {
      state.entered = false;
      state.target = 0;
    },
    update(dt, time) {
      uniforms.uTime.value = time;
      state.open += (state.target - state.open) * (1 - Math.exp(-dt * 2.4));
      uniforms.uOpacity.value = state.open;
      if (state.open < 0.01 && state.target === 0) group.visible = false;
      // slow rotation of the enclosing sphere
      group.rotation.y += dt * 0.035;
      group.rotation.x = Math.sin(time * 0.05) * 0.04;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      blank.dispose();
      group.removeFromParent();
    }
  };

  return api;
}
