const SPECTRUM_STOPS = Object.freeze([
  { t: 0.0, r: 0.35, g: 0.61, b: 1.0 },
  { t: 0.2, r: 0.3, g: 0.85, b: 0.91 },
  { t: 0.38, r: 0.37, g: 0.88, b: 0.54 },
  { t: 0.55, r: 0.94, g: 0.85, b: 0.31 },
  { t: 0.75, r: 0.95, g: 0.61, b: 0.24 },
  { t: 1.0, r: 0.76, g: 0.21, b: 0.23 }
]);

export const SPECTRUM_LUT = SPECTRUM_STOPS;

export function spectrumColor(t, out = {}) {
  const x = Math.max(0, Math.min(1, Number(t) || 0));
  let a = SPECTRUM_STOPS[0];
  let b = SPECTRUM_STOPS[SPECTRUM_STOPS.length - 1];
  for (let i = 0; i < SPECTRUM_STOPS.length - 1; i++) {
    if (x >= SPECTRUM_STOPS[i].t && x <= SPECTRUM_STOPS[i + 1].t) {
      a = SPECTRUM_STOPS[i];
      b = SPECTRUM_STOPS[i + 1];
      break;
    }
  }
  const span = Math.max(1e-6, b.t - a.t);
  const u = (x - a.t) / span;
  out.r = a.r + (b.r - a.r) * u;
  out.g = a.g + (b.g - a.g) * u;
  out.b = a.b + (b.b - a.b) * u;
  return out;
}

export function spectrumCss(t) {
  const c = spectrumColor(t);
  const toHex = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

const ERA_PALETTES = Object.freeze({
  primalPlasma: Object.freeze({ base: [0.42, 0.68, 1.0], detail: [0.82, 0.94, 1.0] }),
  galaxyFormation: Object.freeze({ base: [0.95, 0.76, 0.3], detail: [1.0, 0.9, 0.55] }),
  localGroup: Object.freeze({ base: [1.0, 0.6, 0.36], detail: [1.0, 0.86, 0.62] }),
  counterflow: Object.freeze({ base: [0.36, 0.88, 1.0], detail: [0.9, 0.5, 0.4] }),
  heatDeath: Object.freeze({ base: [0.55, 0.1, 0.1], detail: [0.85, 0.28, 0.2] })
});

export function eraPalette(name) {
  return ERA_PALETTES[name] || ERA_PALETTES.primalPlasma;
}

export function zToAxisT(z, maxRedshift = 8.0) {
  if (z === null || z === undefined) return 0.5;
  const t = 0.5 - (z / Math.max(1, maxRedshift)) * 0.45;
  return Math.max(0, Math.min(1, t));
}
