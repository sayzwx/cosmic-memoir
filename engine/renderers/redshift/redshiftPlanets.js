import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const TAU = Math.PI * 2;

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const PLANET_VERTEX = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

// Redshifted planet: banded atmosphere, orange-red dayside -> deep violet nightside,
// crisp 1px gold refraction line on the limb. No blur anywhere.
const PLANET_FRAGMENT = `
  uniform float uTime;
  uniform float uSpin;
  uniform vec3 uSunDir;
  uniform float uTransit;
  uniform vec2 uTransitPos;
  uniform float uSeed;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewPos;

  float cm_fbm6(vec2 p);

  void main() {
    // Latitude bands, flowing like Jupiter. uSpin scrolls longitude.
    float lat = vUv.y;
    float lon = fract(vUv.x + uSpin);

    // Multi-scale banding: sharp band boundaries, turbulent interiors.
    float bandBase = sin(lat * 46.0 + uSeed * 6.0);
    float warp = cm_fbm6(vec2(lon * 7.0 + uTime * 0.012, lat * 22.0 + uSeed));
    float band = sin(lat * 46.0 + warp * 3.4 + uSeed * 6.0);
    float bandSharp = smoothstep(-0.22, 0.22, band);
    float fine = cm_fbm6(vec2(lon * 26.0 - uTime * 0.02, lat * 60.0));
    float storm = smoothstep(0.68, 0.92, cm_fbm6(vec2(lon * 12.0 - uTime * 0.03, lat * 16.0 + 4.0)));

    // Day/night terminator.
    float ndl = dot(normalize(vNormal), normalize(uSunDir));
    float day = smoothstep(-0.16, 0.5, ndl);

    vec3 dayHot = vec3(1.0, 0.52, 0.20);
    vec3 dayWarm = vec3(0.95, 0.70, 0.34);
    vec3 nightCool = vec3(0.20, 0.10, 0.30);
    vec3 nightDeep = vec3(0.07, 0.04, 0.13);

    vec3 dayCol = mix(dayWarm, dayHot, bandSharp * 0.75 + fine * 0.25);
    vec3 nightCol = mix(nightDeep, nightCool, bandSharp * 0.6);
    vec3 col = mix(nightCol, dayCol, day);
    col += vec3(1.0, 0.86, 0.6) * storm * day * 0.28;
    col *= 0.82 + fine * 0.3;

    // Moon transit: a small crisp dark disc with a soft penumbra edge.
    float shadow = 0.0;
    if (uTransit > 0.0) {
      float d = length((vUv - uTransitPos) * vec2(2.0, 1.0));
      shadow = smoothstep(0.085, 0.045, d) * uTransit;
      col *= mix(1.0, 0.18, shadow);
    }

    // Limb: crisp 1px-ish gold atmospheric refraction line.
    vec3 viewDir = normalize(-vViewPos);
    float facing = abs(dot(normalize(vNormal), viewDir));
    float limb = 1.0 - smoothstep(0.0, 0.34, facing);
    float rimLine = pow(limb, 14.0);
    col += vec3(1.0, 0.82, 0.38) * rimLine * 1.5;
    // faint atmosphere haze band just inside the limb (still crisp, thin)
    col += vec3(1.0, 0.62, 0.42) * pow(limb, 5.0) * 0.22 * day;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const MOON_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const MOON_FRAGMENT = `
  uniform vec3 uSunDir;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    float ndl = dot(normalize(vNormal), normalize(uSunDir));
    float day = smoothstep(-0.1, 0.6, ndl);
    vec3 col = mix(vec3(0.06, 0.04, 0.08), vec3(0.52, 0.42, 0.40), day);
    vec3 viewDir = normalize(-vViewPos);
    float limb = 1.0 - smoothstep(0.0, 0.4, abs(dot(normalize(vNormal), viewDir)));
    col += vec3(1.0, 0.8, 0.5) * pow(limb, 16.0) * 0.5;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createRedshiftPlanets(options = {}) {
  const commonPrefix = options.commonPrefix || '';
  const segments = options.segments ?? 96;
  const rand = makeRng(options.seed ?? 77021);
  const group = new THREE.Group();
  group.name = 'redshiftPlanets';
  const disposables = [];
  const planets = [];

  // 3 planets parked out at the sparse rim of the web, acting as scale references.
  const specs = [
    { radius: 300, dist: 12500, theta: 0.7, phi: 0.22, spinPeriod: 300, moon: true },
    { radius: 210, dist: 15200, theta: 2.9, phi: -0.34, spinPeriod: 340, moon: false },
    { radius: 260, dist: 17600, theta: 4.8, phi: 0.12, spinPeriod: 380, moon: true }
  ];

  const sphereGeo = new THREE.SphereGeometry(1, segments, Math.max(24, segments / 2));
  const moonGeo = new THREE.SphereGeometry(1, 32, 16);
  disposables.push(sphereGeo, moonGeo);

  for (const spec of specs) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERTEX,
      fragmentShader: commonPrefix + '\n' + PLANET_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uSpin: { value: rand() },
        uSunDir: { value: new THREE.Vector3() },
        uTransit: { value: 0 },
        uTransitPos: { value: new THREE.Vector2(0.5, 0.5) },
        uSeed: { value: rand() * 10 }
      }
    });
    const mesh = new THREE.Mesh(sphereGeo, mat);
    const ct = Math.cos(spec.theta);
    const st = Math.sin(spec.theta);
    const cp = Math.cos(spec.phi);
    mesh.position.set(ct * cp * spec.dist, Math.sin(spec.phi) * spec.dist, st * cp * spec.dist);
    mesh.scale.setScalar(spec.radius);
    mesh.rotation.z = (rand() - 0.5) * 0.4;
    group.add(mesh);

    let moon = null;
    let moonMat = null;
    if (spec.moon) {
      moonMat = new THREE.ShaderMaterial({
        vertexShader: MOON_VERTEX,
        fragmentShader: MOON_FRAGMENT,
        uniforms: { uSunDir: { value: new THREE.Vector3() } }
      });
      moon = new THREE.Mesh(moonGeo, moonMat);
      moon.scale.setScalar(spec.radius * 0.17);
      group.add(moon);
      disposables.push(moonMat);
    }

    planets.push({
      mesh,
      mat,
      moon,
      moonMat,
      spec,
      // Sun direction points back toward the web core (the bright thing lighting them).
      sunDir: mesh.position.clone().negate().normalize(),
      moonPhase: rand() * TAU,
      moonPeriod: 90 + rand() * 70,
      transit: 0
    });
    disposables.push(mat);
  }

  const scratch = new THREE.Vector3();

  const api = {
    object3D: group,
    planets,
    drawCalls: planets.length * 2,
    update(dt, time) {
      for (const p of planets) {
        // Extremely slow rotation (300s period) via longitude scroll.
        p.mat.uniforms.uTime.value = time;
        p.mat.uniforms.uSpin.value = (time / p.spec.spinPeriod) % 1;
        p.mat.uniforms.uSunDir.value.copy(p.sunDir);

        if (p.moon) {
          const a = p.moonPhase + (time / p.moonPeriod) * TAU;
          const orbitR = p.spec.radius * 2.6;
          // Orbit roughly in the plane facing the core so transits actually happen.
          scratch.set(Math.cos(a) * orbitR, Math.sin(a) * orbitR * 0.22, Math.sin(a) * orbitR * 0.5);
          p.moon.position.copy(p.mesh.position).add(scratch);
          p.moonMat.uniforms.uSunDir.value.copy(p.sunDir);

          // Transit when the moon crosses in front (sin(a) segment), project to UV space.
          const front = Math.cos(a);
          const transit = front > 0.86 ? (front - 0.86) / 0.14 : 0;
          p.transit = transit;
          p.mat.uniforms.uTransit.value = transit;
          p.mat.uniforms.uTransitPos.value.set(
            0.5 + Math.sin(a) * 0.16,
            0.5 + Math.sin(a * 0.5) * 0.1
          );
        }
      }
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      planets.length = 0;
      group.removeFromParent();
    }
  };

  return api;
}
