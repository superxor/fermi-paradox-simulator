// Sensitivity sweep: re-simulate the galaxy with one factor varied across
// its range, off the main thread. Reports peak detectable-civ count per
// value — the shape of "which knob silences the sky".
import { Simulation } from "./sim.js?v=13";
import { T_END, DT } from "./params.js?v=13";

self.onmessage = (e) => {
  const { knob, values, base, seed } = e.data;
  const out = [];
  for (const v of values) {
    const params = { ...base, [knob]: v, seed: seed ?? 1 };
    const sim = new Simulation(params);
    let maxDet = 0;
    const steps = Math.ceil(T_END / DT);
    for (let i = 0; i < steps; i++) {
      sim.step();
      if ((i & 255) === 0) {
        const d = sim.detectableCount();
        if (d > maxDet) maxDet = d;
      }
    }
    const fin = sim.detectableCount();
    if (fin > maxDet) maxDet = fin;
    const row = {
      v,
      maxDet,
      alive: sim.aliveCount(),
      dead: sim.nDead,
      emerged: sim.nEmerged,
      claimed: sim.nClaimed,
      life: sim.nLife,
    };
    out.push(row);
    self.postMessage({
      type: "progress", knob, done: out.length, total: values.length, row,
    });
  }
  self.postMessage({ type: "done", knob, results: out });
};
