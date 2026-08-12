import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const TAU = Math.PI * 2;

export const NODE_KINDS = Object.freeze({
  QUAD: 'quadImage',
  RING: 'einsteinRing',
  OCTA: 'octaStar',
  HELIX: 'doubleHelix',
  HALO: 'darkHalo'
});

const BILLBOARD_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Node 1 — blue-white high-energy node: four lensed cross images inside a
// rotating hex containment shell, chromatic dispersion fringes, caustic
// tendrils and drifting dust. Collapses into a pulsing beacon star at range.
const QUAD_FRAGMENT = `
  uniform float uTime;
  uniform float uNear;
  uniform float uAlign;
  uniform float uOpen;
  uniform float uBeacon;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  // hex-cell edge field for the containment shell
  float hexEdge(vec2 p, float scale) {
    vec2 q = vec2(p.x * 1.1547, p.y + p.x * 0.5773) * scale;
    vec2 f = fract(q);
    float e = min(min(abs(f.x - 0.5), abs(f.y - 0.5)), abs(f.x + f.y - 1.0));
    return smoothstep(0.17, 0.0, e);
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float t = uTime;
    float ang = atan(p.y, p.x);
    // breathing pulses on core and orbit
    float pulseCore = 1.0 + sin(t * 2.3 + 1.7) * 0.08;
    float pulseOrbit = 1.0 + sin(t * 1.6) * 0.05;
    float beat = 0.5 + 0.5 * sin(t * 1.9);

    // central blue-white node, splits open when unlocked
    float split = uOpen * 0.34;
    float dCore = length(vec2(abs(p.x) - split, p.y));
    float core = smoothstep(0.2, 0.0, dCore * pulseCore);
    float halo = smoothstep(0.66, 0.12, r) * 0.6;

    // rotating hex containment shell around the node
    float shell = 0.0;
    {
      float ca = cos(t * 0.09), sa = sin(t * 0.09);
      vec2 q = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
      float band = exp(-pow((r - 0.78) * 7.0, 2.0));
      shell = hexEdge(q, 7.0) * band * (0.55 + 0.45 * beat);
    }

    // four lensed images, breathing orbit + per-image phase wobble,
    // rotating into a rhombus as alignment completes
    float baseAng = mix(0.0, 0.7854, uAlign) + t * 0.06 * (1.0 - uAlign);
    float img = 0.0;
    float fringeR = 0.0;
    float fringeB = 0.0;
    float cross = 0.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float a = baseAng + fi * 1.5708 + sin(t * 0.9 + fi * 2.1) * 0.05;
      vec2 dirC = vec2(cos(a), sin(a));
      vec2 c = dirC * (0.6 * pulseOrbit);
      vec2 q = p - c;
      float d = length(q);
      img += smoothstep(0.12, 0.0, d);
      // chromatic dispersion: red disperses outward, blue inward
      fringeR += smoothstep(0.15, 0.0, length(q - dirC * 0.035));
      fringeB += smoothstep(0.15, 0.0, length(q + dirC * 0.035));
      // crisp cross spikes on each image (sapphire pinned to the strand)
      cross += pow(max(0.0, 1.0 - abs(q.y) * 42.0), 2.4) * smoothstep(0.24, 0.0, d);
      cross += pow(max(0.0, 1.0 - abs(q.x) * 42.0), 2.4) * smoothstep(0.24, 0.0, d);
    }

    // drifting particle dust ring between core and lensed images
    float dust = 0.0;
    {
      float ring = smoothstep(0.55, 0.14, r) * step(r, 0.55);
      vec2 uv = vec2(ang / 6.28318, r * 30.0);
      uv += vec2(t * 0.06, t * 0.035);
      vec2 cell = floor(uv * vec2(34.0, 10.0));
      vec2 f = fract(uv * vec2(34.0, 10.0)) - 0.5;
      float h = hash21(cell + floor(t * 10.0));
      float tw = 0.5 + 0.5 * sin(t * 3.0 + cell.x * 1.7 + cell.y * 2.3);
      float pt = smoothstep(0.18, 0.0, length(f)) * h * tw;
      dust += pt * ring;
    }

    // caustic tendrils curling out of the core
    float tendril = 0.0;
    {
      float w = sin(ang * 6.0 + t * 0.8) * 0.5 + 0.5;
      float arm = exp(-pow(sin(ang * 3.0 - t * 0.45) * 3.2, 2.0));
      tendril = arm * smoothstep(0.72, 0.16, r) * (0.35 + 0.65 * w) * 0.5;
    }

    // rotating energy licks along the outer rim
    float wob = sin(ang * 9.0 - t * 2.2) * 0.5 + 0.5;
    float rim = smoothstep(0.9, 0.985, r + wob * 0.06) * (0.55 + 0.45 * wob);

    // long-range beacon: compact pulsing star + expanding halo ring
    float bStar = 0.0;
    float bRing = 0.0;
    if (uBeacon > 0.001) {
      bStar = smoothstep(0.26, 0.0, r) * (0.6 + 0.4 * beat);
      bStar += pow(max(0.0, 1.0 - abs(p.y) * 9.0), 3.0) * smoothstep(0.85, 0.0, r) * 0.5;
      bStar += pow(max(0.0, 1.0 - abs(p.x) * 9.0), 3.0) * smoothstep(0.85, 0.0, r) * 0.5;
      bRing = exp(-pow((r - (0.5 + 0.06 * beat)) * 11.0, 2.0)) * 0.7;
    }

    vec3 sapphire = vec3(0.42, 0.72, 1.0);
    vec3 white = vec3(0.92, 0.97, 1.0);
    vec3 violet = vec3(0.62, 0.48, 1.0);

    // fade the fine structure out as the beacon takes over
    float detail = 1.0 - uBeacon;
    vec3 col = sapphire * (img * 1.8 + halo + dust * 1.4) * detail;
    col += white * (core * 1.8 + cross * 1.2) * detail;
    col += white * uAlign * img * 0.6 * detail;
    col += sapphire * rim * 1.2 * detail;
    col += violet * shell * 1.1 * detail;
    col += sapphire * tendril * 1.0 * detail;
    col += vec3(1.0, 0.36, 0.42) * fringeR * 0.32 * detail;
    col += vec3(0.34, 0.62, 1.0) * fringeB * 0.32 * detail;
    col += white * bStar * 1.9 * uBeacon;
    col += sapphire * bRing * 1.5 * uBeacon;

    float alpha = clamp(
      (core * 1.2 + img * 1.2 + cross * 0.8 + halo * 0.6 + dust * 1.1 + rim * 0.5
        + shell * 0.7 + tendril * 0.5) * detail
      + (bStar * 1.5 + bRing * 0.9) * uBeacon, 0.0, 1.0);
    alpha *= clamp(0.55 + uNear * 0.45 + uBeacon * 0.3, 0.0, 1.0);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Node 3 — resonance sigil: eight-marque star inside counter-rotating rune
// rings, plasma arcs chaining the knots, sequential ignition on approach.
// Upgraded: rotating octagram halo ring, pulse rays and a floating hologram
// data core (orbiting satellites + inner data ring).
const OCTA_FRAGMENT = `
  uniform float uTime;
  uniform float uNear;
  uniform float uLit;
  uniform float uBeacon;
  uniform float uFancy;
  varying vec2 vUv;

  // 4-marque star (cross spikes), rotated by 'rot'; call twice for an 8-marque.
  float marque(vec2 p, float rot) {
    float ca = cos(rot), sa = sin(rot);
    vec2 q = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
    float sx = pow(max(0.0, 1.0 - abs(q.x) * 14.0), 2.2) * smoothstep(0.72, 0.0, length(p));
    float sy = pow(max(0.0, 1.0 - abs(q.y) * 14.0), 2.2) * smoothstep(0.72, 0.0, length(p));
    return sx + sy;
  }

  // ticked rune band: dashes around a ring, radius rr, count n, spin s
  float runeBand(vec2 p, float r, float rr, float n, float s, float wid) {
    float band = exp(-pow((r - rr) * wid, 2.0));
    float a = atan(p.y, p.x) + s;
    float dash = abs(fract(a / 6.28318 * n) - 0.5) * 2.0;
    return band * smoothstep(0.35, 0.9, dash);
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float t = uTime;
    float ang = atan(p.y, p.x);
    float beat = 0.5 + 0.5 * sin(t * 1.7);

    // resonance ring: 8 bright knots around the orbit
    float orbit = exp(-pow((r - 0.62) * 12.0, 2.0)) * 0.28;
    float knots = 0.0;
    float spin = t * 0.14;
    for (int i = 0; i < 8; i++) {
      float fi = float(i);
      float a = spin + fi * 0.7854;
      vec2 c = vec2(cos(a), sin(a)) * 0.62;
      float d = length(p - c);
      float gate = clamp((uLit * 8.0) - fi, 0.0, 1.0);
      float bright = 0.3 + 0.7 * gate;
      knots += smoothstep(0.115, 0.0, d) * bright;
    }

    // counter-rotating rune rings (arcane containment)
    float runes = runeBand(p, r, 0.80, 24.0, t * 0.20, 22.0) * (0.5 + 0.5 * beat);
    runes += runeBand(p, r, 0.90, 40.0, -t * 0.13, 30.0) * 0.6;

    // plasma arcs chaining neighbouring knots along the orbit
    float arcs = 0.0;
    {
      float band = exp(-pow((r - 0.62) * 16.0, 2.0));
      float flow = sin(ang * 8.0 - t * 1.6) * 0.5 + 0.5;
      arcs = band * pow(flow, 3.0) * (0.35 + 0.65 * uLit);
    }

    // eight-marque star: two rotated crosses, spikes ignite in sequence
    float starA = marque(p, 0.0);
    float starB = marque(p, 0.7854);
    float gateA = clamp(uLit * 2.0, 0.0, 1.0);
    float gateB = clamp(uLit * 2.0 - 1.0, 0.0, 1.0);
    float spikes = starA * (0.25 + 0.75 * gateA) + starB * (0.25 + 0.75 * gateB);
    float nucleus = smoothstep(0.15, 0.0, r) * (0.5 + uLit * 0.9);

    // holographic machinery (fancy quality only)
    float holo = 0.0;
    float orb = 0.0;
    if (uFancy > 0.5) {
      // rotating octagram halo ring (dashed light ring)
      float haloRing = exp(-pow((r - 0.84) * 42.0, 2.0));
      float hdash = abs(fract(ang / 6.2831853 * 12.0 + t * 0.22) - 0.5) * 2.0;
      holo += haloRing * smoothstep(0.35, 0.9, hdash) * 0.8;
      // pulse rays sweeping out from the nucleus
      float ray = 0.0;
      float rspin = t * 0.30;
      for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float a = rspin + fi * 0.7854;
        float d = abs(mod(ang - a + 3.14159265, 6.2831853) - 3.14159265);
        ray += exp(-pow(d * 15.0, 2.0)) * smoothstep(0.15, 0.92, r);
      }
      holo += ray * (0.4 + 0.6 * (0.5 + 0.5 * sin(t * 3.2))) * 0.5;
      // floating hologram data core: orbiting satellites + inner data ring
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float a = t * (0.9 + 0.4 * fi) + fi * 2.0944;
        vec2 c = vec2(cos(a), sin(a)) * 0.22;
        orb += smoothstep(0.06, 0.0, length(p - c)) * (0.5 + 0.5 * sin(t * 5.0 + fi * 2.2));
      }
      holo += exp(-pow((r - 0.24) * 34.0, 2.0)) * (0.5 + 0.5 * sin(t * 2.2)) * 0.7;
    }

    // long-range beacon: pulsing gold star + halo ring
    float bStar = 0.0;
    float bRing = 0.0;
    if (uBeacon > 0.001) {
      bStar = smoothstep(0.26, 0.0, r) * (0.6 + 0.4 * beat);
      bStar += pow(max(0.0, 1.0 - abs(p.y) * 9.0), 3.0) * smoothstep(0.85, 0.0, r) * 0.5;
      bStar += pow(max(0.0, 1.0 - abs(p.x) * 9.0), 3.0) * smoothstep(0.85, 0.0, r) * 0.5;
      bRing = exp(-pow((r - (0.5 + 0.06 * beat)) * 11.0, 2.0)) * 0.7;
    }

    vec3 gold = vec3(1.0, 0.80, 0.36);
    vec3 white = vec3(1.0, 0.96, 0.88);
    vec3 amber = vec3(1.0, 0.58, 0.20);
    vec3 cyan = vec3(0.55, 0.86, 1.0);

    float detail = 1.0 - uBeacon;
    vec3 col = gold * (knots * 1.3 + orbit) * detail;
    col += white * (nucleus * 1.6 + spikes * 0.95) * detail;
    col += amber * runes * 1.1 * detail;
    col += white * arcs * 0.9 * detail;
    col += cyan * holo * 1.1 * detail;
    col += white * orb * 1.4 * detail;
    col += white * bStar * 1.9 * uBeacon;
    col += gold * bRing * 1.5 * uBeacon;

    float alpha = clamp(
      (knots * 1.1 + orbit + nucleus * 1.2 + spikes * 0.75 + runes * 0.7 + arcs * 0.6) * detail
      + (holo * 0.8 + orb * 0.9) * detail
      + (bStar * 1.5 + bRing * 0.9) * uBeacon, 0.0, 1.0);
    alpha *= clamp(0.55 + uNear * 0.45 + uBeacon * 0.3, 0.0, 1.0);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Node 5 — dying dark-matter halo: black centre, faint deep-red ember rim.
