// Boot, input handling, main loop, cinematic tour, synth audio.
import { Simulation } from "./sim.js?v=25";
import { defaultParams, T_END, STERILE, TECH } from "./params.js?v=25";
import { applyPreset, PRESET_ORDER } from "./presets.js?v=25";
import { UI, SLIDERS } from "./ui.js?v=25";
import { View, SOLAR_SYSTEM } from "./render.js?v=25";

// ------------------------------------------------------------ synth audio
class Snd {
  constructor() {
    this.ok = false;
    this.muted = false;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      // ambient drone
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = "sine"; o.frequency.value = 55;
      g.gain.value = 0.035;
      o.connect(g); g.connect(this.master);
      o.start();
      const o2 = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      o2.type = "sine"; o2.frequency.value = 82.5;
      g2.gain.value = 0.02;
      o2.connect(g2); g2.connect(this.master);
      o2.start();
      this.ok = true;
    } catch (e) {
      this.ok = false;
    }
  }
  _blip(freq, dur, vol, type = "sine") {
    if (!this.ok || this.muted) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + dur);
    o.connect(g); g.connect(this.master);
    o.start();
    o.stop(this.ctx.currentTime + dur);
  }
  resume() {
    // browsers create AudioContexts suspended; a user gesture must resume them
    if (this.ok && this.ctx.state === "suspended") this.ctx.resume();
  }
  ping() { this._blip(880, 0.22, 0.20); }
  thud() { this._blip(110, 0.55, 0.26); }
  blip() { this._blip(440, 0.10, 0.13, "triangle"); }
  toggle() {
    this.muted = !this.muted;
    if (this.ok) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}

// ------------------------------------------------------------------- boot
const params = defaultParams();
const sim = new Simulation(params);
const snd = new Snd();
document.addEventListener("pointerdown", () => snd.resume(), { once: true });
document.addEventListener("keydown", () => snd.resume(), { once: true });

const view = new View(null, sim);
await view.init();

const ui = new UI(document.getElementById("hud"), sim, {
  preset(name) {
    endTour();
    sim.params = applyPreset(sim.params, name);
    sim.reset();
    view.selected = null;
    ui.syncSliders();
    ui.setActivePreset(name);
  },
  reset() { endTour(); sim.reset(); view.selected = null; },
  reseed() {
    endTour();
    sim.reset(Math.floor(Math.random() * 1e9));
    view.selected = null;
  },
  play() { ui.playing = !ui.playing; },
  tour() {
    if (tour) endTour();
    else { tour = true; tourTarget = null; tourStar = null; tourHold = 0; }
  },
  mute() { snd.toggle(); },
  param() { /* fp applies on reset; others live */ },
  tilt(deg) { view.setTilt(deg); },
  photo() { togglePhoto(); },
  sweep(knob) { runSweep(knob); },
});

// ------------------------------------------------------------------ input
const stage = document.getElementById("stage");
let dragging = false, dragStart = null, moved = false;

// on-screen zoom controls + tour caption, overlaid on the stage
const zbar = document.createElement("div");
zbar.id = "zoombar";
zbar.innerHTML =
  '<button id="zin" title="zoom in">+</button>' +
  '<button id="zout" title="zoom out">&#8722;</button>' +
  '<button id="zfit" title="fit the galaxy">fit</button>' +
  '<button id="zorbits" class="active" title="real orbital motion: ' +
  'on / off — stars ride the rotation curve, shown at quarter speed">' +
  'orbits</button>';
stage.appendChild(zbar);
document.getElementById("zin").addEventListener("click",
  () => view.zoomAt(1.25, view.vw / 2, view.vh / 2));
document.getElementById("zout").addEventListener("click",
  () => view.zoomAt(1 / 1.25, view.vw / 2, view.vh / 2));
document.getElementById("zfit").addEventListener("click", () => {
  view.camX = 0; view.camY = 0; view._fit();
});
const orbBtn = document.getElementById("zorbits");
orbBtn.addEventListener("click", () => {
  view.orbitsOn = !view.orbitsOn;
  orbBtn.classList.toggle("active", view.orbitsOn);
});
const capEl = document.createElement("div");
capEl.id = "caption";
stage.appendChild(capEl);

// map inspector: the python build draws the selected star's biography as a
// panel over the map, not in the side HUD — mirror that here
const inspEl = document.createElement("div");
inspEl.id = "inspector";
stage.appendChild(inspEl);

