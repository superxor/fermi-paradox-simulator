// Seeded RNG (mulberry32) with the helpers the galaxy/sim need.
export class RNG {
  constructor(seed) {
    this.s = (seed >>> 0) || 1;
  }
  random() {
    this.s = (this.s + 0x6D2B79F5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.random();
  }
  int(n) {
    return Math.floor(this.random() * n);
  }
  gauss(mu = 0, sig = 1) {
    let u = 0, v = 0;
    while (u === 0) u = this.random();
    while (v === 0) v = this.random();
    return mu + sig * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
}