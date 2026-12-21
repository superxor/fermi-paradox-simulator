// Galaxy generation — browser port mirroring galaxy.py:
// Kroupa IMF, exponential disc + 2 log-spiral arms + bulge,
// radial metallicity gradient, Galactic Habitable Zone, red-dwarf penalty.
import { GALAXY_R, BARREN } from "./params.js?v=2";

export const LY_PER_KPC = 3086.0;
const IMF_M_MIN = 0.08, IMF_M_MAX = 120.0;

export const SPECTRAL = [
  [16.0, "O", [155, 176, 255]],
  [8.0, "B", [170, 191, 255]],
  [2.1, "A", [202, 215, 255]],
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

// ---- Kroupa (2001) IMF, inverse CDF per segment ----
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
export function metallicity(r, age0, rng) {
  const rKpc = r / LY_PER_KPC;
  const feh = -0.07 * (rKpc - 8.0) - 0.12 * (age0 / 10000.0) + rng.gauss(0, 0.08);
  return Math.min(Math.max(feh, -1.2), 0.4);
}
export function metalFactor(feh) {
  return Math.min(Math.max(Math.pow(10, 0.7 * feh), 0.15), 1.6);
}
export function ghzFactor(r) {
  return Math.min(Math.max((r - 6000) / 12000, 0.30), 1.0);
}
export function mdwarfFactor(mass) {
  return mass < 0.55 ? 0.5 : 1.0;
}

// ---- disc geometry ----
export function samplePosition(rng) {
  let r;
  if (rng.random() < 0.16) {
    r = Math.min(Math.abs(rng.gauss(0, GALAXY_R / 7.0)), GALAXY_R / 4.5);
  } else {
    const h = GALAXY_R / 3.2;
    for (;;) {
      r = rng.range(0.4, GALAXY_R);
      if (rng.random() < (r / h) * Math.exp(1.0 - r / h)) break;
    }
  }
  let theta;
  if (rng.random() < 0.20) {
    theta = rng.range(0, 2 * Math.PI);
  } else {
    const arm = rng.int(2);
    theta = arm * Math.PI + 1.6 * Math.log(Math.max(r, 500) / 500) + rng.gauss(0, 0.16);
  }
  return [r * Math.cos(theta), r * Math.sin(theta), r];
}

export function habitableCount(fpMean, planetF, rng) {
  const lam = fpMean * planetF;
  let n = Math.floor(lam) + (rng.random() < lam - Math.floor(lam) ? 1 : 0);
  if (n > 0 && n < 3 && rng.random() < 0.22) n += 1;
  return Math.min(n, 3);
}

export class Star {
  constructor(idx, x, y, r, mass, age0, fpMean, rng) {
    this.idx = idx;
    this.name = "KX-" + String(idx).padStart(4, "0");
    this.x = x; this.y = y; this.r = r;
    this.mass = mass;
    this.age0 = age0;
    this.born_t = 0;
    const [cls, col] = spectralOf(mass);
    this.spec = cls;
    this.spec_color = col;
    this.bright = rng.range(0.7, 1.3);
    this.ms_life = Math.min(100000, Math.max(15, 10000 * Math.pow(mass, -2.5)));
    const feh = metallicity(r, age0, rng);
    const pf = metalFactor(feh);
    this.feh = feh;
    this.planet_factor = pf;
    this.life_factor = Math.min(Math.max(
      ghzFactor(r) * mdwarfFactor(mass) * Math.pow(pf, 0.5), 0.05), 1.5);
    this.n_hab = habitableCount(fpMean, pf, rng);
    this.planets = new Array(this.n_hab).fill(BARREN);
    this.alive = age0 < this.ms_life;
    this.civ = -1;
    this.colony = false;
    this.ruin = false;
  }
  ageAt(t) {
    return this.age0 + t - this.born_t;
  }
}

export function makeStar(idx, rng, age0, fpMean = 1.0) {
  const [x, y, r] = samplePosition(rng);
  const mass = sampleMass(rng);
  if (age0 == null) {
    let a = 10000 * Math.pow(rng.random(), 0.8);
    a *= 1.0 + 0.25 * (1.0 - Math.min(r, GALAXY_R) / GALAXY_R) * rng.random();
    age0 = Math.min(a, 10200);
  } else {
    age0 = 0.0; // newly formed star
  }
  return new Star(idx, x, y, r, mass, age0, fpMean, rng);
}

export function generateGalaxy(params, rng) {
  const stars = [];
  for (let i = 0; i < params.star_count; i++) {
    stars.push(makeStar(i, rng, null, params.fp));
  }
  return stars;
}