function inspectorHTML(s) {
  const PLANET = ["barren", "simple life", "oxygenated", "intelligent life",
    "tech civ (home)", "sterilised"];
  const PCOL = ["i-dim", "i-life", "i-oxy", "i-intel", "i-tech", "i-bad"];
  const rows = [];
  const isObserver = s.idx === sim.observer;
  const title = isObserver
    ? `SOL — ${s.alive ? "G2V star" : "dead remnant"}`
    : `${s.name} — ${s.spec}-type star`;
  rows.push(`<div class="i-title">${title}</div>`);
  rows.push(`<div class="i-dim">age ${Math.round(s.ageAt(sim.time))} Myr · ` +
    `main-sequence life ${Math.round(s.ms_life)} Myr</div>`);
  rows.push(s.alive
    ? `<div class="i-dim">status: main sequence</div>`
    : `<div class="i-bad">status: dead remnant</div>`);
  rows.push(`<div class="i-dim">habitable worlds: ${s.n_hab} · ` +
    `[Fe/H] ${s.feh.toFixed(2)}</div>`);
  if (isObserver) {
    // the observer is us — list the real Solar System, world by world
    SOLAR_SYSTEM.forEach(([name, , , , note]) => {
      let label = note, cls = "i-dim";
      if (!s.alive) {
        label = "sterilised";
        cls = "i-bad";
      } else if (name === "Earth" && s.planets.length) {
        const st = s.planets[0];
        label = PLANET[st] || "?";
        if (st !== STERILE && st !== TECH) label += " · home";
        cls = PCOL[st] || "i-dim";
      }
      rows.push(`<div class="${cls}">` +
        `&nbsp;&nbsp;${name}: ${label}</div>`);
    });
  } else {
    s.planets.forEach((st, i) => {
      rows.push(`<div class="${PCOL[st] || "i-dim"}">&nbsp;&nbsp;planet ` +
        `${i + 1}: ${PLANET[st] || "?"}</div>`);
    });
  }
  if (s.civ >= 0) {
    const c = sim.civs[s.civ];
    const role = c.home === s.idx ? "home world"
      : (s.colony ? "colony" : "ruin");
    if (c.alive) {
      rows.push(`<div class="i-alive">civ #${c.id} (${role}) — alive, ` +
        `${c.age.toFixed(1)} Myr old, ${c.colonies.length} star(s)</div>`);
      rows.push(`<div class="i-dim">&nbsp;&nbsp;dossier: founded ` +
        `T+${Math.round(c.born)} Myr · peak ${c.peak_size} star(s)</div>`);
    } else {
      rows.push(`<div class="i-bad">civ #${c.id} (${role}) — extinct at ` +
        `${Math.round(c.extinct_at || 0)} Myr</div>`);
      rows.push(`<div class="i-dim">&nbsp;&nbsp;dossier: founded ` +
        `T+${Math.round(c.born)} Myr · died ` +
        `T+${Math.round(c.extinct_at || 0)} Myr</div>`);
      rows.push(`<div class="i-dim">&nbsp;&nbsp;cause: ${c.cause || "?"} · ` +
        `lifespan ${Math.round((c.extinct_at || 0) - c.born)} Myr · ` +
        `peak ${c.peak_size} star(s)</div>`);
    }
  }
  return rows.join("");
}

// --------------------------------------------- observer "you are here" layer
const youChip = document.createElement("div");
youChip.id = "youare";
youChip.textContent = "☉ SOL · ⊕ Earth — you are here";
stage.appendChild(youChip);
const sbar = document.createElement("div");
sbar.id = "scalebar";
sbar.innerHTML = '<div id="sbarline"></div><span id="sbarlab"></span>';
stage.appendChild(sbar);
const sbarLine = sbar.querySelector("#sbarline");
const sbarLab = sbar.querySelector("#sbarlab");
let sbarLast = -1;
function updateOverlays() {
  const obs = sim.stars[sim.observer];
  if (obs) {
    youChip.textContent = obs.planets[0] === STERILE
      ? "☉ SOL — you are here"
      : "☉ SOL · ⊕ Earth — you are here";
    const dp = view.dispOf(sim.observer);
    const [ox, oy] = view.worldToScreen(dp[0], dp[1]);
    const on = ox > -40 && ox < view.vw + 40 && oy > -40 && oy < view.vh + 40;
    youChip.style.display = on ? "" : "none";
    if (on) {
      youChip.style.left = Math.max(8, Math.min(ox + 14, view.vw - 150)) + "px";
      youChip.style.top = Math.max(8, Math.min(oy - 28, view.vh - 30)) + "px";
    }
  }
  // scale bar: pick a round 1/2/5×10^n light-year length near 140 px
  const raw = 140 / view.scale;
  const p10 = Math.pow(10, Math.floor(Math.log10(raw)));
  let nice = p10;
  for (const m of [5, 2, 1]) {
    if (m * p10 <= raw) { nice = m * p10; break; }
  }
  if (nice !== sbarLast) {
    sbarLast = nice;
    sbarLine.style.width = Math.round(nice * view.scale) + "px";
    sbarLab.textContent = nice >= 1000
      ? (nice / 1000).toLocaleString() + " kly"
      : nice.toLocaleString() + " ly";
  }
}

