import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

// Nebula backdrop for the M9 redshift chapter.
// Reference-style deep-space backdrop: dark violet-black base, magenta/purple
// nebula clouds, a warm orange core glow slightly right of the forward axis,
// a soft amber wash near the zenith, plus a deterministic twinkling starfield.
// World-fixed sphere rendered inside-out; one draw call.

const BACKDROP_RADIUS = 54000;

const VERTEX = `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

function fragmentSource(quality) {
  const octaves = quality === 'low' ? 5 : 6;
  const starDensity = quality === 'low' ? 0.42 : quality === 'medium' ? 0.55 : 0.68;
  const starGrid = quality === 'low' ? 46.0 : quality === 'medium' ? 58.0 : 68.0;
  const crossGlow = quality === 'low' ? 0 : 1;
  return `
  uniform float uTime;
  uniform float uMotion;
  uniform float uIntensity;
  uniform vec3 uCamDir;
  varying vec3 vDirection;

  #define NEBULA_OCTAVES ${octaves}
  #define STAR_DENSITY ${starDensity}
  #define STAR_GRID ${starGrid}.0
  #define CROSS_GLOW ${crossGlow}

  float cm_nebula(vec2 p) {
  #if NEBULA_OCTAVES >= 6
    return cm_fbm6(p);
  #else
    return cm_fbm(p);
  #endif
  }

  // Star field: orthogonal-projection grid cells, deterministic hash placement,
  // soft falloff disc per star, individual twinkle phase.
  vec3 cm_starfield(vec3 dir, float time) {
    vec2 p = dir.xy / (abs(dir.x) + abs(dir.y) + abs(dir.z));
    vec2 cell = p * STAR_GRID;
    vec2 id = floor(cell);
    vec2 f = fract(cell);
    float best = 1.0;
    float bestTwinkle = 0.0;
    vec2 bestOffset = vec2(0.0);
    for (int ox = -1; ox <= 1; ox++) {
      for (int oy = -1; oy <= 1; oy++) {
        vec2 nid = id + vec2(float(ox), float(oy));
        float h = cm_fbm(nid * 3.7 + 91.3);
        if (h < STAR_DENSITY) continue;
        vec2 rnd = vec2(cm_fbm(nid * 7.1 + 13.7), cm_fbm(nid * 5.3 + 41.9));
        vec2 pos = nid + rnd * 0.72;
        float d = length(pos - cell);
        float size = 0.045 + cm_fbm(nid * 11.3 + 7.7) * 0.085;
        if (d < best) {
          best = d;
          bestTwinkle = 0.55 + 0.45 * sin(time * (2.0 + cm_fbm(nid * 9.1 + 3.3) * 4.0) + nid.x * 17.0 + nid.y * 31.0);
          bestOffset = rnd;
        }
      }
    }
    vec3 star = vec3(0.0);
    if (best < 0.2) {
      float core = smoothstep(0.2, 0.0, best);
      float bright = smoothstep(0.10, 0.0, best);
      float isWarm = step(0.72, bestOffset.x + bestOffset.y * 0.5);
      vec3 starCol = mix(vec3(0.85, 0.92, 1.0), vec3(1.0, 0.82, 0.55), isWarm);
      star += starCol * bright * bestTwinkle * (0.5 + core * 1.4);
    }
    return star;
  }

  // Bright stars get a faint 4-point diffraction cross on higher quality tiers.
  vec3 cm_cross(vec3 dir, vec2 cellFrac, float time, vec3 color) {
    float lineW = 0.0032;
    float tx = pow(max(0.0, 1.0 - abs(cellFrac.x) / lineW), 8.0);
    float ty = pow(max(0.0, 1.0 - abs(cellFrac.y) / lineW), 8.0);
    float pulse = 0.5 + 0.5 * sin(time * 2.2 + dot(dir, vec3(1.0, 2.0, 3.0)) * 7.0);
    return color * (tx + ty) * 0.9 * pulse;
  }

  void main() {
    vec3 dir = normalize(vDirection);
    float time = uTime * uMotion;
    vec3 col = vec3(0.018, 0.013, 0.050);

    // Slow rotational drift around the forward axis keeps the nebula alive.
    float ang = time * 0.012;
    float ca = cos(ang), sa = sin(ang);
    vec3 rd = vec3(dir.x * ca - dir.y * sa, dir.x * sa + dir.y * ca, dir.z);

    // Layered nebula clouds: one broad magenta sheet, one finer warm detail pass.
    vec2 uvA = rd.xy * 1.35 + rd.zy * 0.62;
    vec2 uvB = rd.zy * 2.1 - rd.xz * 0.9;
    vec2 drift = vec2(time * 0.026, time * 0.015);
    float cloudA = cm_nebula(uvA * 1.9 + drift);
    float cloudB = cm_nebula(uvB * 3.4 - drift * 1.8 + vec2(sin(time * 0.08) * 0.06, 0.0));
    float clouds = smoothstep(0.22, 0.76, cloudA * 0.62 + cloudB * 0.48);

    // Magenta-violet nebula tint, denser toward the lower half like the reference.
    vec3 magentaLow = vec3(0.28, 0.10, 0.32);
    vec3 magentaHigh = vec3(0.46, 0.18, 0.50);
    float verticalFalloff = 0.62 + 0.38 * smoothstep(0.0, 0.8, rd.y);
    col = mix(col, mix(magentaLow, magentaHigh, cloudB * 1.4), clouds * 0.9 * verticalFalloff);

    // Warm amber zenith wash (reference has a bright upper band), slowly breathing.
    float up = pow(max(0.0, rd.y), 2.8);
    float upNoise = cm_nebula(uvB * 1.5 - drift * 0.8);
    col += vec3(0.34, 0.17, 0.09) * up * (0.32 + 0.35 * smoothstep(0.4, 0.9, upNoise))
         * (0.85 + 0.15 * sin(time * 0.3 + 2.0));

    // Hot orange core glow, offset slightly right of the forward axis,
    // slowly swaying so the nebula heart feels alive, edges broken up by noise.
    vec3 coreDir = normalize(vec3(
      0.062 + sin(time * 0.11) * 0.035,
      -0.128 + cos(time * 0.13) * 0.035,
      -0.990));
    float facing = max(0.0, dot(rd, coreDir));
    float coreFbm = cm_nebula(uvA * 2.6 + vec2(time * 0.04, time * 0.02));
    float coreEdge = smoothstep(0.20, 0.80, coreFbm);
    float halo = pow(facing, 5.0) * (0.26 + 0.18 * coreEdge);
    float heart = pow(facing, 16.0 + coreEdge * 6.0) * (0.70 + coreFbm * 0.28);
    float pulse = 1.0 + 0.15 * sin(time * 0.55) * (0.5 + 0.5 * coreEdge);
    float breathe = 0.92 + 0.08 * sin(time * 0.38 + facing * 3.0);
    vec3 coreCol = vec3(1.0, 0.52, 0.22) * heart * pulse + vec3(0.85, 0.38, 0.18) * halo;
    col += coreCol * (0.85 + coreFbm * 0.25) * breathe;

    // Starfield with faint diffraction crosses on the brightest stars.
    vec3 stars = cm_starfield(dir, time);
    col += stars * 0.9;

    vec2 p = dir.xy / (abs(dir.x) + abs(dir.y) + abs(dir.z));
    vec2 cellFrac = fract(p * STAR_GRID) - 0.5;
    vec2 cellId = floor(p * STAR_GRID);
    float h = cm_fbm(cellId * 3.7 + 91.3);
  #if CROSS_GLOW
    if (h < STAR_DENSITY) {
      float big = cm_fbm(cellId * 11.3 + 7.7);
      if (big > 0.86) {
        col += cm_cross(dir, cellFrac, time, vec3(0.75, 0.85, 1.0)) * 0.55;
      }
    }
  #endif

    // Faint vignette following the view edge.
    float rim = 1.0 - max(0.0, dot(dir, normalize(uCamDir)));
    col *= 1.0 - smoothstep(0.42, 0.95, rim) * 0.38;

    col *= uIntensity;
    gl_FragColor = vec4(col, 1.0);
  }
