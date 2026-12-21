// Simulation constants — browser port, mirroring params.py.
export const DT = 0.1;                 // Myr per step
export const T_END = 10000;            // Myr — survey horizon
export const GALAXY_R = 50000;         // ly — disc radius
export const EXPANSION_INTERVAL = 0.5; // Myr between expansion attempts
export const RATE_LIFE = 1 / 900;
export const RATE_INTEL = 1 / 1200;
export const RATE_TECH = 1 / 600;
export const REC_INTERVAL = 40;        // Myr between stat records
export const C_LY_PER_MYR = 1e6;
export const SFR_PER_MYR = 0.04;       // ongoing star formation
export const EXT_RESET = 1 / 20000;    // per-Myr mass-extinction reset chance
export const SUICIDE_WINDOW = 50;      // Myr — early elevated filter hazard
export const EXP_BUDGET = 4;           // colony ships per civ per tick
export const EXP_CANDIDATES = 5;       // target stars probed per ship

// planet states
export const BARREN = 0, LIFE = 1, INTEL = 2, TECH = 3, STERILE = 4;

export function defaultParams() {
  return {
    star_count: 4000,
    fp: 1.0,        // habitable worlds per star
    fl: 0.30,       // life ignites
    fi: 0.15,       // intelligence evolves
    fq: 0.40,       // technology arises
    L_myr: 50.0,    // mean civ lifetime (great filter)
    fc: 0.5,        // expansion & broadcasting drive
    vc: 0.003,      // colony ship speed (fraction of c)
    pcol: 0.30,     // colonisation success per attempt
    seed: 1,
  };
}

export function radioWindow(p) {
  return Math.max(0.05, 0.015 * p.L_myr);
}