// ---------------------------------------------------------------- photo mode
let photoOn = false;
function togglePhoto() {
  photoOn = !photoOn;
  document.body.classList.toggle("photo", photoOn);
}
const shootBtn = document.createElement("button");
shootBtn.id = "shoot";
shootBtn.textContent = "save png";
stage.appendChild(shootBtn);
shootBtn.onclick = () => {
  // render synchronously then capture in the same task, before the WebGL
  // buffer is cleared by compositing
  view.app.renderer.render(view.app.stage);
  view.app.canvas.toBlob(b => {
    if (!b) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = "fermi-paradox-photo.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, "image/png");
};

// ---------------------------------------------------------- sensitivity sweep
let sweepWorker = null;
function runSweep(knob) {
  const def = SLIDERS.find(s => s[0] === knob);
  if (!def) return;
  const [, , lo, hi, isLog] = def;
  const values = [];
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    values.push(isLog
      ? Math.exp(Math.log(lo) + t * (Math.log(hi) - Math.log(lo)))
      : lo + t * (hi - lo));
  }
  if (!sweepWorker) {
    sweepWorker = new Worker(
      new URL("./sweepWorker.js?v=25", import.meta.url), { type: "module" });
    sweepWorker.onmessage = (e) => {
      const m = e.data;
      if (m.type === "progress") {
        ui.sweepStat(`sweep ${m.knob} · ${m.done}/${m.total} runs done`);
      } else if (m.type === "done") {
        ui.setSweep(m.results, m.knob);
        ui.sweepStat("peak detectable civs per value — where the sky goes loud");
      }
    };
  }
  ui.sweepStat("sweeping in a worker thread…");
  sweepWorker.postMessage({
    knob, values, base: { ...sim.params }, seed: sim.seed ?? 1,
  });
}
window.addEventListener("keydown", e => {
  if (e.key === "p") togglePhoto();
  else if (e.key === "Escape" && photoOn) togglePhoto();
});

function endTour() {
  tour = false;
  tourTarget = null;
  tourStar = null;
  tourHold = 0;
  capEl.className = "";
}
function captionFor(s) {
  if (s.civ >= 0) {
    const c = sim.civs[s.civ];
    capEl.textContent = c.alive
      ? `tour · civ #${c.id} — alive · ${c.age.toFixed(0)} Myr · ` +
        `${c.colonies.length} colonies (peak ${c.peak_size})`
      : `tour · civ #${c.id} — extinct · ${c.cause}`;
  } else {
    const title = s.idx === sim.observer
      ? `SOL — ${s.alive ? "G2V star" : "dead remnant"} · age ${Math.round(s.ageAt(sim.time))} Myr`
      : `${s.name} — ${s.spec}-type · ${Math.round(s.ageAt(sim.time))} Myr`;
    capEl.textContent = `tour · ${title}` +
      (s.ruin ? " · ruin of a dead empire" : s.colony ? " · colony world" : "");
  }
  capEl.className = "show";
}

stage.addEventListener("wheel", e => {
  e.preventDefault();
  const f = Math.pow(1.25, (e.deltaY < 0 ? 1 : -1));
  view.zoomAt(f, e.clientX, e.clientY);
}, { passive: false });

// presses that begin on a UI overlay must not start a pan nor capture the
// pointer (capture would retarget pointerup away from the button, killing
// its click event)
function onOverlay(e) {
  return !!(e.target.closest && e.target.closest(
    "#zoombar, #caption, #shoot, #inspector"
  ));
}

stage.addEventListener("pointerdown", e => {
  if (onOverlay(e)) return;
  dragging = true; dragStart = [e.clientX, e.clientY]; moved = false;
  endTour();  // manual navigation cancels the tour and its caption
  try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic ptr */ }
});
stage.addEventListener("pointermove", e => {
  if (!dragging) return;
  const dx = e.clientX - dragStart[0], dy = e.clientY - dragStart[1];
  if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
  if (moved) { view.pan(dx, dy); dragStart = [e.clientX, e.clientY]; }
});
stage.addEventListener("pointerup", e => {
  if (onOverlay(e)) return;
  dragging = false;
  if (!moved) {
    view.selected = view.pick(e.clientX, e.clientY);
  }
});

