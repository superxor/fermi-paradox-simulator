// Galaxy generation — browser port mirroring galaxy.py:
// Kroupa IMF, exponential disc + 2 log-spiral arms + bulge,
// radial metallicity gradient, Galactic Habitable Zone, red-dwarf penalty.
import {
  GALAXY_R, BARREN, STERILE, omegaOf,
  DISC_SCALE_LY, BAR_LEN_LY, BAR_SIG_LY, BAR_FRAC, BAR_ANGLE,
  BULGE_FRAC, BULGE_SIG_LY, ARM_FRAC, ARM_SIG, ARM_R0_LY, armTheta,
} from "./params.js?v=25";

export const LY_PER_KPC = 3086.0;
export const M_DWARF_MAX_MASS = 0.45;
const IMF_M_MIN = 0.08, IMF_M_MAX = 120.0;

export const SPECTRAL = [
  [16.0, "O", [155, 176, 255]],
  [2.1, "B", [170, 191, 255]],
  [1.4, "A", [202, 215, 255]],
  [1.04, "F", [248, 247, 255]],
  [0.8, "G", [255, 244, 234]],
  [0.45, "K", [255, 210, 161]],
  [0.0, "M", [255, 154, 108]],
];

export function spectralOf(mass) {
  for (const [minM, cls, col] of SPECTRAL) {
    if (mass >= minM) return [cls, col];
  }
  return ["M", SPECTRAL[SPECTRAL.length - 1][2]];
}

// ---- Stellar Kroupa (2001) IMF, inverse CDF per segment ----
// Brown dwarfs below 0.08 Msun are excluded. The first segment has
// alpha = 1.3 (0.08–0.5 Msun), and the second has alpha = 2.3
// (0.5–120 Msun), with continuity at the 0.5 Msun break.
const K1_A = Math.pow(IMF_M_MIN, -0.3);
const SEG1_N = (K1_A - Math.pow(0.5, -0.3)) / 0.3;
const SEG2_N = 0.5 * (Math.pow(0.5, -1.3) - Math.pow(IMF_M_MAX, -1.3)) / 1.3;
const TOTAL_N = SEG1_N + SEG2_N;
const FRAC1 = SEG1_N / TOTAL_N;

export function sampleMass(rng) {
  const u = rng.random();
  if (u < FRAC1) {
    const val = K1_A - 0.3 * TOTAL_N * u;
    return Math.pow(val, -1.0 / 0.3);
  }
  const u2 = (u - FRAC1) / (1.0 - FRAC1);
  const val = Math.pow(0.5, -1.3) - 2.6 * u2 * SEG2_N;
  return Math.min(Math.pow(val, -1.0 / 1.3), IMF_M_MAX);
}

// ---- environment factors ----
export function metallicity(r, age0, rng, birthTime = 0) {
  const rKpc = r / LY_PER_KPC;
  // Initial stars have born_t=0 and age0 measured backwards from the survey
  // epoch.  A star formed during the survey instead has age0=0 and a positive
  // birthTime; using (birthTime-age0) keeps both cases on one formation-time
  // chemical-evolution curve.  In particular, later births are not all given
  // the same age-zero metallicity.
  const formationTime = birthTime - age0;
  const feh = -0.07 * (rKpc - 8.0) + 0.12 * (formationTime / 10000.0) +
    rng.gauss(0, 0.08);
  return Math.min(Math.max(feh, -1.2), 0.4);
}
export function metalFactor(feh) {
  return Math.min(Math.max(Math.pow(10, 0.7 * feh), 0.15), 1.6);
}
export function ghzFactor(r) {
  // r is light-years; the documented GHZ annulus is specified in kpc.
  // Suppress the core inside ~6 kpc, then reach full habitability by the
  // solar circle (~8 kpc).  The metal-poor outer rim is handled separately
  // by metallicity(), rather than by making the solar circle faint again.
  const rKpc = r / LY_PER_KPC;
  return Math.min(Math.max((rKpc - 6.0) / 2.0, 0.30), 1.0);
}
export function mdwarfFactor(mass) {
  return mass < M_DWARF_MAX_MASS ? 0.5 : 1.0;
}

