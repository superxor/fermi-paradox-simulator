// Simulation constants — browser port, mirroring params.py.
export const DT = 0.1;                 // Myr per step
export const T_END = 10000;            // Myr — survey horizon
export const GALAXY_R = 50000;         // ly — disc radius
export const EXPANSION_INTERVAL = 0.5; // Myr between expansion attempts
export const RATE_LIFE = 1 / 900;
export const RATE_OXY = 1 / 1500;  // oxygenation gate (life -> oxygenated)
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
export const BARREN = 0, LIFE = 1, OXY = 2, INTEL = 3, TECH = 4, STERILE = 5;

// ---- galactic dynamics (render-side analytic advection) ----
export const V_FLAT_LY = 733.9;   // flat rotation curve, ly/Myr (~220 km/s)
export const R_ROT_LY = 4629.0;   // solid-body rise inside ~1.5 kpc
export const OMEGA_P = 0.0409;    // bar / arm pattern speed, rad/Myr (~40 km/s/kpc)
// display damping: rendered orbital motion runs at a fraction of the true
// angular rate so the drift reads as stately rather than churn; the orbits
// toggle in the zoom bar switches it between this and 0 (frozen)
export const ORBIT_DAMP = 0.25;
export function omegaOf(r) {
  return r < R_ROT_LY ? V_FLAT_LY / R_ROT_LY : V_FLAT_LY / r;
}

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

// ---- Milky Way geometry (published anchors; see README) ----
export const SUN_R_LY = 8.2 * 3085.7;     // Galactocentric radius of the Sun
export const DISC_SCALE_LY = 3.4 * 3085.7;  // exponential disc scale length
export const BAR_LEN_LY = 4.0 * 3085.7;    // bar half-length
export const BAR_SIG_LY = 0.22 * 3085.7;   // bar width (sigma)
export const BAR_FRAC = 0.10;              // fraction of stars in the bar
export const BULGE_FRAC = 0.03;            // boxy/peanut bulge fraction
export const BULGE_SIG_LY = 0.33 * 3085.7;
export const BAR_ANGLE = 0.52;             // rad — stylised top-down bar axis
export const ARM_TAN = 0.30;               // tan(pitch) ≈ 17° winding
export const ARM_SIG = 0.13;               // rad scatter around the arm curve
export const ARM_FRAC = 0.78;              // young stars tracing the arms
export const ARM_R0_LY = 4.0 * 3085.7;     // arms detach at the bar ends
export const MERGER_T = 4700;              // Myr: satellite-merger starburst

// Log-spiral arm curve: theta(r) for arm 0/1 (offset by pi). Arms are a
// density-wave pattern: only young stars trace them tightly.
export function armTheta(r, arm) {
  return BAR_ANGLE + arm * Math.PI +
    ARM_TAN * Math.log(Math.max(r, ARM_R0_LY) / ARM_R0_LY);
}

// Milky Way star-formation history over the survey horizon (Myr from now):
// steady disc SFR, a merger-driven starburst around ~4.7 Gyr (Milky Way /
// Andromeda encounter), then a long decline as gas runs down.
export function sfrFactor(t) {
  if (t < 4000) return 1.0;
  if (t < 6000) return 1.0 + 2.5 * Math.exp(-Math.pow((t - 4700) / 700, 2));
  return Math.max(0.25, 1.0 - 0.75 * (t - 6000) / 4000);
}