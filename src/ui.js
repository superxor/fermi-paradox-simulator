// DOM HUD — status, observer bands, stats, presets, factor sliders,
// playback, event feed, and the population graph (2D canvas).
import { PRESETS, PRESET_ORDER } from "./presets.js?v=25";
import { T_END } from "./params.js?v=25";

export const SLIDERS = [
  ["fp", "Mean habitable worlds/star", 0, 3, false, v => v.toFixed(1)],
  ["fl", "Life ignites", 0, 1, false, v => v.toFixed(2)],
  ["fi", "Intelligence evolves", 0, 1, false, v => v.toFixed(2)],
  ["fq", "Technology arises", 0, 1, false, v => v.toFixed(2)],
  ["L_myr", "Great-filter timescale", 0.01, 2000, true,
    v => (v < 10 ? v.toFixed(2) : v.toFixed(0)) + " Myr"],
  ["fc", "Expansion drive", 0, 1, false, v => v.toFixed(2)],
  ["vc", "Colony ship speed", 1e-4, 0.05, true, v => v.toFixed(4) + " c"],
  ["pcol", "Colonisation success", 0, 1, false, v => v.toFixed(2)],
];

export class UI {
  constructor(root, sim, cb) {
    this.sim = sim;
    this.cb = cb;           // {preset, reset, reseed, play, speed, param, tour, mute}
    this.playing = true;
    this.speedIdx = 0;   // calm default; the ×-buttons step up from here
    this._taxTick = 0;
    this.SPEEDS = [1, 4, 12, 36];
    this.activePreset = null;
    this.muted = false;
    this._build(root);
  }

  _build(root) {
    root.innerHTML = `
      <div class="hdr">
        <div class="title">Fermi Paradox Simulator</div>
        <div class="sub">a Drake-equation galaxy survey · browser edition</div>
      </div>
      <div class="year" id="year">T + 0 Myr</div>
      <div class="pbar"><div id="pfill"></div></div>
      <div class="status" id="status">SKY: empty</div>
      <div class="obs" id="obs1"></div>
      <div class="obs" id="obs2"></div>
      <div class="stats" id="stats"></div>
      <div class="head">Scenarios</div>
      <div class="presets" id="presets"></div>
      <div class="head collapsible" id="factorshead">Factors · live
        <span class="caret" id="factorscaret">▸</span></div>
      <div class="sliders collapsed" id="sliders"></div>
      <div class="playrow" id="playrow"></div>
      <div class="speedrow" id="speedrow"></div>
      <div class="head">View</div>
      <div class="viewrow">
        <span class="slabel">Tilt (inclination)</span>
        <span class="sval" id="tiltval">0°</span>
        <input type="range" id="tilt" min="0" max="60" step="1" value="0">
        <button id="photobtn">Photo mode</button>
      </div>
      <div class="head">Sensitivity sweep</div>
      <div class="sweeprow">
        <select id="sweepknob"></select>
        <button id="sweepbtn">Run sweep</button>
      </div>
      <div class="obs" id="sweepstat">re-simulate one factor across its range</div>
      <canvas id="sweepplot"></canvas>
      <div class="head">Filter taxonomy</div>
      <canvas id="taxplot"></canvas>
      <div class="head">Recent events</div>
      <div class="events" id="events"></div>
      <canvas id="graph"></canvas>
    `;
    this.el = {
      year: root.querySelector("#year"),
      pfill: root.querySelector("#pfill"),
      status: root.querySelector("#status"),
      obs1: root.querySelector("#obs1"),
      obs2: root.querySelector("#obs2"),
      stats: root.querySelector("#stats"),
      presets: root.querySelector("#presets"),
      sliders: root.querySelector("#sliders"),
      playrow: root.querySelector("#playrow"),
      speedrow: root.querySelector("#speedrow"),
      events: root.querySelector("#events"),
      graph: root.querySelector("#graph"),
      factorshead: root.querySelector("#factorshead"),
      factorscaret: root.querySelector("#factorscaret"),
      tilt: root.querySelector("#tilt"),
      tiltval: root.querySelector("#tiltval"),
      photobtn: root.querySelector("#photobtn"),
      sweepknob: root.querySelector("#sweepknob"),
      sweepbtn: root.querySelector("#sweepbtn"),
      sweepstat: root.querySelector("#sweepstat"),
      sweepplot: root.querySelector("#sweepplot"),
      taxplot: root.querySelector("#taxplot"),
    };

    // presets (with hover explanation cards)
    this.tipEl = document.createElement("div");
    this.tipEl.id = "tip";
    document.body.appendChild(this.tipEl);
    this.presetBtns = PRESET_ORDER.map((name, i) => {
      const b = document.createElement("button");
      b.textContent = PRESETS[name].label;
      b.onclick = () => this.cb.preset(name);
      b.onmouseenter = () => this._showTip(b, name, i + 1);
      b.onmouseleave = () => this._hideTip();
      b.onfocus = () => this._showTip(b, name, i + 1);
      b.onblur = () => this._hideTip();
      this.el.presets.appendChild(b);
      return b;
    });

    // sliders
    this.sliders = {};
    for (const [key, label, lo, hi, log, fmt] of SLIDERS) {
      const wrap = document.createElement("div");
      wrap.className = "srow";
      const lab = document.createElement("span");
      lab.className = "slabel";
      lab.textContent = label;
      const val = document.createElement("span");
      val.className = "sval";
      const inp = document.createElement("input");
      inp.type = "range";
      inp.min = 0; inp.max = 1000; inp.step = 1;
      const toT = v => log
        ? (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))
        : (v - lo) / (hi - lo);
      const fromT = t => log
        ? Math.exp(Math.log(lo) + t * (Math.log(hi) - Math.log(lo)))
        : lo + t * (hi - lo);
      inp.value = Math.round(toT(this.sim.params[key]) * 1000);
      inp.oninput = () => {
        const v = fromT(inp.value / 1000);
        this.sim.params[key] = v;
        this.cb.param(key, v);
      };
      wrap.append(lab, val, inp);
      this.el.sliders.appendChild(wrap);
      this.sliders[key] = { inp, val, fmt };
    }

