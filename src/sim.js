// Simulation engine — browser port mirroring simulation.py.
// World pipeline: barren -> life -> intel -> tech civ; expansion waves;
// great filter with early suicide window; mass extinctions; ongoing star
// formation; observer-vs-SETI bands.
import {
  DT, T_END, GALAXY_R, EXPANSION_INTERVAL,
  RATE_LIFE, RATE_OXY, RATE_INTEL, RATE_TECH,
  REC_INTERVAL, C_LY_PER_MYR, EXP_BUDGET, EXP_CANDIDATES,
  SFR_PER_MYR, EXT_RESET, SUICIDE_WINDOW,
  BARREN, LIFE, OXY, INTEL, TECH, STERILE, radioWindow,
  sfrFactor, SUN_R_LY, MERGER_T,
} from "./params.js?v=18";
import { generateGalaxy, makeStar } from "./galaxy.js?v=18";
import { RNG } from "./rng.js?v=18";

const CELL = 2500.0;

export class Simulation {
  constructor(params) {
    this.params = params;
    this.reset();
  }

  reset(seed) {
    const p = this.params;
    if (seed !== undefined && seed !== null) this.seed = seed;
    if (this.seed === undefined || this.seed === null) {
      this.seed = p.seed !== undefined ? p.seed : 1;
    }
    this.gen = (this.gen || 0) + 1;   // views rebuild sprite caches on gen change
    this.rng = new RNG(this.seed);
    this.stars = generateGalaxy(p, this.rng);

    // grid of colonisable (alive) stars
    this.grid = new Map();
    for (const s of this.stars) {
      if (s.alive) this._gridAdd(s.idx, s.x, s.y);
    }

    // scheduled stellar deaths: [time, idx] sorted
    this.deaths = this.stars
      .filter(s => s.alive && s.ms_life - s.age0 > 0 && s.ms_life - s.age0 <= T_END + 5000)
      .map(s => [s.ms_life - s.age0, s.idx])
      .sort((a, b) => a[0] - b[0]);

    this.abiPool = [];
    for (const s of this.stars) {
      if (s.alive && s.planets.some(st => st === BARREN)) this.abiPool.push(s.idx);
    }
    this.lifePool = [];
    this.oxyPool = [];
    this.intelPool = [];

    this.time = 0;
    this._merged = false;
    this._entered = false;
    this.civs = [];
    this.events = [];
    this.eventSeq = 0;
    this.history = [];

    this._nextExp = EXPANSION_INTERVAL;
    this._nextRec = REC_INTERVAL;
    this._deathI = 0;
    this._sfr = 0;
    this.births = [];
    this.nDrake = 0;

    this.nEmerged = 0;
    this.nDead = 0;
    this.nLife = 0;
    this.nIntel = 0;
    this.nClaimed = 0;
    this.nRuins = 0;

    this.observer = this._pickObserver();
    this._record();
  }

