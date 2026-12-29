// Scenario presets — mirrors PRESETS in params.py.
export const PRESETS = {
  baseline: {
    label: "Baseline",
    desc: "A quiet galaxy: life plausible, civs rare and short-lived.",
    p: { fp: 1.0, fl: 0.30, fi: 0.15, fq: 0.40, L_myr: 50.0, fc: 0.5, vc: 0.003, pcol: 0.30 },
  },
  optimist: {
    label: "Optimist",
    desc: "Drake at his most generous: the arms light up with empires.",
    p: { fp: 1.5, fl: 0.80, fi: 0.60, fq: 0.80, L_myr: 1500.0, fc: 1.0, vc: 0.01, pcol: 0.60 },
  },
  filter_ahead: {
    label: "Filter: Ahead",
    desc: "Minds common, civs self-destruct in a flash: pure graveyard.",
    p: { fp: 1.2, fl: 0.70, fi: 0.50, fq: 0.70, L_myr: 0.3, fc: 0.8, vc: 0.01, pcol: 0.50 },
  },
  filter_behind: {
    label: "Filter: Behind",
    desc: "Life ignites readily but intelligence almost never evolves.",
    p: { fp: 1.2, fl: 0.80, fi: 0.02, fq: 0.70, L_myr: 200.0, fc: 0.8, vc: 0.01, pcol: 0.50 },
  },
  dark_forest: {
    label: "Dark Forest",
    desc: "Civs thrive but refuse to expand or broadcast: everywhere, silent.",
    p: { fp: 1.2, fl: 0.60, fi: 0.50, fq: 0.70, L_myr: 300.0, fc: 0.0, vc: 0.01, pcol: 0.50 },
  },
  rare_earth: {
    label: "Rare Earth",
    desc: "Abiogenesis itself is the filter: nearly barren, rim to core.",
    p: { fp: 0.8, fl: 0.01, fi: 0.30, fq: 0.60, L_myr: 100.0, fc: 0.8, vc: 0.01, pcol: 0.50 },
  },
  earth_analog: {
    label: "Earth Analog",
    desc: "Our oxygenated Earth with high subsequent evolutionary rates: are we past the filter?",
    p: { fp: 1.0, fl: 1.00, fi: 0.30, fq: 1.00, L_myr: 100.0, fc: 1.0, vc: 0.005, pcol: 0.40 },
  },
};

export const PRESET_ORDER = [
  "baseline", "optimist", "filter_ahead", "filter_behind",
  "dark_forest", "rare_earth", "earth_analog",
];

export function applyPreset(params, name) {
  return { ...params, ...PRESETS[name].p };
}