    // playback
    const mk = (parent, label, fn, cls) => {
      const b = document.createElement("button");
      b.textContent = label;
      if (cls) b.className = cls;
      b.onclick = fn;
      parent.appendChild(b);
      return b;
    };
    this.playBtn = mk(this.el.playrow, "Pause", () => this.cb.play());
    mk(this.el.playrow, "Reset", () => this.cb.reset());
    mk(this.el.playrow, "New seed", () => this.cb.reseed());
    mk(this.el.playrow, "Tour", () => this.cb.tour());
    mk(this.el.playrow, "Sound", () => this.cb.mute());
    this.speedBtns = this.SPEEDS.map((sp, i) =>
      mk(this.el.speedrow, "x" + sp, () => { this.speedIdx = i; }));

    // factors section starts collapsed; the header toggles it
    this.el.factorshead.onclick = () => {
      const collapsed = this.el.sliders.classList.toggle("collapsed");
      this.el.factorscaret.textContent = collapsed ? "▸" : "▾";
    };

    // view: tilt slider + photo mode
    this.el.tilt.oninput = () => {
      this.el.tiltval.textContent = this.el.tilt.value + "°";
      this.cb.tilt(+this.el.tilt.value);
    };
    this.el.photobtn.onclick = () => this.cb.photo();

    // sensitivity sweep
    for (const [key, label] of SLIDERS.map(s => [s[0], s[1]])) {
      const o = document.createElement("option");
      o.value = key;
      o.textContent = label;
      this.el.sweepknob.appendChild(o);
    }
    this.el.sweepbtn.onclick = () => this.cb.sweep(this.el.sweepknob.value);