// On unlock the halo tears open and the photo sphere is drawn inward (suction
// spiral), the crack blooming into a bright entry wound.
// Upgraded: energy streams surging inside the cracks, burning ember specks on
// the rim and a pulsing collapse ring hugging the breathing black core.
const HALO_FRAGMENT = `
  uniform float uTime;
  uniform float uNear;
  uniform float uCrack;
  uniform float uGuide;
  uniform float uBeacon;
  uniform float uFancy;
  varying vec2 vUv;

  float cm_fbm6(vec2 p);

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float t = uTime;
    float ang = atan(p.y, p.x);
    float beat = 0.5 + 0.5 * sin(t * 1.3);

    // collapsing black core: the shadow edge breathes inward/outward
    float darkR = 0.32 + 0.05 * sin(t * 1.15) + 0.03 * sin(t * 2.9);
    float dark = smoothstep(0.58, darkR, r);
    // hot pulse ring hugging the moving shadow edge
    float corePulse = exp(-pow((r - darkR) * 44.0, 2.0)) * (0.5 + 0.5 * sin(t * 4.2));

    // ember rim
    float turb = cm_fbm6(p * 4.0 + vec2(t * 0.03, t * 0.021));
    float rim = exp(-pow((r - 0.66) * 9.0, 2.0)) * (0.5 + turb * 0.7);

    // accretion disc: turbulent shear bands orbiting the dark core
    float disc = 0.0;
    {
      float band = exp(-pow((r - 0.72) * 7.0, 2.0));
      float shear = cm_fbm6(vec2(ang * 2.4 - t * 0.22, r * 5.0 + t * 0.05));
      disc = band * smoothstep(0.25, 0.85, shear) * 0.9;
    }

    // gravitational lensing arcs: thin light rings just outside the shadow
    float lens = 0.0;
    {
      float a1 = exp(-pow((r - 0.60) * 46.0, 2.0));
      float a2 = exp(-pow((r - 0.55) * 60.0, 2.0));
      float sweep = 0.55 + 0.45 * sin(ang * 2.0 - t * 0.35);
      lens = (a1 * sweep + a2 * 0.55) * 0.8;
    }

    // vertical crack opening, widening as the halo is drawn inward
    float crackW = 0.012 + uCrack * 0.18;
    float wob = sin(p.y * 9.0 + uTime * 0.7) * 0.02;
    float crack = smoothstep(crackW, 0.0, abs(p.x + wob)) * smoothstep(0.78, 0.1, r) * uCrack;

    // suction spiral: streaks sweeping into the crack as it opens
    float swirlA = atan(p.y, p.x) - uTime * (0.05 + uCrack * 0.5);
    float stream = exp(-pow(sin(swirlA * 1.5) * r * 2.6, 2.0)) * uCrack;
    stream *= smoothstep(0.62, 0.0, r) * 0.55;

    // entry wound: bright blue-white light blooming inside the crack
    float wound = smoothstep(0.30, 0.0, r) * uCrack * 0.9;
    float woundCore = smoothstep(0.09, 0.0, r) * uCrack;

    // fancy: energy surging inside the cracks + burning ember specks on the rim
    float eflow = 0.0;
    float embers = 0.0;
    if (uFancy > 0.5) {
      float flowN = cm_fbm6(vec2(p.y * 9.0 - t * 1.5, p.x * 3.0 + t * 0.25));
      eflow = smoothstep(0.55, 0.95, flowN) * crack * (1.5 + 0.5 * sin(t * 6.0));
      float emberN = cm_fbm6(p * 24.0 + vec2(t * 0.5, t * 0.23));
      embers = smoothstep(0.80, 0.98, emberN) * rim * (0.5 + 0.5 * sin(t * 5.0 + p.x * 30.0));
    }

    // long-range beacon: slow ember pulse ring so the rim node is findable
    float bRing = 0.0;
    float bCross = 0.0;
    if (uBeacon > 0.001) {
      bRing = exp(-pow((r - (0.62 + 0.05 * beat)) * 9.0, 2.0)) * (0.6 + 0.4 * beat);
      bCross = pow(max(0.0, 1.0 - abs(p.y) * 7.0), 3.0) * smoothstep(0.9, 0.0, r) * 0.45;
      bCross += pow(max(0.0, 1.0 - abs(p.x) * 7.0), 3.0) * smoothstep(0.9, 0.0, r) * 0.45;
    }

    vec3 ember = vec3(0.72, 0.17, 0.13);
    vec3 hot = vec3(1.0, 0.62, 0.34);
    vec3 blue = vec3(0.62, 0.82, 1.0);

    float detail = 1.0 - uBeacon;
    vec3 col = ember * rim * 1.5;
    col += hot * disc * 1.15 * detail;
    col += vec3(1.0, 0.86, 0.72) * lens * 1.3 * detail;
    col += hot * crack * 1.8;
    col += blue * stream * 1.2;
    col += blue * wound * 1.1;
    col += vec3(0.95, 0.98, 1.0) * woundCore * 2.0;
    col += vec3(0.9, 0.4, 0.3) * uGuide * exp(-pow((r - 0.66) * 6.0, 2.0)) * 0.6;
    col += hot * eflow * 1.6;
    col += hot * embers * 1.4;
    col += hot * corePulse * 1.8;
    col += hot * (bRing * 1.6 + bCross * 1.4) * uBeacon;

    float alpha = clamp(
      rim * 0.9 + (disc * 0.75 + lens * 0.9) * detail
      + crack * 1.2 + stream * 0.8 + wound * 0.9 + woundCore * 1.6 + uGuide * 0.25
      + eflow * 1.1 + embers * 0.7 + corePulse * 1.0
      + (bRing * 1.2 + bCross * 0.9) * uBeacon, 0.0, 1.0);
    alpha *= (1.0 - dark * (0.85 - uCrack * 0.55) * detail);
    alpha *= clamp(0.5 + uNear * 0.5 + uBeacon * 0.35, 0.0, 1.0);
    if (alpha < 0.006) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Standalone long-range beacon for nodes whose body is not a billboard
// (RING is a torus, HELIX is LineSegments — neither can host the uBeacon
// branch inside its own shader). Pulsing star + halo ring, tinted per node.
const BEACON_FRAGMENT = `
  uniform float uTime;
  uniform float uBeacon;
  uniform vec3 uTint;
  varying vec2 vUv;

  void main() {
    if (uBeacon < 0.001) discard;
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float t = uTime;
    float beat = 0.5 + 0.5 * sin(t * 1.3);

    // core star with 4-point diffraction spikes
    float star = smoothstep(0.26, 0.0, r) * (0.6 + 0.4 * beat);
    star += pow(max(0.0, 1.0 - abs(p.y) * 9.0), 3.0) * smoothstep(0.85, 0.0, r) * 0.5;
    star += pow(max(0.0, 1.0 - abs(p.x) * 9.0), 3.0) * smoothstep(0.85, 0.0, r) * 0.5;
    // breathing halo ring
    float ring = exp(-pow((r - (0.5 + 0.06 * beat)) * 11.0, 2.0)) * 0.7;

    vec3 white = vec3(1.0, 0.98, 0.94);
    vec3 col = white * star * 1.9 + uTint * ring * 1.5;

    float alpha = clamp(star * 1.5 + ring * 0.9, 0.0, 1.0) * uBeacon;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Node 2 — Einstein ring lensing background light. Real geometry (torus), shader adds arc structure.
const RING_VERTEX = `
  uniform float uCollapse;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec2 vLocal;
  void main() {
    vUv = uv;
    vNormalV = normalize(normalMatrix * normal);
    vLocal = position.xy;
    // collapse: the ring draws inward toward the core instead of just fading
    vec3 p = position;
    float shrink = mix(1.0, 0.42, clamp(uCollapse, 0.0, 1.0));
    p.xy *= shrink;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const RING_FRAGMENT = `
  uniform float uTime;
  uniform float uSharp;
  uniform float uCollapse;
  uniform float uFancy;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec2 vLocal;

  float cm_fbm6(vec2 p);

  void main() {
    // uv.x runs around the ring, uv.y around the tube cross-section
    float around = vUv.x;
    float tube = vUv.y * 2.0 - 1.0;
    float t = uTime;

    // lensed background arcs: brightness varies around the ring
    float arcs = 0.55 + 0.45 * sin(around * 6.2831853 * 3.0 + t * 0.25);
    float grain = cm_fbm6(vec2(around * 34.0, t * 0.06));
    // sharpen: distant ring is soft, near ring resolves into a crisp band
    float soft = mix(0.85, 0.12, clamp(uSharp, 0.0, 1.0));
    float band = smoothstep(soft, 0.0, abs(tube));
    float edge = smoothstep(0.95, 0.55, abs(tube)) * uSharp;

    // crystal edge energy lines: twin bright ridges with marching dots
    float ridgeBand = exp(-pow((abs(tube) - 0.62) * 26.0, 2.0));
    float ridgeDots = pow(max(0.0, 1.0 - abs(fract(around * 40.0 - t * 1.4) * 2.0 - 1.0)), 3.0);
    float ridge = ridgeBand * (0.30 + 0.70 * ridgeDots);

    // data streams: bright packets flowing along the ring surface (two counterflows)
    float stream = pow(max(0.0, 1.0 - abs(fract(around * 22.0 - t * 0.85) * 2.0 - 1.0)), 5.0)
      * smoothstep(0.92, 0.25, abs(tube));
    float stream2 = pow(max(0.0, 1.0 - abs(fract(around * 17.0 + t * 0.55) * 2.0 - 1.0)), 5.0)
      * smoothstep(0.92, 0.35, abs(tube)) * 0.6;

    // holographic lattice: fine rotating grid lines over the crystal surface
    float lattice = 0.0;
    if (uFancy > 0.5) {
      float lg = sin(around * 48.0 + t * 0.7) * sin(around * 12.0 - t * 1.3);
      lattice = exp(-pow(abs(tube) * 9.0, 2.0)) * smoothstep(0.30, 0.85, abs(lg)) * 0.5;
    }

    vec3 gold = vec3(1.0, 0.82, 0.36);
    vec3 white = vec3(1.0, 0.96, 0.88);
    vec3 cyan = vec3(0.55, 0.86, 1.0);
    vec3 col = gold * (band * (0.6 + arcs * 0.8) + grain * 0.25);
    col += white * pow(band, 4.0) * uSharp * 0.9;
    col += white * ridge * 0.9;
    col += cyan * stream * 1.1;
    col += gold * stream2 * 0.7;
    col += white * lattice * 0.8;

    float alpha = clamp(band * (0.45 + arcs * 0.5) + edge * 0.3, 0.0, 1.0);
    alpha += ridge * 0.45 + (stream + stream2) * 0.4 + lattice * 0.35;
    alpha *= 1.0 - uCollapse * 0.35;
    alpha = clamp(alpha, 0.0, 1.0);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Holographic projection rings orbiting the Einstein ring crystal: thin dashed
// tori (outer / inner / vertical) with data dashes flowing around them.
const HOLO_RING_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HOLO_RING_FRAGMENT = `
  uniform float uTime;
  uniform float uSpin;
  uniform float uFancy;
  uniform vec3 uTint;
  varying vec2 vUv;
  void main() {
    if (uFancy < 0.5) discard;
    float around = vUv.x;
    float tube = vUv.y * 2.0 - 1.0;
    float band = smoothstep(0.92, 0.0, abs(tube));
    // rotating data dashes
    float dash = abs(fract(around * 20.0 - uTime * uSpin) - 0.5) * 2.0;
    float seg = smoothstep(0.38, 0.86, dash);
    float pulse = 0.5 + 0.5 * sin(around * 18.8495 - uTime * 2.6);
    float alpha = seg * band * (0.55 + 0.45 * pulse) * 0.85;
    if (alpha < 0.012) discard;
    gl_FragColor = vec4(uTint * (0.45 + 0.55 * pulse) * seg * band * 1.2, alpha);
  }
`;

function makeHoloRing(radius, tint, spin) {
  const geo = new THREE.TorusGeometry(radius, 2.6, 8, 96);
  const mat = new THREE.ShaderMaterial({
    vertexShader: HOLO_RING_VERTEX,
    fragmentShader: HOLO_RING_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uSpin: { value: spin },
      uFancy: { value: 1 },
      uTint: { value: new THREE.Color(tint) }
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;
  return { geo, mat, mesh, uniforms: mat.uniforms };
}

// Node 4 — blue comet running against the red recession flood.
const COMET_FRAGMENT = `
  uniform float uTime;
  uniform float uLock;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    // head
    float head = smoothstep(0.16, 0.0, r);
    // tail streaks to -x
    float tail = smoothstep(0.0, -1.0, p.x) * exp(-pow(p.y * 7.0, 2.0));
    float streak = pow(max(0.0, 1.0 - abs(p.y) * 22.0), 2.0) * smoothstep(0.1, -1.0, p.x);
    vec3 blue = vec3(0.48, 0.78, 1.0);
    vec3 white = vec3(0.94, 0.98, 1.0);
    vec3 col = blue * (tail * 0.9 + streak * 0.8) + white * head * 1.8;
    col += white * uLock * head * 0.8;
    float alpha = clamp(head * 1.4 + tail * 0.5 + streak * 0.45, 0.0, 1.0);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// DNA twist where the comet crosses a filament.
// Upgraded: beads flow up strand 0 / down strand 1, base-pair rungs + cross
// braces flicker with a per-rung phase, and a uNear boost keeps the crystal
// clearly visible at every distance (fixes the "vanishes when you approach" bug:
// the old beacon faded out within 1.2x unlockDistance while the thin helix body
// had no proximity brightening, so the node read as transparent up close).
const HELIX_VERTEX = `
  attribute float aStrand;
  attribute float aT;
  attribute float aRung;
  attribute float aPhase;
  uniform float uTighten;
  varying float vStrand;
  varying float vT;
  varying float vRung;
  varying float vPhase;
  void main() {
    vStrand = aStrand;
    vT = aT;
    vRung = aRung;
    vPhase = aPhase;
    vec3 p = position;
    // tighten the helix radius when locking
    float shrink = mix(1.0, 0.38, clamp(uTighten, 0.0, 1.0));
    p.xz *= shrink;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const HELIX_FRAGMENT = `
  uniform float uTime;
  uniform float uTighten;
  uniform float uNear;
  varying float vStrand;
  varying float vT;
  varying float vRung;
  varying float vPhase;
  void main() {
    float t = uTime;
    vec3 blue = vec3(0.45, 0.78, 1.0);
    vec3 gold = vec3(1.0, 0.80, 0.36);
    // beads run UP strand 0, DOWN strand 1 (the counterflow capture)
    float dir = vStrand < 0.5 ? 1.0 : -1.0;
    float bead = pow(1.0 - abs(fract(vT * 9.0 - t * 0.55 * dir) * 2.0 - 1.0), 5.0);
    vec3 col;
    float alpha;
    if (vRung > 0.5) {
      // base-pair cross bars: phase-flickered cyan-gold rungs
      float flick = 0.55 + 0.45 * sin(t * 3.2 + vPhase * 6.2831853);
      col = mix(blue, gold, 0.5 + 0.5 * sin(t * 2.0 + vPhase * 4.0));
      col *= 1.0 + bead * 0.8 + uNear * 0.7;
      alpha = (0.34 + 0.66 * flick) * (0.45 + 0.55 * uNear);
    } else {
      col = mix(blue, gold, vStrand);
      col *= 1.0 + bead * 0.9 + uTighten + uNear * 0.65;
      alpha = 0.55 + bead * 0.45 + uNear * 0.35;
    }
    alpha *= 0.55 + uTighten * 0.45;
    alpha = clamp(alpha, 0.0, 1.0);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Soft particle fog around the helix: takes over exactly where the long-range
// beacon fades out, so the crystal never "disappears" while closing in.
const HELIX_FOG_FRAGMENT = `
  uniform float uTime;
  uniform float uNear;
  uniform float uFade;
  uniform float uFancy;
  varying vec2 vUv;

  float cm_fbm6(vec2 p);

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float t = uTime;
    float n = cm_fbm6(p * 3.2 + vec2(t * 0.06, t * 0.04));
    float core = smoothstep(0.9, 0.0, r);
    float dust = smoothstep(0.32, 0.8, n) * core;
    // orbiting particle stream
    float a = atan(p.y, p.x) + t * 0.35;
    float streak = exp(-pow(sin(a * 6.0) * 2.4, 2.0)) * smoothstep(0.95, 0.15, r) * 0.6;
    float specks = 0.0;
    if (uFancy > 0.5) {
      float spn = cm_fbm6(p * 14.0 + vec2(t * 0.8, -t * 0.5));
      specks = smoothstep(0.86, 0.99, spn) * core * 0.8;
    }
    vec3 blue = vec3(0.45, 0.78, 1.0);
    vec3 gold = vec3(1.0, 0.80, 0.36);
    vec3 col = mix(blue, gold, 0.5 + 0.5 * sin(t * 1.5 + a * 2.0));
    col *= dust * 0.8 + streak * 0.6 + specks * 0.9;
    float alpha = (dust * 0.5 + streak * 0.4 + specks * 0.5) * uFade * (0.45 + uNear * 0.55);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col * 1.3, alpha);
  }
`;

function makeBillboard(fragment, uniforms, commonPrefix) {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: BILLBOARD_VERTEX,
    fragmentShader: commonPrefix + '\n' + fragment,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  return { geo, mat, mesh: new THREE.Mesh(geo, mat) };
}

// Standalone beacon billboard for non-billboard nodes (torus / line segments).
function makeBeacon(tint, commonPrefix) {
  const uniforms = {
    uTime: { value: 0 },
    uBeacon: { value: 0 },
    uTint: { value: new THREE.Color(tint) }
  };
  const b = makeBillboard(BEACON_FRAGMENT, uniforms, commonPrefix);
  b.mesh.renderOrder = 7;
  b.mesh.frustumCulled = false;
  return { ...b, uniforms };
}

export function createMemoryNodes(options = {}) {
  const topology = options.topology;
  const commonPrefix = options.commonPrefix || '';
  const memories = options.memories || [];
  const group = new THREE.Group();
  group.name = 'memoryNodes';
  const disposables = [];
  const nodes = [];

  // Quality gate: fancy holographic layers only on high/medium; low/mobile
  // keeps the upgraded base shaders but skips the extra loops & meshes.
  const fancy = options.quality === 'high' ? 1 : (options.quality === 'medium' ? 0.7 : 0);

  // Shared aim-highlight ring: a pulsing gold ring around the node the player
  // is pointing at (hover highlight, "靠近即高亮").
  const hlGeo = new THREE.RingGeometry(0.9, 1.0, 64);
  const hlMat = new THREE.MeshBasicMaterial({
    color: 0xffd88a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const hlMesh = new THREE.Mesh(hlGeo, hlMat);
  hlMesh.renderOrder = 8;
  hlMesh.frustumCulled = false;
  hlMesh.visible = false;
  group.add(hlMesh);
  disposables.push(hlGeo, hlMat);
  let hlNode = null;

  const fils = topology.filaments;

  // ---------- 1. 原初蓝焰 — near end of a filament ----------
  {
    const fil = fils[1 % fils.length];
    const uniforms = { uTime: { value: 0 }, uNear: { value: 0 }, uAlign: { value: 0 }, uOpen: { value: 0 }, uBeacon: { value: 0 } };
    const b = makeBillboard(QUAD_FRAGMENT, uniforms, commonPrefix);
    b.mesh.scale.setScalar(190);
    b.mesh.renderOrder = 6;
    group.add(b.mesh);
    disposables.push(b.geo, b.mat);
    nodes.push({
      kind: NODE_KINDS.QUAD,
      memoryIndex: 0,
      fil,
      t: 0.16,
      root: b.mesh,
      uniforms,
      radius: 190,
      unlockDistance: 420,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: true
    });
  }

  // ---------- 2. 金黄纪元 — junction of two filaments, Einstein ring ----------
  {
    const j = topology.junction;
    const ringGeo = new THREE.TorusGeometry(150, 16, 26, 128);
    const ringMat = new THREE.ShaderMaterial({
      vertexShader: RING_VERTEX,
      fragmentShader: commonPrefix + '\n' + RING_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uSharp: { value: 0 }, uCollapse: { value: 0 }, uFancy: { value: fancy } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.renderOrder = 6;
    group.add(ring);
    disposables.push(ringGeo, ringMat);

    // holographic projection rings: dashed tori orbiting the crystal (outer /
    // inner / vertical) with counter-flowing data dashes. Children of the ring
    // so they inherit its lens orientation.
    const holoUniforms = [];
    if (fancy > 0.5) {
      const hrOuter = makeHoloRing(150 * 1.38, 0xffd15c, 0.35);
      const hrInner = makeHoloRing(150 * 0.62, 0x9fd8ff, -0.55);
      const hrVert = makeHoloRing(150 * 0.85, 0xff9a5c, 0.22);
      hrVert.mesh.rotation.x = Math.PI / 2;
      ring.add(hrOuter.mesh, hrInner.mesh, hrVert.mesh);
      disposables.push(hrOuter.geo, hrOuter.mat, hrInner.geo, hrInner.mat, hrVert.geo, hrVert.mat);
      holoUniforms.push(hrOuter.uniforms, hrInner.uniforms, hrVert.uniforms);
    }

    // gold beacon so the ring can be spotted from across the web
    const ringBeacon = makeBeacon(0xffd15c, commonPrefix);
    group.add(ringBeacon.mesh);
    disposables.push(ringBeacon.geo, ringBeacon.mat);
    nodes.push({
      kind: NODE_KINDS.RING,
      memoryIndex: 1,
      fil: j.a,
      t: j.tA,
      root: ring,
      uniforms: ringMat.uniforms,
      holoUniforms,
      beacon: ringBeacon.mesh,
      beaconUniforms: ringBeacon.uniforms,
      radius: 166,
      unlockDistance: 400,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: false
    });
  }

  // ---------- 3. 现在之锚 — main filament off the core ----------
  {
    const fil = fils[0];
    const uniforms = { uTime: { value: 0 }, uNear: { value: 0 }, uLit: { value: 0 }, uBeacon: { value: 0 }, uFancy: { value: fancy } };
    const b = makeBillboard(OCTA_FRAGMENT, uniforms, commonPrefix);
    b.mesh.scale.setScalar(240);
    b.mesh.renderOrder = 6;
    group.add(b.mesh);
    disposables.push(b.geo, b.mat);
    nodes.push({
      kind: NODE_KINDS.OCTA,
      memoryIndex: 2,
      fil,
      t: 0.3,
      root: b.mesh,
      uniforms,
      radius: 240,
      unlockDistance: 460,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: true
    });
  }

  // ---------- 4. 逆流捕获 — blue comet + DNA twist at its crossing ----------
  {
    const fil = fils[7 % fils.length];
    const cometUniforms = { uTime: { value: 0 }, uLock: { value: 0 } };
    const comet = makeBillboard(COMET_FRAGMENT, cometUniforms, commonPrefix);
    comet.mesh.scale.set(280, 120, 1);
    comet.mesh.renderOrder = 6;
    group.add(comet.mesh);
    disposables.push(comet.geo, comet.mat);

    // helix twist geometry: two strands + base-pair rungs with X cross braces.
    // Rung/brace vertices carry aRung=1 and a per-rung phase so the shader can
    // flicker them independently (the DNA "letter pairs" lighting up).
    const SEGS = 130;
    const RUNG_N = 26;
    const strandPts = SEGS * 2;
    const total = strandPts + RUNG_N * 6;
    const hPos = new Float32Array(total * 3);
    const hStrand = new Float32Array(total);
    const hT = new Float32Array(total);
    const hRung = new Float32Array(total);
    const hPhase = new Float32Array(total);
    let hPtr = 0;
    for (let i = 0; i < SEGS; i++) {
      const t = i / (SEGS - 1);
      const ang = t * Math.PI * 6;
      const rr = 46 * Math.sin(Math.PI * t);
      const y = (t - 0.5) * 300;
      for (let s = 0; s < 2; s++) {
        const a = ang + s * Math.PI;
        hPos[hPtr * 3] = Math.cos(a) * rr;
        hPos[hPtr * 3 + 1] = y;
        hPos[hPtr * 3 + 2] = Math.sin(a) * rr;
        hStrand[hPtr] = s;
        hT[hPtr] = t;
        hRung[hPtr] = 0;
        hPhase[hPtr] = t * 7.31;
        hPtr++;
      }
    }
    for (let k = 0; k < RUNG_N; k++) {
      const u0 = k / RUNG_N;
      const u1 = (k + 1) / RUNG_N;
      const segDefs = [
        [[0, u0], [1, u0]],
        [[0, u0], [1, u1]],
        [[1, u0], [0, u1]]
      ];
      for (const seg of segDefs) {
        for (const [s, u] of seg) {
          const ang = u * Math.PI * 6;
          const rr = 46 * Math.sin(Math.PI * u);
          const y = (u - 0.5) * 300;
          hPos[hPtr * 3] = Math.cos(ang + s * Math.PI) * rr;
          hPos[hPtr * 3 + 1] = y;
          hPos[hPtr * 3 + 2] = Math.sin(ang + s * Math.PI) * rr;
          hStrand[hPtr] = s;
          hT[hPtr] = u;
          hRung[hPtr] = 1;
          hPhase[hPtr] = u0 * 13.7 + 0.37;
          hPtr++;
        }
      }
    }
    const hGeo = new THREE.BufferGeometry();
    hGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
    hGeo.setAttribute('aStrand', new THREE.BufferAttribute(hStrand, 1));
    hGeo.setAttribute('aT', new THREE.BufferAttribute(hT, 1));
    hGeo.setAttribute('aRung', new THREE.BufferAttribute(hRung, 1));
    hGeo.setAttribute('aPhase', new THREE.BufferAttribute(hPhase, 1));
    const idxA = [];
    const idxB = [];
    for (let i = 0; i < SEGS - 1; i++) {
      idxA.push(i * 2, (i + 1) * 2);
      idxB.push(i * 2 + 1, (i + 1) * 2 + 1);
    }
    const rungIdx = [];
    for (let i = strandPts; i + 1 < total; i += 2) rungIdx.push(i, i + 1);
    hGeo.setIndex([...idxA, ...idxB, ...rungIdx]);
    const hMat = new THREE.ShaderMaterial({
      vertexShader: HELIX_VERTEX,
      fragmentShader: HELIX_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uTighten: { value: 0 }, uNear: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const helix = new THREE.LineSegments(hGeo, hMat);
    helix.renderOrder = 6;
    // The helix spans ±150 units around its anchor; a close camera or an
    // off-centre aim pushes its bounding sphere outside the frustum, and the
    // default frustum culling then drops the whole object — this is why the
    // crystal used to "vanish" as you approached. Always draw it (same policy
    // as the beacon billboards).
    helix.frustumCulled = false;
    group.add(helix);
    disposables.push(hGeo, hMat);

    // particle fog bridging the beacon fade-out (keeps the helix visible close up)
    const fogUniforms = { uTime: { value: 0 }, uNear: { value: 0 }, uFade: { value: 0 }, uFancy: { value: fancy } };
    const fog = makeBillboard(HELIX_FOG_FRAGMENT, fogUniforms, commonPrefix);
    fog.mesh.scale.setScalar(340);
    fog.mesh.renderOrder = 5;
    fog.mesh.frustumCulled = false;
    group.add(fog.mesh);
    disposables.push(fog.geo, fog.mat);

    // long-range beacon (helix is LineSegments, cannot host the beacon itself)
    const hBeacon = makeBeacon(new THREE.Color(0.45, 0.78, 1.0), commonPrefix);
    hBeacon.mesh.scale.setScalar(340);
    group.add(hBeacon.mesh);
    disposables.push(hBeacon.geo, hBeacon.mat);

    nodes.push({
      kind: NODE_KINDS.HELIX,
      memoryIndex: 3,
      fil,
      t: 0.44,
      root: helix,
      comet: comet.mesh,
      cometUniforms,
      uniforms: hMat.uniforms,
      fog: fog.mesh,
      fogUniforms,
      beacon: hBeacon.mesh,
      beaconUniforms: hBeacon.uniforms,
      beaconScale: 340,
      radius: 170,
      unlockDistance: 300,
      position: new THREE.Vector3(),
      cometPos: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: false
    });
  }

  // ---------- 5. 终末红移 — end of the loneliest filament ----------
  {
    // pick the longest filament and sit at its very end
    let fil = fils[0];
    for (const f of fils) if (f.length > fil.length) fil = f;
    const uniforms = { uTime: { value: 0 }, uNear: { value: 0 }, uCrack: { value: 0 }, uGuide: { value: 0 }, uBeacon: { value: 0 }, uFancy: { value: fancy } };
    const b = makeBillboard(HALO_FRAGMENT, uniforms, commonPrefix);
    b.mesh.scale.setScalar(520);
    b.mesh.renderOrder = 6;
    group.add(b.mesh);
    disposables.push(b.geo, b.mat);
    nodes.push({
      kind: NODE_KINDS.HALO,
      memoryIndex: 4,
      fil,
      t: 0.995,
      root: b.mesh,
      uniforms,
      radius: 520,
      unlockDistance: 700,
      position: new THREE.Vector3(),
      progress: 0,
      revealed: false,
      billboard: true
    });
  }

  const scratch = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  const api = {
    object3D: group,
    nodes,
    drawCalls: 13,
    memories,
    setGuide(value) {
      const halo = nodes.find(n => n.kind === NODE_KINDS.HALO);
      if (halo) halo.uniforms.uGuide.value = Math.max(0, Math.min(1, value));
    },
    update(dt, time, camera, onProgress) {
      for (const node of nodes) {
        topology.pointAt(node.fil, node.t, time, scratch);
        node.position.copy(scratch);
        node.root.position.copy(scratch);
        if (node.billboard) node.root.quaternion.copy(camera.quaternion);
        node.uniforms.uTime.value = time;

        const dist = camera.position.distanceTo(node.position);
        const nearN = Math.max(0, Math.min(1, 1 - (dist - node.radius) / (node.unlockDistance * 6)));
        if (node.uniforms.uNear) node.uniforms.uNear.value = nearN;

        // Long-range beacon: far away a node collapses to a bright pulsing marker
        // (findable across the web); closing in, it cross-fades into full detail.
        if (node.uniforms.uBeacon) {
          const beaconStart = node.unlockDistance * 3;
          const beaconFull = node.unlockDistance * 8;
          const b = (dist - beaconStart) / Math.max(1, beaconFull - beaconStart);
          node.uniforms.uBeacon.value = Math.max(0, Math.min(1, b));
        }

        // Keep a minimum apparent size at long range, otherwise the beacon shrinks
        // to a couple of pixels and the node is impossible to spot. Grows only
        // beyond the beacon threshold so close-up proportions stay untouched.
        if (node.billboard) {
          const base = node.radius;
          // apparent size target: never thinner than ~1/26 of the view distance
          const wanted = Math.max(base, dist / 26);
          const grown = Math.min(wanted, base * 4.5);
          node.root.scale.setScalar(grown);
        }

        // Non-billboard bodies (torus ring / line-segment helix) cannot host the
        // uBeacon branch in their own shader, so they carry a separate beacon
        // billboard: pinned to the node, facing the camera, same distance fade.
        // The beacon fades out only very close to the node (unlock * 1.2), so
        // approaching never makes the node "disappear" before the body is big.
        if (node.beacon) {
          const bu = node.beaconUniforms;
          bu.uTime.value = time;
          const beaconStart = node.unlockDistance * 1.2;
          const beaconFull = node.unlockDistance * 5;
          const b = (dist - beaconStart) / Math.max(1, beaconFull - beaconStart);
          const beaconAmount = Math.max(0, Math.min(1, b));
          bu.uBeacon.value = beaconAmount;
          node.beacon.visible = beaconAmount > 0.001;
          node._beaconAmount = beaconAmount;
          if (node.beacon.visible) {
            node.beacon.position.copy(node.position);
            node.beacon.quaternion.copy(camera.quaternion);
            const wanted = Math.max(node.radius, dist / 26);
            node.beacon.scale.setScalar(Math.min(wanted, node.radius * 4.5));
          }
        }

        // orient the ring to face along the junction so it reads as a real lensed ring
        if (node.kind === NODE_KINDS.RING) {
          topology.pointAt(node.fil, Math.max(0, node.t - 0.01), time, tmpA);
          topology.pointAt(node.fil, Math.min(1, node.t + 0.01), time, tmpB);
          node.root.lookAt(camera.position);
          const sharp = Math.max(0, Math.min(1, 1 - (dist - node.radius) / 2600));
          node.uniforms.uSharp.value = sharp;
          for (const hu of node.holoUniforms || []) {
            hu.uTime.value = time;
            hu.uFancy.value = fancy;
          }
        }

        // comet runs backwards along the filament, crossing the helix
        if (node.kind === NODE_KINDS.HELIX) {
          // particle fog fades in exactly as the long-range beacon fades out,
          // so the crystal stays visible while closing in
          if (node.fog) {
            node.fog.position.copy(node.position);
            node.fog.quaternion.copy(camera.quaternion);
            node.fogUniforms.uTime.value = time;
            node.fogUniforms.uNear.value = nearN;
            node.fogUniforms.uFade.value = 1 - (node._beaconAmount || 0);
            node.fog.visible = (node._beaconAmount ?? 1) < 0.999;
          }
          const ct = (node.t + 0.34 - (time * 0.012) % 0.68);
          topology.pointAt(node.fil, Math.max(0.02, Math.min(0.99, ct)), time, node.cometPos);
          node.comet.position.copy(node.cometPos);
          node.comet.quaternion.copy(camera.quaternion);
          node.cometUniforms.uTime.value = time;
          // lock when the camera flies through the crossing
          const cd = camera.position.distanceTo(node.cometPos);
          const inRange = cd < node.unlockDistance;
          node.holdTime = inRange ? (node.holdTime || 0) + dt : 0;
          const lock = Math.max(0, Math.min(1, (node.holdTime || 0) / 1.0));
          node.cometUniforms.uLock.value = lock;
          node.uniforms.uTighten.value = lock;
          if (!node.revealed && lock >= 1) {
            node.revealed = true;
            onProgress?.(node, 1, true);
          }
          continue;
        }

        // proximity-driven unlock for the other nodes
        const inRange = dist < node.unlockDistance * 3;
        if (!node.revealed) {
          const target = inRange ? 1 : 0;
          node.progress += (target - node.progress) * (1 - Math.exp(-dt * (node.kind === NODE_KINDS.OCTA ? 0.5 : 1.2)));
          if (node.kind === NODE_KINDS.QUAD) {
            node.uniforms.uAlign.value = node.progress;
            node.uniforms.uOpen.value = Math.max(0, node.progress * 1.3 - 0.3);
          } else if (node.kind === NODE_KINDS.OCTA) {
            node.uniforms.uLit.value = node.progress;
          } else if (node.kind === NODE_KINDS.RING) {
            node.uniforms.uCollapse.value = Math.max(0, node.progress * 1.2 - 0.2);
          } else if (node.kind === NODE_KINDS.HALO) {
            node.uniforms.uCrack.value = node.progress;
          }
          if (node.progress > 0.985) {
            node.revealed = true;
            onProgress?.(node, 1, true);
          } else {
            onProgress?.(node, node.progress, false);
          }
        }
      }

      // aim-highlight ring: pulses around the currently targeted node
      if (hlNode) {
        hlMesh.visible = true;
        hlMesh.position.copy(hlNode.position);
        hlMesh.quaternion.copy(camera.quaternion);
        hlMesh.scale.setScalar(hlNode.radius * (2.1 + 0.14 * Math.sin(time * 3.2)));
        hlMat.opacity = 0.55 + 0.35 * Math.sin(time * 4.5);
      } else {
        hlMesh.visible = false;
      }
    },
    setHighlight(node) {
      hlNode = node || null;
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      disposables.length = 0;
      nodes.length = 0;
      hlNode = null;
      group.removeFromParent();
    }
  };

  void TAU;
  return api;
}
