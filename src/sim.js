// Simulation engine — browser port mirroring simulation.py.
// World pipeline: barren -> life -> intel -> tech civ; expansion waves;
// great filter with early suicide window; mass extinctions; ongoing star
// formation; observer-vs-SETI bands.
import {
  DT, T_END, EXPANSION_INTERVAL,
  RATE_LIFE, RATE_OXY, RATE_INTEL, RATE_TECH,
  REC_INTERVAL, C_LY_PER_MYR, EXP_BUDGET, EXP_CANDIDATES,
  SFR_PER_MYR, EXT_RESET, SUICIDE_WINDOW,
  BARREN, LIFE, OXY, INTEL, TECH, STERILE, radioWindow,
  sfrFactor, SUN_R_LY, MERGER_T, omegaOf,
  SOLAR_AGE_MYR, SOLAR_MS_LIFE_MYR,
} from "./params.js?v=25";
import {
  generateGalaxy, makeStar, LY_PER_KPC, M_DWARF_MAX_MASS,
} from "./galaxy.js?v=25";
import { RNG } from "./rng.js?v=25";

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

    // Select the vantage point before building any simulation bookkeeping,
    // then give it genuine solar properties and an oxygenated Earth.
    this.observer = this._pickObserver();
    this._makeSolarObserver();
    // Keep a compact state history for retarded-time biosignature queries.
    // Each planet has a sorted list of [simulation time, state] transitions.
    for (const s of this.stars) {
      s.stateLog = s.planets.map(st => [[s.born_t, st]]);
    }
    // Dead stars remain in the array for inspection and retarded-time queries;
    // this counter tracks the active population used by the formation cap.
    this.nStarsAlive = this.stars.reduce((n, s) => n + (s.alive ? 1 : 0), 0);

    // grid of colonisable (alive) stars
    this.grid = new Map();

    // scheduled stellar deaths: [time, idx] sorted
    this.deaths = this.stars
      .filter(s => s.alive && s.ms_life - s.age0 > 0 && s.ms_life - s.age0 <= T_END + 5000)
      .map(s => [s.ms_life - s.age0, s.idx])
      .sort((a, b) => a[0] - b[0]);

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
    this._hazardL = Math.max(p.L_myr, 1e-9);
    this._hazardHistory = [{ t: 0, L: this._hazardL }];
    this.nDrake = 0;
    this.maxDetectable = 0;

    this.nEmerged = 0;
    this.nDead = 0;
    this.nLife = 0;
    this.nIntel = 0;
    this.nClaimed = 0;
    this.nRuins = 0;
    this.territoryRev = 0;

    this.abiPool = [];
    this._abiSet = new Set();
    this.lifePool = [];
    this.oxyPool = [];
    this.intelPool = [];

    // Initialize world pools and counters from the actual initial states.
    for (const s of this.stars) {
      if (!s.alive) continue;
      this._gridAdd(s.idx, s.x, s.y);
      for (let pi = 0; pi < s.planets.length; pi++) {
        const st = s.planets[pi];
        if (st === BARREN) this._queueAbiogenesis(s.idx);
        else if (st === LIFE) {
          this.nLife++;
          this.lifePool.push([s.idx, pi]);
        } else if (st === OXY) {
          this.nLife++;
          this.oxyPool.push([s.idx, pi]);
        } else if (st === INTEL) {
          this.nLife++;
          this.nIntel++;
          this.intelPool.push([s.idx, pi]);
        } else if (st === TECH) {
          this.nLife++;
          this.nIntel++;
        }
      }
    }

    // Keep the initial-state bookkeeping coherent if a scenario ever starts
    // with an already-technical world.
    for (const s of this.stars) {
      if (!s.alive) continue;
      for (let pi = 0; pi < s.planets.length; pi++) {
        if (s.planets[pi] === TECH) this._foundCiv(s.idx, pi);
      }
    }

    this._record();
    this.maxDetectable = this.detectableCount();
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
  _setPlanetState(s, pi, state, t = this.time) {
    if (!s.stateLog) {
      s.stateLog = s.planets.map(st => [[s.born_t, st]]);
    }
    if (!s.stateLog[pi]) s.stateLog[pi] = [[s.born_t, s.planets[pi]]];
    const log = s.stateLog[pi];
    const last = log[log.length - 1];
    if (!last || last[1] !== state) log.push([t, state]);
    s.planets[pi] = state;
  }

  _stateAt(s, pi, t) {
    const log = s.stateLog?.[pi];
    if (!log?.length) return s.planets[pi];
    if (t < log[0][0]) return BARREN;
    let lo = 0, hi = log.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (log[mid][0] <= t) lo = mid + 1;
      else hi = mid;
    }
    return log[Math.max(0, lo - 1)][1];
  }

  _insortDeath(t, idx) {
    let lo = 0, hi = this.deaths.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.deaths[mid][0] <= t) lo = mid + 1; else hi = mid;
    }
    this.deaths.splice(lo, 0, [t, idx]);
    // Keep the scan pointer on the next unprocessed event. If the new event
    // is inserted exactly at the pointer, it is that next event and must not
    // be skipped.
    if (lo < this._deathI) this._deathI++;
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
    this.nDrake = this._drakeExpectation();
  }

  _drakeExpectation() {
    // Ensemble survival estimate conditional on the realized civ birth times.
    // Integrate the historical hazard, not the current slider value: changing
    // L must not rewrite survival probabilities for emissions/civs in the past.
    // Host death is a hard cutoff, while great-filter extinction remains a
    // realized event in the Monte-Carlo run rather than a reason to erase the
    // corresponding counterfactual survival contribution.
    let expected = 0;
    const history = this._hazardHistory?.length
      ? this._hazardHistory
      : [{ t: 0, L: Math.max(this.params.L_myr, 1e-9) }];
    for (const civ of this.civs) {
      if (civ.born > this.time) continue;
      const home = this.stars[civ.home];
      const hostDeath = home
        ? (Number.isFinite(home.death_t) ? home.death_t
          : home.born_t + home.ms_life - home.age0)
        : Infinity;
      // This is a current-population ensemble estimate: after the host dies,
      // the contribution is zero, rather than a frozen death-time probability.
      if (this.time >= hostDeath) continue;
      const end = this.time;
      const massFactor = home && home.mass < M_DWARF_MAX_MASS ? 1.3 : 1.0;
      let integrated = 0;
      for (let i = 0; i < history.length; i++) {
        const segmentStart = history[i].t;
        const segmentEnd = i + 1 < history.length
          ? history[i + 1].t
          : this.time;
        const a = Math.max(civ.born, segmentStart);
        const b = Math.min(end, segmentEnd);
        if (b <= a) continue;
        const L = Math.max(history[i].L, 1e-9);
        integrated += (massFactor / L) *
          ((b - a) + 3 * SUICIDE_WINDOW *
            (Math.exp(-(a - civ.born) / SUICIDE_WINDOW) -
             Math.exp(-(b - civ.born) / SUICIDE_WINDOW)));
      }
      expected += Math.exp(-integrated);
    }
    return expected;
  }

  aliveCount() {
    let n = 0;
    for (const c of this.civs) if (c.alive) n++;
    return n;
  }

  _civExistsAt(civ, t) {
    return t >= civ.born &&
      (civ.extinct_at == null || t <= civ.extinct_at);
  }

  _emissionIntervals(civ) {
    // Real civilizations accumulate emission intervals as the simulation
    // advances.  The fallback keeps small manually constructed test/fixture
    // civilizations useful without weakening the recorded-emission model.
    if (Array.isArray(civ.emissions)) return civ.emissions;
    // Fixture/legacy civilizations without a ledger still obey a disabled
    // broadcast drive.  Recorded emissions never take this branch, so switching
    // the drive off cannot erase signals already in flight.
    if (this.params.fc <= 0 || civ.broadcast === false) return [];
    const end = Math.min(
      civ.extinct_at ?? Infinity,
      civ.radioEnd ?? civ.born + radioWindow(this.params),
    );
    return end > civ.born ? [[civ.born, end]] : [];
  }

  _appendEmission(civ, start, end) {
    if (!(end > start)) return;
    if (!Array.isArray(civ.emissions)) civ.emissions = [];
    const last = civ.emissions[civ.emissions.length - 1];
    // Coalesce adjacent steps into one continuous emission interval.  This
    // keeps the ledger small even for long-lived civilizations.
    if (last && start <= last[1] + 1e-9) {
      last[1] = Math.max(last[1], end);
    } else {
      civ.emissions.push([start, end]);
    }
  }

  _recordBroadcastEmissions(previousTime, currentTime) {
    // Record the actual emission interval, clipped to both the leakage window
    // and the civilization's lifetime.  In particular, a 0.05 Myr leakage
    // window is not lost merely because the state timestep is 0.1 Myr.
    if (this.params.fc <= 0) return;
    for (const civ of this.civs) {
      if (!Array.isArray(civ.emissions) || civ.broadcast === false) continue;
      const start = Math.max(previousTime, civ.born);
      const end = Math.min(
        currentTime,
        civ.extinct_at ?? currentTime,
        civ.radioEnd ?? civ.born + radioWindow(this.params),
      );
      this._appendEmission(civ, start, end);
    }
  }

  _observerAliveAt(obs, t) {
    if (!obs) return false;
    // death_t records an actual kill (including a manually advanced fixture);
    // otherwise derive the scheduled main-sequence endpoint.  Keeping this
    // time-aware is important: detectableCount(t) may be querying an arrival
    // before the observer's death while the current sim time is later.
    if (Number.isFinite(obs.death_t)) return t < obs.death_t;
    if (obs.alive === false && Number.isFinite(this.time) && t >= this.time) {
      return false;
    }
    if (Number.isFinite(obs.born_t) && Number.isFinite(obs.ms_life) &&
        Number.isFinite(obs.age0)) {
      return t < obs.born_t + obs.ms_life - obs.age0;
    }
    return obs.alive !== false;
  }

  _lightTravel(civ, obs) {
    const h = this.stars[civ.home];
    if (!h || !obs) return null;
    return Math.hypot(h.x - obs.x, h.y - obs.y) / C_LY_PER_MYR;
  }

  _signalArrived(civ, obs, t = this.time) {
    // Sol cannot detect its own broadcast as an external SETI signal.  The
    // civilization remains in global demographics and Drake-N, but is excluded
    // from observer-specific measurements.
    if (civ.home === this.observer) return false;
    if (!this._observerAliveAt(obs, t)) return false;
    const lightTravel = this._lightTravel(civ, obs);
    if (lightTravel == null) return false;
    // Each emission is shifted by its own light-travel time.  Looking at the
    // emission ledger, rather than civ.alive, preserves signals in flight
    // after extinction and after the broadcast drive is switched off.
    for (const [start, end] of this._emissionIntervals(civ)) {
      if (t >= start + lightTravel && t <= end + lightTravel) return true;
    }
    return false;
  }

  _updateDetectablePeak(previousTime, currentTime) {
    // A signal can begin and end between two state steps.  Evaluate the
    // analytic arrival-interval endpoints inside this step so sweep maxima
    // and the dashboard do not miss those short-lived arrivals.
    const times = [previousTime, currentTime];
    for (const civ of this.civs) {
      const lightTravel = this._lightTravel(civ, this.stars[this.observer]);
      if (lightTravel == null) continue;
      for (const [start, end] of this._emissionIntervals(civ)) {
        const arrivalStart = start + lightTravel;
        const arrivalEnd = end + lightTravel;
        if (arrivalEnd < previousTime || arrivalStart > currentTime) continue;
        times.push(
          Math.max(previousTime, arrivalStart),
          Math.min(currentTime, arrivalEnd),
        );
      }
    }
    times.sort((a, b) => a - b);
    let last = NaN;
    for (const t of times) {
      if (t < previousTime - 1e-9 || t > currentTime + 1e-9) continue;
      if (Math.abs(t - last) < 1e-9) continue;
      last = t;
      this.maxDetectable = Math.max(
        this.maxDetectable || 0, this.detectableCount(t),
      );
    }
  }

  // Number of radio signals reaching the observer at time t.  This includes
  // signals emitted before a civilization went extinct, provided they were
  // emitted during its leakage window and have had time to arrive.
  detectableCount(t = this.time) {
    const obs = this.stars[this.observer];
    if (!obs) return 0;
    let n = 0;
    for (const civ of this.civs) {
      if (this._signalArrived(civ, obs, t)) n++;
    }
    return n;
  }

  // -------------------------------------------------------------- observer
  _pickObserver() {
    // Select a nearby solar-type disc star, then replace its properties with
    // the actual solar initial condition in _makeSolarObserver().
    if (!this.stars.length) return -1;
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

  _makeSolarObserver() {
    if (this.observer < 0) return;
    const s = this.stars[this.observer];
    const theta = Math.atan2(s.y, s.x);
    s.name = "SOL";
    s.r = SUN_R_LY;
    s.x = s.r * Math.cos(theta);
    s.y = s.r * Math.sin(theta);
    s.theta0 = theta;
    s.frame = 0;
    s.omega = omegaOf(s.r);
    s.mass = 1.0;
    s.age0 = SOLAR_AGE_MYR;
    s.born_t = 0;
    s.dispB = 0;
    s.spec = "G";
    s.spec_color = [255, 244, 234];
    s.bright = 1.0;
    s.ms_life = SOLAR_MS_LIFE_MYR;
    s.feh = 0;
    s.planet_factor = 1;
    s.life_factor = 1;
    s.n_hab = 1;
    s.planets = [OXY];
    s.stateLog = s.planets.map(st => [[s.born_t, st]]);
    s.alive = s.age0 < s.ms_life;
    s.civ = -1;
    s.colony = false;
    s.ruin = false;
  }

  _queueAbiogenesis(si) {
    const s = this.stars[si];
    if (!s || !s.alive || this._abiSet.has(si) ||
        !s.planets.some(st => st === BARREN)) return;
    this._abiSet.add(si);
    this.abiPool.push(si);
  }

  observerReport() {
    const obs = this.stars[this.observer];
    if (!this._observerAliveAt(obs, this.time)) {
      return { n100: 0, n3k: 0, n10k: 0, nearest: null,
        signals: 0, bio30: 0, ir100: 0, laser3k: 0 };
    }

    // Count living external civilizations, not claimed stars or ruins.  Sol's
    // own civilization is local context, not another object in our sky.
    let n100 = 0, n3k = 0, n10k = 0, nearest = null;
    for (const civ of this.civs) {
      if (!civ.alive || civ.home === this.observer) continue;
      const h = this.stars[civ.home];
      if (!h) continue;
      const d = Math.hypot(h.x - obs.x, h.y - obs.y);
      if (d <= 100) n100++;
      if (d <= 3 * LY_PER_KPC) n3k++;
      if (d <= 10 * LY_PER_KPC) n10k++;
      if (nearest === null || d < nearest) nearest = d;
    }

    let bio30 = 0;
    for (const s of this.stars) {
      const dist = Math.hypot(s.x - obs.x, s.y - obs.y);
      // This strip is an external survey: Earth's own biosignature is not a
      // detection by the observer of another world.
      if (s.idx === this.observer || !s.n_hab || dist > 30) continue;
      const emissionTime = this.time - dist / C_LY_PER_MYR;
      if (emissionTime < s.born_t) continue;
      let hasLife = false;
      for (let pi = 0; pi < s.planets.length; pi++) {
        const st = this._stateAt(s, pi, emissionTime);
        if (st === LIFE || st === OXY || st === INTEL || st === TECH) {
          hasLife = true; break;
        }
      }
      if (hasLife) bio30++;
    }

    let signals = 0, ir100 = 0, laser3k = 0;
    for (const civ of this.civs) {
      if (civ.home === this.observer) continue;
      const h = this.stars[civ.home];
      if (!h) continue;
      const dist = Math.hypot(h.x - obs.x, h.y - obs.y);
      const lightTravel = dist / C_LY_PER_MYR;
      const emissionTime = this.time - lightTravel;
      const arrived = this._signalArrived(civ, obs);
      if (arrived) signals++;
      // Waste heat does not require a broadcast, but it is still retarded by
      // light travel and must have been emitted while the civ existed.
      if (dist <= 100 && this._civExistsAt(civ, emissionTime)) ir100++;
      // Lasers use the same recorded emission ledger as radio: an extinct
      // civilization's already-arriving laser emission still counts.
      if (dist <= 3 * LY_PER_KPC && arrived) laser3k++;
    }
    return { n100, n3k, n10k, nearest, signals, bio30, ir100, laser3k };
  }

  // ---------------------------------------------------------- star deaths
  _killStar(s) {
    const wasAlive = s.alive;
    s.alive = false;
    if (wasAlive) {
      s.death_t = this.time;
      this.nStarsAlive = Math.max(0, (this.nStarsAlive ?? 1) - 1);
    }
    this._gridRemove(s.idx, s.x, s.y);
    for (let pi = 0; pi < s.planets.length; pi++) {
      const st = s.planets[pi];
      if (st === LIFE || st === OXY) this.nLife -= 1;
      else if (st === INTEL || st === TECH) { this.nLife -= 1; this.nIntel -= 1; }
      this._setPlanetState(s, pi, STERILE);
    }
    if (s.civ >= 0) {
      const civ = this.civs[s.civ];
      if (civ.alive) {
        if (civ.home === s.idx) {
          this._extinct(civ, "host star died");
        } else {
          const ci = civ.colonies.indexOf(s.idx);
          if (ci >= 0) {
            civ.colonies.splice(ci, 1);
            if (civ.colonyBorn) civ.colonyBorn.splice(ci, 1);
            s.colony = false;
            s.ruin = true;
            this.nClaimed -= 1;
            this.nRuins += 1;
            this.territoryRev++;
          }
        }
      }
    }
  }

  // -------------------------------------------------------------- civ ops
  _foundCiv(si, pi) {
    const s = this.stars[si];
    // Check ownership before changing the world state.  Technology on a
    // colony joins its living owner; it must not create a second independent
    // civilization (and must not leave the world stuck at INTEL).
    if (s.civ >= 0) {
      const old = this.civs[s.civ];
      if (old?.alive) {
        if (s.planets[pi] === INTEL) {
          this._setPlanetState(s, pi, TECH);
          if (old.home !== si) {
            this._log(`tech society on ${s.name} joins civ #${old.id}`);
          }
        }
        return true;
      }
      if (old) {
        const oi = old.colonies.indexOf(si);
        if (oi >= 0) {
          old.colonies.splice(oi, 1);
          old.colonyBorn?.splice(oi, 1);
        }
      }
      if (s.ruin) { s.ruin = false; this.nRuins -= 1; }
    }
    // INTEL -> TECH: the world keeps counting toward both n_life and
    // n_intel (a tech civ still has life and minds), so no tally changes.
    this._setPlanetState(s, pi, TECH);
    const cid = this.civs.length;
    const civ = {
      id: cid, home: si, colonies: [si], colonyBorn: [this.time],
      age: 0, alive: true, born: this.time, extinct_at: null,
      radioEnd: this.time + radioWindow(this.params), emissions: [],
      cause: null, causeClass: null, peak_size: 1, next_col: 0,
    };
    this.civs.push(civ);
    s.civ = cid;
    s.colony = true;
    this._gridRemove(si, s.x, s.y);
    this.nClaimed += 1;
    this.nEmerged += 1;
    this.territoryRev++;
    this._log(`tech civ #${cid} arose at ${s.name}`);
    return true;
  }

  _extinct(civ, cause) {
    civ.alive = false;
    civ.extinct_at = this.time;
    civ.age = Math.max(0, this.time - civ.born);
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
    this.territoryRev++;
    this._log(`civ #${civ.id} extinguished after ${civ.age.toFixed(1)} Myr (${cause})`);
  }

  _colonise(civ, si) {
    const s = this.stars[si];
    if (!s.alive) return;
    if (s.civ >= 0 && !s.ruin) return;
    const wasRuin = s.ruin;
    const previous = s.civ >= 0 ? this.civs[s.civ] : null;
    if (previous && previous !== civ) {
      const oi = previous.colonies.indexOf(si);
      if (oi >= 0) {
        previous.colonies.splice(oi, 1);
        previous.colonyBorn?.splice(oi, 1);
      }
    }
    this._gridRemove(si, s.x, s.y);
    s.civ = civ.id;
    s.colony = true;
    s.ruin = false;
    if (wasRuin) this.nRuins -= 1;
    civ.colonies.push(si);
    if (!civ.colonyBorn) {
      civ.colonyBorn = civ.colonies.slice(0, -1).map(() => civ.born);
    }
    civ.colonyBorn.push(this.time);
    if (civ.colonies.length > civ.peak_size) civ.peak_size = civ.colonies.length;
    this.nClaimed += 1;
    this.territoryRev++;
  }

  // ------------------------------------------------------------ expansion
  _expandAll() {
    const p = this.params;
    // Do not clamp the ship speed or the distance travelled: those clamps
    // made fast colony ships move more slowly than the selected physical
    // speed.  Reach is limited naturally by the finite galaxy, not a heuristic
    // radius cap.
    const stepLy = p.vc * C_LY_PER_MYR * EXPANSION_INTERVAL;
    const budget = Math.max(1, Math.round(EXP_BUDGET * p.fc));

    for (const civ of this.civs) {
      if (!civ.alive || !civ.colonies.length) continue;
      // New colonies may be appended while this loop runs.  Select only from
      // the parent list that existed at the start of the tick.
      const parentCount = civ.colonies.length;
      const first = ((civ.next_col % parentCount) + parentCount) % parentCount;
      const nCol = Math.min(parentCount, budget);

      for (let k = 0; k < nCol; k++) {
        const ci = (first + k) % parentCount;
        const si = civ.colonies[ci];
        const s = this.stars[si];
        if (!s?.alive || stepLy <= 0) continue;
        const colonyBorn = civ.colonyBorn?.[ci] ?? civ.born;
        const colonyAge = Math.max(0, this.time - colonyBorn);
        const reach = p.vc * C_LY_PER_MYR * colonyAge;
        if (reach <= 0) continue;
        // A ship cannot jump farther than one expansion step, and cannot yet
        // exceed the launching colony's physical reach.
        const maxDistance = Math.min(stepLy, reach);
        const maxDistance2 = maxDistance * maxDistance;
        let found = 0, tries = 0;
        while (found < EXP_CANDIDATES && tries < EXP_CANDIDATES * 3) {
          tries++;
          const dx = this.rng.range(-stepLy, stepLy);
          const dy = this.rng.range(-stepLy, stepLy);
          if (dx * dx + dy * dy > stepLy * stepLy) continue;
          const cell = this.grid.get(this._key(s.x + dx, s.y + dy));
          if (!cell) continue;
          const tj = cell[this.rng.int(cell.length)];
          const t = this.stars[tj];
          if (!t?.alive) continue;
          // Each parent colony is both the launch point and the clock for its
          // own reach; the civilization's home star is not the reference.
          const hx = t.x - s.x, hy = t.y - s.y;
          if (hx * hx + hy * hy > maxDistance2) continue;
          // Only a valid target consumes the probe budget; invalid cell
          // candidates must not starve the remaining nearby probes.
          found++;
          if (this.rng.random() < p.pcol) this._colonise(civ, tj);
        }
      }
      civ.next_col = (first + nCol) % parentCount;
    }
  }

  // ----------------------------------------------------------------- step
  step() {
    const p = this.params, dt = DT;
    const previousTime = this.time;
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

    // 1b. ongoing star formation.  Dead stars stay in the array for the
    // inspector, so cap the *active* population rather than cumulative array
    // length; otherwise formation permanently stops after 800 additional
    // births even while old stars are dying.
    const initialStarCount = Number.isFinite(p.star_count)
      ? p.star_count : this.stars.length;
    const starCap = Math.max(0, initialStarCount) + 800;
    if (this.nStarsAlive < starCap) {
      this._sfr += SFR_PER_MYR * dt * sfrFactor(this.time);
      while (this._sfr >= 1.0 && this.nStarsAlive < starCap) {
        this._sfr -= 1.0;
        const s = makeStar(this.stars.length, this.rng, 0.0, p.fp, this.time);
        s.born_t = this.time;
        s.stateLog = s.planets.map(st => [[this.time, st]]);
        this.stars.push(s);
        this._insortDeath(this.time + s.ms_life, s.idx);
        if (s.alive) {
          this.nStarsAlive++;
          this._gridAdd(s.idx, s.x, s.y);
          this._queueAbiogenesis(s.idx);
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
        if (this.rng.random() < pTech) {
          if (!this._foundCiv(e[0], e[1])) keep.push(e);
        } else keep.push(e);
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
          this._setPlanetState(s, e[1], BARREN);
          this.nLife -= 1;
          this._queueAbiogenesis(e[0]);
          this._log(`mass extinction on ${s.name} resets life`);
          continue;
        }
        if (pOx > 0 && this.rng.random() < pOx) {
          this._setPlanetState(s, e[1], OXY); // n_life unchanged: oxygenated still has life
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
          this._setPlanetState(s, e[1], BARREN);
          this.nLife -= 1;
          this._queueAbiogenesis(e[0]);
          this._log(`mass extinction on ${s.name} resets life`);
          continue;
        }
        if (pIntel > 0 && this.rng.random() < pIntel) {
          this._setPlanetState(s, e[1], INTEL);
          this.nIntel += 1;
          this.intelPool.push(e);
        } else keep.push(e);
      }
      this.oxyPool = keep;
    }

    // 4. abiogenesis (ramped, per-star life_factor)
    if (p.fl > 0) {
      const current = this.abiPool;
      this.abiPool = [];
      this._abiSet.clear();
      for (const si of current) {
        const s = this.stars[si];
        if (!s.alive || !s.planets.some(st => st === BARREN)) continue;
        const ramp = Math.min(Math.max((s.ageAt(this.time) - 500) / 700, 0), 1);
        const pLife = p.fl * RATE_LIFE * dt * s.life_factor * ramp;
        if (pLife > 0) {
          let hit = -1;
          for (let pi = 0; pi < s.planets.length; pi++) {
            if (s.planets[pi] === BARREN && this.rng.random() < pLife) {
              hit = pi;
              break;
            }
          }
          if (hit >= 0) {
            this._setPlanetState(s, hit, LIFE);
            this.nLife += 1;
            this.lifePool.push([si, hit]);
          }
        }
        // Requeue only if a barren world remains. Mass-extinction resets use
        // the same helper, so reset worlds can undergo abiogenesis again.
        this._queueAbiogenesis(si);
      }
    }

    // 5. civ ageing + great filter (early suicide window).  Integrate the
    // hazard over the actual exposure interval and use 1-exp(-integral), so
    // even very small L values remain valid probabilities.  A civ founded in
    // this step has zero exposure yet and cannot be born and killed instantly.
    const L = Math.max(p.L_myr, 1e-9);
    if (L !== this._hazardL) {
      const last = this._hazardHistory[this._hazardHistory.length - 1];
      if (last.t === previousTime) last.L = L;
      else this._hazardHistory.push({ t: previousTime, L });
      this._hazardL = L;
    }
    for (const civ of this.civs) {
      if (!civ.alive) continue;
      const ageEnd = Math.max(0, this.time - civ.born);
      const ageStart = Math.max(0, Math.min(ageEnd, previousTime - civ.born));
      civ.age = ageEnd;
      const home = this.stars[civ.home];
      const massFactor = home && home.mass < M_DWARF_MAX_MASS ? 1.3 : 1.0;
      const integrated = (massFactor / L) *
        ((ageEnd - ageStart) + 3 * SUICIDE_WINDOW *
          (Math.exp(-ageStart / SUICIDE_WINDOW) -
           Math.exp(-ageEnd / SUICIDE_WINDOW)));
      const h = 1 - Math.exp(-integrated);
      if (h > 0 && this.rng.random() < h) this._extinct(civ, "great filter");
    }

    // Record emissions only after the lifetime is known for this step.  The
    // peak calculation then sees every arrival endpoint inside the step.
    this._recordBroadcastEmissions(previousTime, this.time);
    this._updateDetectablePeak(previousTime, this.time);
    this.nDrake = this._drakeExpectation();

    // 6. expansion
    if (p.fc <= 0) {
      // Do not accumulate missed ticks while the drive is disabled.  Starting
      // with a fresh cadence avoids replaying a backlog on consecutive steps
      // when the slider is switched back on.
      this._nextExp = this.time + EXPANSION_INTERVAL;
    } else if (this.time + 1e-9 >= this._nextExp) {
      // Use the current tick as the next wave's origin.  This also makes a
      // delayed/fixture step perform one deliberate expansion, not a burst of
      // catch-up expansions.
      this._nextExp = this.time + EXPANSION_INTERVAL;
      this._expandAll();
    }

    // 7. stats
    if (this.time >= this._nextRec) {
      this._nextRec += REC_INTERVAL;
      this._record();
    }
  }
}