// ---- disc geometry: Milky Way structure ----
// bulge (boxy/peanut, ~3% of stars) + central bar (~10%) + exponential disc
// truncated at the visible rim; young stars trace the two major spiral arms
// (density wave), old stars sit in the smooth disc.
export function samplePosition(rng, young) {
  const u = rng.random();
  if (u < BULGE_FRAC) {
    const th = rng.range(0, 2 * Math.PI);
    const rr = Math.abs(rng.gauss(0, BULGE_SIG_LY));
    return [rr * Math.cos(th), rr * Math.sin(th), rr, 1];
  }
  if (u < BULGE_FRAC + BAR_FRAC) {
    const bx = rng.range(-BAR_LEN_LY, BAR_LEN_LY);
    const by = rng.gauss(0, BAR_SIG_LY);
    const ca = Math.cos(BAR_ANGLE), sa = Math.sin(BAR_ANGLE);
    const x = bx * ca - by * sa, y = bx * sa + by * ca;
    return [x, y, Math.hypot(x, y), 1];
  }
  let r;
  do {
    // A 2D exponential surface density has p(r) ∝ r exp(-r/h), i.e. a
    // Gamma(shape=2, scale=h) radial distribution. The sum of two
    // exponential variates samples that distribution; rejection truncates it.
    // log1p(-u) is safe for the RNG's possible exact zero and avoids an
    // infinite variate; u is always strictly below one.
    r = -DISC_SCALE_LY * (Math.log1p(-rng.random()) + Math.log1p(-rng.random()));
  } while (r > GALAXY_R);
  let theta;
  // armTheta is detached at ARM_R0.  Do not evaluate its clamped inner
  // branch for disc stars: that would pile every inner young star onto two
  // artificial radial spokes instead of a smooth inner disc.
  if (young && r >= ARM_R0_LY && rng.random() < ARM_FRAC) {
    theta = armTheta(r, rng.int(2)) + rng.gauss(0, ARM_SIG);
  } else {
    theta = rng.range(0, 2 * Math.PI);
  }
  return [r * Math.cos(theta), r * Math.sin(theta), r, 0];
}

export function habitableCount(fpMean, planetF, rng) {
  // fp is an effective f_p × n_e: the mean number of habitable worlds per
  // star before environmental scaling. A Poisson draw gives both zero-planet
  // systems and multiple-planet systems without a deterministic floor.
  const lambda = Math.max(0, fpMean * planetF);
  if (lambda === 0) return 0;
  const limit = Math.exp(-lambda);
  let k = 0, p = 1;
  do {
    k++;
    p *= rng.random();
  } while (p > limit);
  return k - 1;
}

export class Star {
  constructor(idx, x, y, r, mass, age0, fpMean, rng, birthTime = 0) {
    this.idx = idx;
    this.name = "KX-" + String(idx).padStart(4, "0");
    this.x = x; this.y = y; this.r = r;
    // dynamics: disc stars orbit on the rotation curve; frame=1 means the
    // bar/bulge pattern frame (rotates at the pattern speed)
    this.frame = 0;
    this.theta0 = Math.atan2(y, x);
    this.omega = omegaOf(r);
    this.mass = mass;
    this.age0 = age0;
    this.born_t = birthTime;
    // display-clock birth time (renderer-owned; advection units, not Myr)
    this.dispB = 0;
    const [cls, col] = spectralOf(mass);
    this.spec = cls;
    this.spec_color = col;
    this.bright = rng.range(0.7, 1.3);
    this.ms_life = Math.min(100000, Math.max(15, 10000 * Math.pow(mass, -2.5)));
    const feh = metallicity(r, age0, rng, birthTime);
    const pf = metalFactor(feh);
    this.feh = feh;
    this.planet_factor = pf;
    this.life_factor = Math.min(Math.max(
      ghzFactor(r) * mdwarfFactor(mass) * Math.pow(pf, 0.5), 0.05), 1.5);
    this.n_hab = habitableCount(fpMean, pf, rng);
    this.alive = age0 < this.ms_life;
    this.planets = new Array(this.n_hab).fill(this.alive ? BARREN : STERILE);
    this.civ = -1;
    this.colony = false;
    this.ruin = false;
  }
  ageAt(t) {
    return this.age0 + t - this.born_t;
  }
}

export function makeStar(idx, rng, age0, fpMean = 1.0, birthTime = 0) {
  const initial = age0 == null;
  if (initial) age0 = Math.min(10000 * Math.pow(rng.random(), 0.8), 10200);
  const young = age0 < 3000;   // young stars trace the arm density wave
  const [x, y, r, frame] = samplePosition(rng, young);
  if (initial) {
    // mild inside-out age bias, as in disc evolution
    age0 *= 1.0 + 0.25 * (1.0 - Math.min(r, GALAXY_R) / GALAXY_R) * rng.random();
  }
  const mass = sampleMass(rng);
  const s = new Star(idx, x, y, r, mass, Math.min(age0, 10200), fpMean, rng,
    birthTime);
  s.frame = frame;
  return s;
}

export function generateGalaxy(params, rng) {
  const stars = [];
  for (let i = 0; i < params.star_count; i++) {
    stars.push(makeStar(i, rng, null, params.fp));
  }
  return stars;
}