  // ---------------------------------------------------------------- grid
  _key(x, y) {
    return Math.floor(x / CELL) + "," + Math.floor(y / CELL);
  }
  _gridAdd(idx, x, y) {
    const k = this._key(x, y);
    let c = this.grid.get(k);
    if (!c) { c = []; this.grid.set(k, c); }
    c.push(idx);
  }
  _gridRemove(idx, x, y) {
    const k = this._key(x, y);
    const c = this.grid.get(k);
    if (!c) return;
    const i = c.indexOf(idx);
    if (i >= 0) c.splice(i, 1);
    if (!c.length) this.grid.delete(k);
  }
  _insortDeath(t, idx) {
    let lo = 0, hi = this.deaths.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.deaths[mid][0] <= t) lo = mid + 1; else hi = mid;
    }
    this.deaths.splice(lo, 0, [t, idx]);
    // keep the scan pointer valid
    if (lo <= this._deathI) this._deathI++;
  }

  // ---------------------------------------------------------------- events
  _log(text) {
    this.events.push({ t: this.time, text });
    if (this.events.length > 40) this.events.shift();
    this.eventSeq++;
  }

  _record() {
    this.history.push({
      t: this.time,
      alive: this.aliveCount(),
      dead: this.nDead,
      claimed: this.nClaimed,
      life: this.nLife,
      det: this.detectableCount(),
    });
    const cutoff = this.time - 1000;
    while (this.births.length && this.births[0] < cutoff - 1000) this.births.shift();
    const recent = this.births.filter(b => b >= cutoff).length;
    this.nDrake = (recent / 1000) * this.params.L_myr;
  }

  aliveCount() {
    let n = 0;
    for (const c of this.civs) if (c.alive) n++;
    return n;
  }

  detectableCount() {
    if (this.params.fc <= 0) return 0;
    const w = radioWindow(this.params);
    let n = 0;
    for (const c of this.civs) if (c.alive && c.age <= w) n++;
    return n;
  }

  // -------------------------------------------------------------- observer
  _pickObserver() {
    // the observer is our Sun: a G-type star at R0 = 8.2 kpc
    let best = -1, bd = 1e18;
    for (const s of this.stars) {
      if (s.r < SUN_R_LY - 3300 || s.r > SUN_R_LY + 3700) continue;
      if (s.mass < 0.8 || s.mass > 1.04) continue;
      const d = Math.abs(s.r - SUN_R_LY);
      if (d < bd) { bd = d; best = s.idx; }
    }
    if (best < 0) {
      for (const s of this.stars) {
        const d = Math.abs(s.r - SUN_R_LY);
        if (d < bd) { bd = d; best = s.idx; }
      }
    }
    return best;
  }

  observerReport() {
    const obs = this.stars[this.observer];
    let n100 = 0, n3k = 0, n10k = 0, nearest = null;
    for (const s of this.stars) {
      if (s.civ < 0) continue;
      const d = Math.hypot(s.x - obs.x, s.y - obs.y);
      if (d <= 100) n100++;
      if (d <= 3000) n3k++;
      if (d <= 10000) n10k++;
      if (nearest === null || d < nearest) nearest = d;
    }
    let bio30 = 0;
    for (const s of this.stars) {
      if (!s.n_hab) continue;
      let hasLife = false;
      for (const st of s.planets) {
        if (st === LIFE || st === OXY || st === INTEL || st === TECH) {
          hasLife = true; break;
        }
      }
      if (hasLife && Math.hypot(s.x - obs.x, s.y - obs.y) <= 30) bio30++;
    }
    const win = radioWindow(this.params);
    let signals = 0, ir100 = 0, laser3k = 0;
    if (this.params.fc > 0) {
      for (const civ of this.civs) {
        if (!civ.alive) continue;
        const h = this.stars[civ.home];
        const dist = Math.hypot(h.x - obs.x, h.y - obs.y);
        const lt = dist / C_LY_PER_MYR;
        if (civ.born <= this.time - lt && this.time - lt <= civ.born + win) signals++;
        if (dist <= 100) ir100++;
        if (dist <= 3000 && civ.age <= win) laser3k++;
      }
    }
    return { n100, n3k, n10k, nearest, signals, bio30, ir100, laser3k };
  }

  // ---------------------------------------------------------- star deaths
  _killStar(s) {
    s.alive = false;
    this._gridRemove(s.idx, s.x, s.y);
    for (let pi = 0; pi < s.planets.length; pi++) {
      const st = s.planets[pi];
      if (st === LIFE || st === OXY) this.nLife -= 1;
      else if (st === INTEL || st === TECH) { this.nLife -= 1; this.nIntel -= 1; }
      s.planets[pi] = STERILE;
    }
    if (s.civ >= 0) {
      const civ = this.civs[s.civ];
      if (civ.alive) {
        if (civ.home === s.idx) {
          this._extinct(civ, "host star died");
        } else if (civ.colonies.includes(s.idx)) {
          civ.colonies.splice(civ.colonies.indexOf(s.idx), 1);
          s.colony = false;
          s.ruin = true;
          this.nClaimed -= 1;
          this.nRuins += 1;
        }
      }
    }
  }

  // -------------------------------------------------------------- civ ops
  _foundCiv(si, pi) {
    const s = this.stars[si];
    // INTEL -> TECH: the world keeps counting toward both n_life and
    // n_intel (a tech civ still has life and minds), so no tally changes.
    s.planets[pi] = TECH;
    if (s.civ >= 0) {
      const old = this.civs[s.civ];
      if (old.alive) return;  // world already owned by a living empire
      if (s.ruin) { s.ruin = false; this.nRuins -= 1; }
    }
    const cid = this.civs.length;
    const civ = {
      id: cid, home: si, colonies: [si], age: 0, alive: true,
      born: this.time, extinct_at: null, cause: null, causeClass: null,
      peak_size: 1, next_col: 0,
    };
    this.civs.push(civ);
    s.civ = cid;
    s.colony = true;
    this._gridRemove(si, s.x, s.y);
    this.nClaimed += 1;
    this.nEmerged += 1;
    this.births.push(this.time);
    this._log(`tech civ #${cid} arose at ${s.name}`);
  }

  _extinct(civ, cause) {
    civ.alive = false;
    civ.extinct_at = this.time;
    civ.cause = cause;
    // taxonomy: which filter did the killing?
    civ.causeClass = cause.startsWith("host star") ? "stellar"
      : (civ.age < 100 ? "early" : "late");
    this.nDead += 1;
    for (const si of civ.colonies) {
      const s = this.stars[si];
      s.ruin = true;
      s.colony = false;
      this.nClaimed -= 1;
      this.nRuins += 1;
      if (s.alive) this._gridAdd(si, s.x, s.y);  // reclaimable by neighbours
    }
    this._log(`civ #${civ.id} extinguished after ${civ.age.toFixed(1)} Myr (${cause})`);
  }

  _colonise(civ, si) {
    const s = this.stars[si];
    if (!s.alive) return;
    if (s.civ >= 0 && !s.ruin) return;
    const wasRuin = s.ruin;
    this._gridRemove(si, s.x, s.y);
    s.civ = civ.id;
    s.colony = true;
    s.ruin = false;
    if (wasRuin) this.nRuins -= 1;
    civ.colonies.push(si);
    if (civ.colonies.length > civ.peak_size) civ.peak_size = civ.colonies.length;
    this.nClaimed += 1;
  }

  // ------------------------------------------------------------ expansion
  _expandAll() {
    const p = this.params;
    const stepLy = Math.min(Math.max(p.vc * C_LY_PER_MYR * EXPANSION_INTERVAL, 25), 12000);
    const reachCap = GALAXY_R * 1.3;
    const budget = Math.max(1, Math.round(EXP_BUDGET * p.fc));

    for (const civ of this.civs) {
      if (!civ.alive) continue;
      const reach = Math.min(p.vc * C_LY_PER_MYR * civ.age, reachCap);
      const nCol = Math.min(civ.colonies.length, budget);
      const home = this.stars[civ.home];
      const reach2 = reach * reach;

      for (let k = 0; k < nCol; k++) {
        const si = civ.colonies[(civ.next_col + k) % civ.colonies.length];
        const s = this.stars[si];
        let found = 0, tries = 0;
        while (found < EXP_CANDIDATES && tries < EXP_CANDIDATES * 3) {
          tries++;
          const dx = this.rng.range(-stepLy, stepLy);
          const dy = this.rng.range(-stepLy, stepLy);
          if (dx * dx + dy * dy > stepLy * stepLy) continue;
          const cell = this.grid.get(this._key(s.x + dx, s.y + dy));
          if (!cell) continue;
          found++;
          const tj = cell[this.rng.int(cell.length)];
          const t = this.stars[tj];
          const hx = t.x - home.x, hy = t.y - home.y;
          if (hx * hx + hy * hy > reach2) continue;
          if (this.rng.random() < p.pcol) this._colonise(civ, tj);
        }
      }
    }
  }

  // ----------------------------------------------------------------- step
  step() {
    const p = this.params, dt = DT;
    this.time += dt;

    // the satellite merger ignites the starburst (see sfrFactor)
    if (!this._entered && this.time >= MERGER_T - 2500) {
      this._entered = true;
      this._log("satellite galaxy enters the halo");
    }
    if (!this._merged && this.time >= MERGER_T) {
      this._merged = true;
      this._log("satellite galaxy merger — starburst ignites");
    }

    // 1. scheduled stellar deaths
    while (this._deathI < this.deaths.length && this.deaths[this._deathI][0] <= this.time) {
      this._killStar(this.stars[this.deaths[this._deathI][1]]);
      this._deathI++;
    }

    // 1b. ongoing star formation
    if (this.stars.length < p.star_count + 800) {
      this._sfr += SFR_PER_MYR * dt * sfrFactor(this.time);
      while (this._sfr >= 1.0) {
        this._sfr -= 1.0;
        const s = makeStar(this.stars.length, this.rng, 0.0, p.fp);
        s.born_t = this.time;
        this.stars.push(s);
        this._insortDeath(this.time + s.ms_life, s.idx);
        if (s.alive) {
          this._gridAdd(s.idx, s.x, s.y);
          if (s.n_hab) this.abiPool.push(s.idx);
        }
      }
    }

    // 2. intelligent -> tech
    const pTech = p.fq * RATE_TECH * dt;
    if (pTech > 0 && this.intelPool.length) {
      const keep = [];
      for (const e of this.intelPool) {
        const s = this.stars[e[0]];
        if (s.planets[e[1]] !== INTEL) continue;
        if (this.rng.random() < pTech) this._foundCiv(e[0], e[1]);
        else keep.push(e);
      }
      this.intelPool = keep;
    }

    // 3. life -> oxygenation (the gate: minds need an oxidised atmosphere
    //    first), then oxygenated -> intelligent; both stages carry
    //    mass-extinction resets
    const pOx = RATE_OXY * dt;
    if (this.lifePool.length) {
      const keep = [];
      for (const e of this.lifePool) {
        const s = this.stars[e[0]];
        if (s.planets[e[1]] !== LIFE) continue;
        if (this.rng.random() < EXT_RESET * dt) {
          s.planets[e[1]] = BARREN;
          this.nLife -= 1;
          this._log(`mass extinction on ${s.name} resets life`);
          continue;
        }
        if (pOx > 0 && this.rng.random() < pOx) {
          s.planets[e[1]] = OXY;   // n_life unchanged: oxygenated still has life
          this.oxyPool.push(e);
        } else keep.push(e);
      }
      this.lifePool = keep;
    }
    // oxygenated -> intelligent
    const pIntel = p.fi * RATE_INTEL * dt;
    if (this.oxyPool.length) {
      const keep = [];
      for (const e of this.oxyPool) {
        const s = this.stars[e[0]];
        if (s.planets[e[1]] !== OXY) continue;
        if (this.rng.random() < EXT_RESET * dt) {
          s.planets[e[1]] = BARREN;
          this.nLife -= 1;
          this._log(`mass extinction on ${s.name} resets life`);
          continue;
        }
        if (pIntel > 0 && this.rng.random() < pIntel) {
          s.planets[e[1]] = INTEL;
          this.nIntel += 1;
          this.intelPool.push(e);
        } else keep.push(e);
      }
      this.oxyPool = keep;
    }

    // 4. abiogenesis (ramped, per-star life_factor)
    if (p.fl > 0) {
      const keep = [];
      for (const si of this.abiPool) {
        const s = this.stars[si];
        if (!s.alive) continue;
        const ramp = Math.min(Math.max((s.ageAt(this.time) - 500) / 700, 0), 1);
        const pLife = p.fl * RATE_LIFE * dt * s.life_factor * ramp;
        if (pLife <= 0) { keep.push(si); continue; }
        let hit = -1;
        for (let pi = 0; pi < s.planets.length; pi++) {
          if (s.planets[pi] === BARREN && this.rng.random() < pLife) { hit = pi; break; }
        }
        if (hit >= 0) {
          s.planets[hit] = LIFE;
          this.nLife += 1;
          this.lifePool.push([si, hit]);
        }
        let barren = false;
        for (const st of s.planets) if (st === BARREN) { barren = true; break; }
        if (barren) keep.push(si);
      }
      this.abiPool = keep;
    }

    // 5. civ ageing + great filter (early suicide window)
    const baseHazard = dt / Math.max(p.L_myr, 1e-9);
    for (const civ of this.civs) {
      if (!civ.alive) continue;
      civ.age += dt;
      let h = baseHazard * (1 + 3 * Math.exp(-civ.age / SUICIDE_WINDOW));
      if (this.stars[civ.home].mass < 0.55) h *= 1.3;
      if (this.rng.random() < h) this._extinct(civ, "great filter");
    }

    // 6. expansion
    if (p.fc > 0 && this.time >= this._nextExp) {
      this._nextExp += EXPANSION_INTERVAL;
      this._expandAll();
    }

    // 7. stats
    if (this.time >= this._nextRec) {
      this._nextRec += REC_INTERVAL;
      this._record();
    }
  }
}