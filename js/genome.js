// Genes, mutation and colour. A genome is a plain object of floats in 0..1.

export const TRAITS = ['size', 'motility', 'sensing', 'membrane', 'adhesion'];
export const MARKERS = ['marker1', 'marker2']; // neutral genes: drive colour drift only
export const GENES = [...TRAITS, ...MARKERS];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function cloneGenome(g) {
  const out = {};
  for (const k of GENES) out[k] = g[k];
  return out;
}

export function mutate(g, rng, sigma) {
  const out = {};
  for (const k of GENES) out[k] = clamp01(g[k] + rng.gaussian() * sigma);
  return out;
}

// Hue in degrees. Founders sit at a teal base; neutral markers drive most of the drift,
// traits add a little, so relatives look alike and lineages separate over time.
const BASE_HUE = 175;
const WEIGHTS = { marker1: 190, marker2: -140, size: 50, motility: -70, sensing: 35, membrane: 40, adhesion: -50 };
const REF = { size: 0.3, motility: 0.2, sensing: 0.2, membrane: 0.2, adhesion: 0.05, marker1: 0.5, marker2: 0.5 };

export function genomeHue(g) {
  let h = BASE_HUE;
  for (const k of GENES) h += (g[k] - REF[k]) * WEIGHTS[k];
  return ((h % 360) + 360) % 360;
}