`;
}

export function createNebulaBackdrop(options = {}) {
  const quality = options.quality === 'low' || options.quality === 'medium' ? options.quality : 'high';
  const reducedMotion = Boolean(options.reducedMotion);
  const mobile = Boolean(options.mobile);
  const segments = quality === 'low' ? 24 : quality === 'medium' ? 36 : 48;

  const uniforms = {
    uTime: { value: 0 },
    uMotion: { value: reducedMotion ? 0 : 1 },
    uIntensity: { value: mobile ? 0.78 : 0.82 },
    uCamDir: { value: new THREE.Vector3(0, 0, -1) }
  };

  const geometry = new THREE.SphereGeometry(BACKDROP_RADIUS, segments, Math.max(12, segments >> 1));
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: (options.commonPrefix || '') + '\n' + fragmentSource(quality),
    side: THREE.BackSide,
    depthWrite: false
  });

  const object3D = new THREE.Mesh(geometry, material);
  // The camera lives inside this world-fixed sphere. Frustum culling a large
  // inside-out backdrop can incorrectly drop the mesh at oblique positions,
  // exposing the clear color as a black hole in the sky.
  object3D.frustumCulled = false;
  object3D.renderOrder = -1000;

  const api = {
    object3D,
    drawCalls: 1,
    update(dt, time, camera) {
      uniforms.uTime.value = time;
      if (camera) camera.getWorldDirection(uniforms.uCamDir.value);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };

  return api;
}