    this.syncSliders();
  }

  syncSliders() {
    for (const key in this.sliders) {
      const { inp, val, fmt } = this.sliders[key];
      const v = this.sim.params[key];
      const lo = key === "L_myr" ? 0.01 : key === "vc" ? 1e-4 : 0;
      const hi = key === "L_myr" ? 2000 : key === "vc" ? 0.05 : (key === "fp" ? 3 : 1);
      const t = (key === "L_myr" || key === "vc")
        ? (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))
        : (v - lo) / (hi - lo);
      inp.value = Math.round(Math.min(1, Math.max(0, t)) * 1000);
      val.textContent = fmt(v);
    }
  }

  _showTip(btn, name, hotkey) {
    const t = this.tipEl;
    t.innerHTML = `<b>${PRESETS[name].label}</b> ` +
      `<span class="tip-key">[${hotkey}]</span><br>${PRESETS[name].desc}`;
    t.className = "show";
    const r = btn.getBoundingClientRect();
    const tw = t.offsetWidth, th = t.offsetHeight;
    const x = Math.max(8, Math.min(r.left, window.innerWidth - tw - 8));
    let y = r.bottom + 8;
    if (y + th > window.innerHeight - 8) y = r.top - th - 8;
    t.style.left = x + "px";
    t.style.top = y + "px";
  }

  _hideTip() {
    this.tipEl.className = "";
  }

  sweepStat(text) {
    this.el.sweepstat.textContent = text;
  }

  // ------------------------------------------------ filter taxonomy bars
  _drawTax() {
    const counts = { early: 0, late: 0, stellar: 0 };
    for (const c of this.sim.civs) {
      if (c.causeClass) counts[c.causeClass]++;
    }
    const cv = this.el.taxplot;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * devicePixelRatio) cv.width = w * devicePixelRatio;
    if (cv.height !== h * devicePixelRatio) cv.height = h * devicePixelRatio;
    const ctx = cv.getContext("2d");
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const rows = [
      ["early filter (suicide window)", counts.early, "#ffc460"],
      ["late great filter", counts.late, "#ff7676"],
      ["host-star death", counts.stellar, "#60cdff"],
    ];
    const max = Math.max(1, ...rows.map(r => r[1]));
    const bw = w - 150;
    ctx.font = "11px system-ui";
    rows.forEach(([label, n, col], i) => {
      const y = 8 + i * 20;
      ctx.fillStyle = "#1e2336";
      ctx.fillRect(8, y, bw, 12);
      ctx.fillStyle = col;
      ctx.fillRect(8, y, Math.max(1, bw * n / max), 12);
      ctx.fillStyle = "#c4cbdc";
      ctx.fillText(label, 8 + bw + 6, y + 10);
      ctx.fillStyle = "#06060e";
      if (n > 0) ctx.fillText(String(n), 10, y + 10);
    });
  }

  setSweep(results, knob) {
    this._sweep = { results, knob };
    this._drawSweep();
  }

  _drawSweep() {
    if (!this._sweep) return;
    const { results, knob } = this._sweep;
    const cv = this.el.sweepplot;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * devicePixelRatio) cv.width = w * devicePixelRatio;
    if (cv.height !== h * devicePixelRatio) cv.height = h * devicePixelRatio;
    const ctx = cv.getContext("2d");
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!results.length) return;
    const def = SLIDERS.find(s => s[0] === knob);
    const isLog = def ? def[4] : false;
    const vs = results.map(r => r.v);
    const x0 = isLog ? Math.log(vs[0]) : vs[0];
    const x1 = isLog ? Math.log(vs[vs.length - 1]) : vs[vs.length - 1];
    const ymax = Math.max(1, ...results.map(r => r.maxDet));
    const X = v => 34 + (w - 42) *
      ((isLog ? Math.log(v) : v) - x0) / Math.max(1e-12, x1 - x0);
    const Y = v => h - 16 - (h - 26) * (v / ymax);
    ctx.strokeStyle = "#1e2336";
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const gy = 6 + (h - 26) * i / 4;
      ctx.moveTo(34, gy); ctx.lineTo(w - 8, gy);
    }
    ctx.stroke();
    ctx.strokeStyle = "#60cdff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    results.forEach((r, i) => {
      const x = X(r.v), y = Y(r.maxDet);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = "#60cdff";
    for (const r of results) {
      ctx.beginPath();
      ctx.arc(X(r.v), Y(r.maxDet), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#8b93a6";
    ctx.font = "11px system-ui";
    ctx.fillText(String(results[results.length - 1].maxDet), 4, 12);
    ctx.fillText("0", 4, h - 12);
    ctx.fillText(def ? def[1] : knob, 34, h - 4);
  }

  setActivePreset(name) {
    this.activePreset = name;
    this.presetBtns.forEach((b, i) => {
      b.classList.toggle("active", PRESET_ORDER[i] === name);
    });
  }

  update() {
    const sim = this.sim;
    const t = sim.time;
    this.el.year.textContent = "T + " + Math.floor(t).toLocaleString() + " Myr";
    this.el.pfill.style.width = (100 * Math.min(1, t / T_END)) + "%";

    const det = sim.detectableCount();
    const alive = sim.aliveCount();
    // The sky line is observer-specific; global demographic counters below
    // still include Sol's own civilization.
    const external = sim.civs.filter(c => c.home !== sim.observer);
    const externalAlive = external.reduce((n, c) => n + (c.alive ? 1 : 0), 0);
    const externalDead = external.length - externalAlive;
    let status, cls;
    if (t >= T_END) { status = "Survey complete"; cls = "dim"; }
    else if (det > 0) { status = `SKY: ${det} signal(s) detected`; cls = "good"; }
    else if (externalAlive > 0) { status = `SKY: silent — ${externalAlive} civ(s) out there`; cls = "warn"; }
    else if (externalDead > 0) { status = `SKY: graveyard — ${externalDead} civs extinct`; cls = "bad"; }
    else { status = "SKY: empty"; cls = "dim"; }
    this.el.status.textContent = status;
    this.el.status.className = "status " + cls;

    const rep = sim.observerReport();
    this.el.obs1.textContent =
      `observer SOL · civs ≤10 kpc: ${rep.n10k} · radio now: ${rep.signals} · N ≈ ${sim.nDrake.toFixed(0)} ensemble`;
    this.el.obs2.textContent =
      `external biosig ≤30 ly: ${rep.bio30} · IR ≤100 ly: ${rep.ir100} · laser ≤3 kpc: ${rep.laser3k}`;

    const cells = [
      ["Alive", alive, "c-alive"], ["Extinct", sim.nDead, "c-dead"],
      ["Emerged", sim.nEmerged, ""], ["Ruins", sim.nRuins, ""],
      ["Life worlds", sim.nLife, "c-life"], ["Intelligent", sim.nIntel, "c-intel"],
      ["Claimed", `${sim.nClaimed}/${sim.nStarsAlive ?? sim.stars.length}`, "c-claim"],
      ["Signals", det, "c-acc"],
    ];
    this.el.stats.innerHTML = cells.map(([k, v, c]) =>
      `<span class="k">${k}</span><span class="v ${c}">${v}</span>`).join("");

    this.el.events.innerHTML = sim.events.slice(-6).reverse()
      .map(e => `<span class="et">${Math.floor(e.t)}</span> ${e.text}`).join("<br>");

    this.playBtn.textContent = this.playing ? "Pause" : "Play";
    this.speedBtns.forEach((b, i) =>
      b.classList.toggle("active", i === this.speedIdx));
    this.presetBtns.forEach((b, i) =>
      b.classList.toggle("active", PRESET_ORDER[i] === this.activePreset));

    this._drawGraph();
    if (++this._taxTick % 60 === 0) this._drawTax();
  }

  _drawGraph() {
    const cv = this.el.graph;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * devicePixelRatio || cv.height !== h * devicePixelRatio) {
      cv.width = w * devicePixelRatio;
      cv.height = h * devicePixelRatio;
    }
    const ctx = cv.getContext("2d");
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const hist = this.sim.history;
    if (hist.length < 2) return;
    let maxv = 10;
    for (const r of hist) {
      maxv = Math.max(maxv, r.alive, r.dead, r.claimed, r.life);
    }
    const X = t => 4 + (w - 8) * (t / T_END);
    const Y = v => (h - 18) - (h - 24) * Math.min(1, v / maxv);
    ctx.strokeStyle = "#1e2336";
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const gy = 6 + (h - 24) * i / 4;
      ctx.moveTo(4, gy); ctx.lineTo(w - 4, gy);
    }
    ctx.stroke();
    const series = [
      ["alive", "#6effba"], ["dead", "#9ea1af"],
      ["claimed", "#68b0ff"], ["life", "#96dc82"],
    ];
    for (const [key, col] of series) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      hist.forEach((r, i) => {
        const x = X(r.t), y = Y(r[key]);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    ctx.fillStyle = "#8b93a6";
    ctx.font = "11px system-ui";
    for (let i = 0; i <= 4; i++) {
      ctx.fillText(String(i * 2.5), Math.max(2, X(i * T_END / 4) - 8), h - 5);
    }
    ctx.fillText("Gyr", w - 28, h - 5);
  }
}