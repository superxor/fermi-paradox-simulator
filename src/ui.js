// DOM HUD — status, observer bands, stats, presets, factor sliders,
// playback, event feed, and the population graph (2D canvas).
import { PRESETS, PRESET_ORDER } from "./presets.js";
import { T_END } from "./params.js";

const SLIDERS = [
  ["fp", "Habitable worlds per star", 0, 3, false, v => v.toFixed(1)],
  ["fl", "Life ignites", 0, 1, false, v => v.toFixed(2)],
  ["fi", "Intelligence evolves", 0, 1, false, v => v.toFixed(2)],
  ["fq", "Technology arises", 0, 1, false, v => v.toFixed(2)],
  ["L_myr", "Civilisation lifetime", 0.01, 2000, true,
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
    this.speedIdx = 1;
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
      <div class="dossier" id="dossier"></div>
      <div class="stats" id="stats"></div>
      <div class="head">Scenarios</div>
      <div class="presets" id="presets"></div>
      <div class="head">Factors · live</div>
      <div class="sliders" id="sliders"></div>
      <div class="playrow" id="playrow"></div>
      <div class="speedrow" id="speedrow"></div>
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
      dossier: root.querySelector("#dossier"),
      stats: root.querySelector("#stats"),
      presets: root.querySelector("#presets"),
      sliders: root.querySelector("#sliders"),
      playrow: root.querySelector("#playrow"),
      speedrow: root.querySelector("#speedrow"),
      events: root.querySelector("#events"),
      graph: root.querySelector("#graph"),
    };

    // presets
    this.presetBtns = PRESET_ORDER.map(name => {
      const b = document.createElement("button");
      b.textContent = PRESETS[name].label;
      b.title = PRESETS[name].desc;
      b.onclick = () => this.cb.preset(name);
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

  setDossier(s) {
    const el = this.el.dossier;
    if (!s) {
      el.className = "dossier";
      el.innerHTML = "";
      return;
    }
    const PLANET = ["barren", "life", "intel", "tech", "sterile"];
    const civ = s.civ >= 0 ? this.sim.civs[s.civ] : null;
    const lines = [
      `<b>${s.name}</b> · ${s.spec}-type · ${s.mass.toFixed(2)} M☉`,
      `age ${Math.round(s.ageAt(this.sim.time))} Myr · [Fe/H] ${s.feh.toFixed(2)}`,
      `habitable ${s.n_hab}: ${s.planets.map(p => PLANET[p]).join(", ") || "none"}`,
      civ
        ? (civ.alive
          ? `civ #${civ.id} — alive, ${civ.age.toFixed(1)} Myr, ${civ.colonies.length} colonies`
          : `civ #${civ.id} — extinct: ${civ.cause}`)
        : (s.ruin ? "ruin of a dead empire" : s.colony ? "colony world" : "unclaimed"),
    ];
    el.innerHTML = lines.join("<br>");
    el.className = "dossier show";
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
    let status, cls;
    if (t >= T_END) { status = "Survey complete"; cls = "dim"; }
    else if (det > 0) { status = `SKY: ${det} signal(s) detected`; cls = "good"; }
    else if (alive > 0) { status = `SKY: silent — ${alive} civ(s) out there`; cls = "warn"; }
    else if (sim.nEmerged > 0) { status = `SKY: graveyard — ${sim.nDead} civs extinct`; cls = "bad"; }
    else { status = "SKY: empty"; cls = "dim"; }
    this.el.status.textContent = status;
    this.el.status.className = "status " + cls;

    const rep = sim.observerReport();
    const obs = sim.stars[sim.observer];
    this.el.obs1.textContent =
      `observer ${obs.name} · civs ≤10 kpc: ${rep.n10k} · radio now: ${rep.signals} · N ≈ ${sim.nDrake.toFixed(0)}`;
    this.el.obs2.textContent =
      `biosig ≤30 ly: ${rep.bio30} · IR ≤100 ly: ${rep.ir100} · laser ≤3 kpc: ${rep.laser3k}`;

    const cells = [
      ["Alive", alive, "c-alive"], ["Extinct", sim.nDead, "c-dead"],
      ["Emerged", sim.nEmerged, ""], ["Ruins", sim.nRuins, ""],
      ["Life worlds", sim.nLife, "c-life"], ["Intelligent", sim.nIntel, "c-intel"],
      ["Claimed", `${sim.nClaimed}/${sim.params.star_count}`, "c-claim"],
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