window.addEventListener("keydown", e => {
  if (e.key === " ") { ui.playing = !ui.playing; e.preventDefault(); }
  else if (e.key === "t") {
    if (tour) endTour();
    else { tour = true; tourTarget = null; tourStar = null; tourHold = 0; }
  }
  else if (e.key === "m") { snd.toggle(); }
  else if (e.key === "r") { endTour(); sim.reset(); view.selected = null; }
  else if (e.key === "n") {
    endTour();
    sim.reset(Math.floor(Math.random() * 1e9));
    view.selected = null;
  }
  else if (e.key === "+" || e.key === "=") ui.speedIdx = Math.min(3, ui.speedIdx + 1);
  else if (e.key === "-") ui.speedIdx = Math.max(0, ui.speedIdx - 1);
  else if (e.key === "0") { view.camX = 0; view.camY = 0; view._fit(); }
  else if (e.key === "[") view.zoomAt(1 / 1.25, view.vw / 2, view.vh / 2);
  else if (e.key === "]") view.zoomAt(1.25, view.vw / 2, view.vh / 2);
  else if (e.key >= "1" && e.key <= "7") {
    const name = PRESET_ORDER[+e.key - 1];
    if (name) {
      endTour();
      sim.params = applyPreset(sim.params, name);
      sim.reset();
      view.selected = null;
      ui.syncSliders();
      ui.setActivePreset(name);
    }
  }
});

// ------------------------------------------------------------- tour state
let tour = false, tourTarget = null, tourStar = null, tourHold = 0;
let seenSeq = 0;

// ------------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = now - last;
  last = now;

  if (ui.playing && sim.time < T_END) {
    // adaptive time-slicing: run up to `steps`, but yield the frame once a
    // ~10 ms wall-clock budget is spent so the UI never saturates at ×36
    const steps = ui.SPEEDS[ui.speedIdx];
    const t0 = performance.now();
    for (let i = 0; i < steps; i++) {
      sim.step();
      if ((i & 7) === 7 && performance.now() - t0 > 10) break;
    }
  }

  // event-driven blips
  if (sim.eventSeq !== seenSeq) {
    const fresh = sim.events.slice(-Math.min(sim.eventSeq - seenSeq, sim.events.length));
    for (const ev of fresh) {
      if (ev.text.startsWith("tech civ")) snd.ping();
      else if (ev.text.includes("extinguished")) snd.thud();
      else if (ev.text.includes("mass extinction")) snd.blip();
    }
    seenSeq = sim.eventSeq;
  }

  // cinematic tour
  if (tour) {
    // Keep the caption tied to the live simulation state.  In particular, a
    // civilization can go extinct while the camera is still approaching it.
    if (tourStar !== null) {
      const s = sim.stars[tourStar];
      if (s) captionFor(s);
    }
    if (tourTarget === null) {
      if (tourHold > 0) tourHold -= 1;
      else {
        const cands = sim.civs.filter(c => c.alive);
        const s = cands.length
          ? sim.stars[cands[Math.floor(Math.random() * cands.length)].home]
          : sim.stars[Math.floor(Math.random() * sim.stars.length)];
        const fit = Math.min(view.vw, view.vh) * 0.92 / (2 * 50000);
        const dp = view.dispOf(s.idx);
        tourTarget = [dp[0], dp[1],
          Math.min(Math.max(fit * 8, view._minScale()), view._maxScale())];
        tourStar = s.idx;
        captionFor(s);
      }
    } else {
      const [tx, ty, ts] = tourTarget;
      view.camX += (tx - view.camX) * 0.04;
      view.camY += (ty - view.camY) * 0.04;
      view.scale += (ts - view.scale) * 0.04;
      view._applyCamera();
      if (Math.abs(view.camX - tx) + Math.abs(view.camY - ty) < 60) {
        tourTarget = null;
        tourHold = 150;
      }
    }
  }

  view.update(sim, now);
  updateOverlays();
  ui.update();
  // refresh the map inspector: on selection change, else ~2 Hz (ages drift)
  if (view.selected !== inspSel || ++inspTick % 30 === 0) {
    inspSel = view.selected;
    inspEl.innerHTML = view.selected === null
      ? "" : inspectorHTML(sim.stars[view.selected]);
    inspEl.className = view.selected === null ? "" : "show";
  }
}
let inspSel = null, inspTick = 0;
requestAnimationFrame(frame);

// debug handle (used by the browser-side smoke tests)
window.__fermi = { sim, view, ui, snd };