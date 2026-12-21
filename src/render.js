// PixiJS (WebGL) renderer — browser port of render.py.
// World container holds star/civ sprites in light-year coordinates; the
// camera transform (pan/zoom) is applied to that container. Screen-fixed
// elements (star dots, colony glows, ruins) rescale on zoom so they keep a
// constant on-screen size; physical elements (nebulae, territory splats,
// radio bubbles) live in world units and scale naturally.
import {
  Application, Container, Sprite, Texture, Graphics,
} from "../vendor/pixi.min.js?v=17";
import {
  GALAXY_R, C_LY_PER_MYR, radioWindow, armTheta, MERGER_T,
} from "./params.js?v=17";

const BG = 0x06060e;

// ---------------------------------------------------------------- textures
function canvasTexture(size, draw) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d"), size);
  return Texture.from(c);
}

export function dotTexture(radius, core = 0.5, alpha = 1) {
  return canvasTexture(radius * 2 + 2, (ctx, s) => {
    const c = s / 2;
    for (let i = radius + 1; i >= 1; i--) {
      const t = i / (radius + 1);
      const a = t <= core ? alpha
        : alpha * Math.pow(1 - (t - core) / (1 - core), 1.4);
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.beginPath();
      ctx.arc(c, c, i, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function glowTexture(radius) {
  return canvasTexture(radius * 2, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "rgba(255,255,255,0.85)");
    g.addColorStop(0.4, "rgba(255,255,255,0.30)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function blobTexture() {
  return canvasTexture(64, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.6, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function ringTexture() {
  return canvasTexture(64, (ctx, s) => {
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
    ctx.stroke();
  });
}

// Visual luminosity proxy: real spiral arms read because massive young stars
// outshine the disc; dim the faint M/K majority so arms and bar pop.
function starAlpha(s) {
  const lum = s.mass >= 2.5 ? 1.0
    : s.mass >= 1.04 ? 0.8
    : s.mass >= 0.8 ? 0.65 : 0.42;
  return (s.alive ? Math.min(1, 0.7 * s.bright + 0.3) : 0.35) * lum;
}

// ------------------------------------------------------------- civ colours
const civColors = new Map();
export function civColor(cid) {
  if (!civColors.has(cid)) {
    const hue = ((cid * 137.508) % 360) * 255 / 360;
    // HSV(hue, 0.6, 1) -> rgb int
    const i = Math.floor(hue / 255 * 6) % 6;
    const f = hue / 255 * 6 - Math.floor(hue / 255 * 6);
    const q = 255 * (1 - f), t = 255 * f;
    let r, g, b;
    switch (i) {
      case 0: r = 255; g = t; b = 0; break;
      case 1: r = q; g = 255; b = 0; break;
      case 2: r = 0; g = 255; b = t; break;
      case 3: r = 0; g = q; b = 255; break;
      case 4: r = t; g = 0; b = 255; break;
      default: r = 255; g = 0; b = q; break;
    }
    // desaturate toward white a bit (s=0.6, v=1)
    const w = 255 * 0.4;
    r = Math.round(r * 0.6 + w * 0.4);
    g = Math.round(g * 0.6 + w * 0.4);
    b = Math.round(b * 0.6 + w * 0.4);
    civColors.set(cid, (r << 16) | (g << 8) | b);
  }
  return civColors.get(cid);
}

// ------------------------------------------------------------------- view
export class View {
  constructor(host, sim) {
    this.sim = sim;
    this.camX = 0;
    this.camY = 0;
    this.scale = 0.008;      // px per ly
    this.selected = null;
    this.onSelect = null;
    this._pulse = 1;
    this.tilt = 0;   // radians; 0 = face-on top-down
    this._starSprites = [];
    this._colonySprites = [];
    this._ruinSprites = [];
    this._bubbles = [];
    this._links = null;
    this._build();
  }

  async init() {
    this.app = new Application();
    await this.app.init({
      background: BG,
      resizeTo: document.getElementById("stage"),
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    document.getElementById("stage").appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    // screen-space overlay layer (star-system diagram lives here)
    this._sysLayer = new Container();
    this.app.stage.addChild(this._sysLayer);
    this.vw = this.app.screen.width;
    this.vh = this.app.screen.height;
    this._fit();
    return this;
  }

  _build() {
    const sim = this.sim;
    this.world = new Container();
    this.nebulaLayer = new Container();
    this.terrLayer = new Container();
    this.starLayer = new Container();
    this.ruinLayer = new Container();
    this.colonyLayer = new Container();
    this.bubbleLayer = new Container();
    this.linkLayer = new Container();
    this.sunLayer = new Container();
    this.world.addChild(this.nebulaLayer, this.terrLayer, this.starLayer,
      this.ruinLayer, this.colonyLayer, this.bubbleLayer, this.linkLayer,
      this.sunLayer);

    // textures (screen-fixed sprites use small px radii)
    this.texDot1 = dotTexture(2, 0.5);
    this.texDot2 = dotTexture(3, 0.5);
    this.texGlow = glowTexture(16);
    this.texHalo = dotTexture(6, 0.15, 0.30);
    this.texBlob = blobTexture();
    this.texRing = ringTexture();

    // nebulae (physical size, world units)
    const rngN = (() => { // fixed seed, stable across runs
      let s = 12345 >>> 0;
      return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();
    const gauss = () => {
      let u = 0, v = 0;
      while (u === 0) u = rngN();
      while (v === 0) v = rngN();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    for (let i = 0; i < 240; i++) {
      const r = 4000 + rngN() * (GALAXY_R - 4000);
      const arm = rngN() < 0.5 ? 0 : 1;
      const theta = armTheta(r, arm) + gauss() * 0.12;
      const x = r * Math.cos(theta), y = r * Math.sin(theta);
      const rad = 900 + rngN() * 1700;
      const sp = new Sprite(this.texBlob);
      sp.anchor.set(0.5);
      sp.width = sp.height = rad * 2;
      sp.tint = rngN() < 0.5 ? 0xff6e96 : 0x6e96ff;
      sp._aBase = rngN() < 0.5 ? 0.09 : 0.07;
      this.place(sp, x, y);
      this.nebulaLayer.addChild(sp);
    }

    // "you are here": a pulsing ring on the observer star
    this._sunRing = new Sprite(this.texRing);
    this._sunRing.anchor.set(0.5);
    this._sunRing.tint = 0x60cdff;
    this._sunRing._px = 18;
    this.sunLayer.addChild(this._sunRing);

    this._buildMerger();
    this._genSeen = sim.gen;
    this._rebuildStars();
    this._applyScale();
    this._placeSun();
  }

  _placeSun() {
    const obs = this.sim.stars[this.sim.observer];
    if (obs && this._sunRing) this.place(this._sunRing, obs.x, obs.y);
  }

  worldToScreen(x, y) {
    const p = this.project(x, y);
    return [(p[0] - this.camX) * this.scale + this.vw / 2,
            this.vh / 2 - (p[1] - this.camY) * this.scale];
  }

  _rebuildStars() {
    this.starLayer.removeChildren();
    this._starSprites = [];
    for (const s of this.sim.stars) {
      const sp = new Sprite(s.mass >= 2.5 ? this.texDot2 : this.texDot1);
      sp.anchor.set(0.5);
      sp.position.set(s.x, s.y);
      sp.tint = (s.spec_color[0] << 16) | (s.spec_color[1] << 8) | s.spec_color[2];
      sp._aBase = starAlpha(s);
      sp._lastAlive = s.alive;
      sp._px = s.mass >= 2.5 ? 5 : 3;   // desired on-screen diameter
      sp.width = sp.height = sp._px / this.scale;
      this.place(sp, s.x, s.y);
      this.starLayer.addChild(sp);
      this._starSprites.push(sp);
    }
  }

  _fit() {
    this.scale = Math.min(this.vw, this.vh) * 0.92 / (2 * GALAXY_R);
    this.camX = 0; this.camY = 0;
    this._applyCamera();
  }

  _applyCamera() {
    const w = this.world;
    w.scale.set(this.scale, -this.scale);
    w.position.set(this.vw / 2 - this.camX * this.scale,
                   this.vh / 2 + this.camY * this.scale);
    this._applyScale();
  }

  // screen-fixed sprite sizes in world units
  _applyScale() {
    for (const sp of this._starSprites) {
      const w = sp._px / this.scale;
      sp.width = sp.height = w;
    }
    if (this._sunRing) {
      const w = this._sunRing._px / this.scale;
      this._sunRing.width = this._sunRing.height = w;
    }
    this._syncDynamic(true);
  }

  _syncDynamic(force, nowMs = 0) {
    const sim = this.sim;
    // a reset/reseed swaps the whole stellar population: rebuild the layer
    if (sim.gen !== this._genSeen) {
      this._genSeen = sim.gen;
      this._rebuildStars();
      this._placeSun();
    } else if (this._starSprites.length > sim.stars.length) {
      // shrink protection (e.g. reset after star formation added sprites)
      for (let i = sim.stars.length; i < this._starSprites.length; i++) {
        this.starLayer.removeChild(this._starSprites[i]);
      }
      this._starSprites.length = sim.stars.length;
    }
    // ongoing star formation: give newborn stars sprites, dim the dead
    if (this._starSprites.length < sim.stars.length) {
      for (let i = this._starSprites.length; i < sim.stars.length; i++) {
        const s = sim.stars[i];
        const sp = new Sprite(s.mass >= 2.5 ? this.texDot2 : this.texDot1);
        sp.anchor.set(0.5);
        sp.position.set(s.x, s.y);
        sp.tint = (s.spec_color[0] << 16) | (s.spec_color[1] << 8) | s.spec_color[2];
        sp._aBase = starAlpha(s);
        sp._lastAlive = s.alive;
        sp._px = s.mass >= 2.5 ? 5 : 3;
        sp.width = sp.height = sp._px / this.scale;
        this.place(sp, s.x, s.y);
        this.starLayer.addChild(sp);
        this._starSprites.push(sp);
      }
    }
    for (let i = 0; i < this._starSprites.length; i++) {
      const sp = this._starSprites[i], s = sim.stars[i];
      if (sp._lastAlive !== s.alive) {
        sp._lastAlive = s.alive;
        sp._aBase = starAlpha(s);
        this.place(sp, sp._wx, sp._wy);
      }
    }
    // colonies + ruins: rebuild sprite lists when claimed set changes,
    // throttled so high time-warp does not rebuild the layer every frame
    const due = force || nowMs - (this._lastTerr || -1e9) > 150;
    if (due && (force || this._terrSig !== this._sig())) {
      this._lastTerr = nowMs;
      this._terrSig = this._sig();
      this.colonyLayer.removeChildren();
      this.ruinLayer.removeChildren();
      this.terrLayer.removeChildren();
      this._colonySprites = [];
      this._ruinSprites = [];
      for (const s of sim.stars) {
        if (s.civ < 0) continue;
        const col = civColor(s.civ);
        if (s.ruin) {
          const sp = new Sprite(this.texDot1);
          sp.anchor.set(0.5);
          sp.tint = col;
          sp._aBase = 0.55;
          sp._px = 4;
          this.place(sp, s.x, s.y);
          this.ruinLayer.addChild(sp);
          this._ruinSprites.push(sp);
        } else if (s.colony) {
          const glow = new Sprite(this.texGlow);
          glow.anchor.set(0.5);
          glow.tint = col;
          glow._aBase = 0.55;
          glow._px = 14;
          const core = new Sprite(this.texDot1);
          core.anchor.set(0.5);
          core.tint = col;
          core._px = 4;
          const terr = new Sprite(this.texBlob);
          terr.anchor.set(0.5);
          terr.tint = col;
          terr._aBase = 0.05;
          terr.width = terr.height = 2400;  // physical splat
          this.place(glow, s.x, s.y);
          this.place(core, s.x, s.y);
          this.place(terr, s.x, s.y);
          this.terrLayer.addChild(terr);
          this.colonyLayer.addChild(glow, core);
          this._colonySprites.push([glow, core]);
        }
      }
      this._applySpritePx(this._colonySprites.flat());
      this._applySpritePx(this._ruinSprites);
    }
    // screen-fixed sizes
    for (const [glow, core] of this._colonySprites) {
      glow.width = glow.height = (glow._px * this._pulse) / this.scale;
      core.width = core.height = core._px / this.scale;
    }
    for (const sp of this._ruinSprites) {
      sp.width = sp.height = sp._px / this.scale;
    }
    // rings + chain links are cheap to redraw but not every frame
    if (nowMs - (this._lastFx || -1e9) > 150) {
      this._lastFx = nowMs;
      this._drawBubbles();
      this._drawLinks();
    }
  }

  _sig() {
    return this.sim.nClaimed + ":" + this.sim.nRuins;
  }

  _applySpritePx(list) {
    for (const sp of list) {
      if (sp._px) sp.width = sp.height = sp._px / this.scale;
    }
  }

  _drawBubbles() {
    const sim = this.sim;
    this.bubbleLayer.removeChildren();
    this._bubbles = [];
    if (sim.params.fc <= 0) return;
    const win = radioWindow(sim.params);
    for (const civ of sim.civs) {
      if (!civ.alive || civ.age > win) continue;
      const rLy = civ.age * C_LY_PER_MYR;
      if (rLy < 50) continue;
      const h = sim.stars[civ.home];
      const sp = new Sprite(this.texRing);
      sp.anchor.set(0.5);
      sp.tint = 0xbeD7ff;
      sp._aBase = 0.35;
      sp.width = sp.height = rLy * 2;
      this.place(sp, h.x, h.y);
      this.bubbleLayer.addChild(sp);
      this._bubbles.push(sp);
    }
  }

  _drawLinks() {
    this.linkLayer.removeChildren();
    this._links = null;
    if (this.selected === null) return;
    const s = this.sim.stars[this.selected];
    if (s.civ < 0) return;
    const civ = this.sim.civs[s.civ];
    if (civ.colonies.length < 2) return;
    const g = new Graphics();
    const col = civColor(s.civ);
    const lw = 1.5 / this.scale;
    const p0 = this.project(this.sim.stars[civ.colonies[0]].x,
                            this.sim.stars[civ.colonies[0]].y);
    g.moveTo(p0[0], p0[1]);
    for (let i = 1; i < civ.colonies.length; i++) {
      const p = this.project(this.sim.stars[civ.colonies[i]].x,
                             this.sim.stars[civ.colonies[i]].y);
      g.lineTo(p[0], p[1]);
    }
    g.stroke({ width: lw, color: col, alpha: 0.35 });
    this.linkLayer.addChild(g);
    this._links = g;
  }

  // selected star's planets: small state-coloured dots on slow orbits, so
  // "click a star" reveals something planetary, not just a label
  _drawPlanets() {
    if (!this._planetLayer) {
      this._planetLayer = new Container();
      this.world.addChild(this._planetLayer);
    }
    this._planetLayer.removeChildren();
    if (this.selected === null) return;
    const s = this.sim.stars[this.selected];
    if (!s) return;
    const COL = [0x8b93a6, 0x6effba, 0xffc460, 0x60cdff, 0x555a66];
    // barren, life, intel, tech, sterile
    const r0 = 26;
    s.planets.forEach((st, i) => {
      const ang = i * 2.1 + this.sim.time * 0.002;
      const r = (r0 + i * 7) / this.scale;
      const sp = new Sprite(this.texDot1);
      sp.anchor.set(0.5);
      sp.tint = COL[st] || COL[0];
      sp.width = sp.height = 6 / this.scale;
      this.place(sp, s.x + Math.cos(ang) * r, s.y + Math.sin(ang) * r);
      this._planetLayer.addChild(sp);
    });
    const ring = new Sprite(this.texRing);
    ring.anchor.set(0.5);
    ring.tint = 0x60cdff;
    ring._aBase = 0.45;
    ring.width = ring.height =
      (r0 + s.planets.length * 7 + 12) * 2 / this.scale;
    this.place(ring, s.x, s.y);
    this._planetLayer.addChild(ring);
  }

  // ------------------------------------------------- tilted projection
  // Orthographic tilt about the x-axis: screen y compresses by cos(tilt)
  // and depth = y·sin(tilt) drives sorting + far-side dimming.
  project(x, y) {
    if (!this.tilt) return [x, y, 0];
    return [x, y * Math.cos(this.tilt), y * Math.sin(this.tilt)];
  }

  _dim(depth) {
    return Math.max(0.55, 1 - 0.45 * Math.max(0, depth) / 60000);
  }

  place(sp, x, y) {
    sp._wx = x;
    sp._wy = y;
    const p = this.project(x, y);
    sp.position.set(p[0], p[1]);
    sp.zIndex = -Math.round(p[2] / 100);
    if (sp._aBase !== undefined) sp.alpha = sp._aBase * this._dim(p[2]);
  }

  reproject() {
    for (const layer of [this.nebulaLayer, this.starLayer, this.terrLayer,
                         this.ruinLayer, this.colonyLayer, this.bubbleLayer,
                         this.sunLayer]) {
      layer.sortableChildren = true;
      for (const sp of layer.children) {
        if (sp._wx !== undefined) this.place(sp, sp._wx, sp._wy);
      }
    }
    this._drawLinks();
  }

  setTilt(deg) {
    this.tilt = deg * Math.PI / 180;
    this.reproject();
  }

  // ------------------------------------------------ Andromeda-like merger
  _buildMerger() {
    this._merger = new Container();
    this.world.addChild(this._merger);
    this._mergerSprites = [];
    let s = 987654321 >>> 0;
    const rnd = () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const g = () => (rnd() + rnd() + rnd() - 1.5) * 1.6;
    for (let i = 0; i < 70; i++) {
      const sp = new Sprite(this.texBlob);
      sp.anchor.set(0.5);
      const w = (600 + rnd() * 1100) * 2;
      sp.width = sp.height = w;
      sp._w0 = w;
      sp.tint = rnd() < 0.5 ? 0xff8fa3 : 0x8fa3ff;
      sp._ox = g() * 1700;
      sp._oy = g() * 1700;
      sp._ab0 = 0.07 + rnd() * 0.05;
      this._mergerSprites.push(sp);
      this._merger.addChild(sp);
    }
    // a bright core so the satellite reads as a galaxy, not a smudge
    this._mergerCore = new Sprite(this.texGlow);
    this._mergerCore.anchor.set(0.5);
    this._mergerCore.tint = 0xffd7de;
    this._mergerCore._w0 = 2000;
    this._merger.addChild(this._mergerCore);
  }

  _mergerPath(t) {
    if (t < 2200 || t > 6800) return null;
    const u = Math.min(1, Math.max(0, (t - 2200) / (MERGER_T - 2200)));
    const rad = 95000 * Math.pow(1 - u, 1.7);
    const ang = 0.9 + u * 1.9;
    return [rad * Math.cos(ang), rad * Math.sin(ang)];
  }

  _updateMerger(time) {
    const p = this._mergerPath(time);
    if (!p) { this._merger.visible = false; return; }
    this._merger.visible = true;
    const fade = time < MERGER_T ? 1
      : Math.max(0, 1 - (time - MERGER_T) / 1200);
    const grow = 1 + 0.6 * Math.max(0, time - MERGER_T) / 1200;
    for (const sp of this._mergerSprites) {
      sp._aBase = sp._ab0 * fade;
      sp.width = sp.height = sp._w0 * grow;
      this.place(sp, p[0] + sp._ox, p[1] + sp._oy);
    }
    const core = this._mergerCore;
    core.alpha = 0.55 * fade;
    core.width = core.height = core._w0 * (1 + 0.5 * Math.max(0, time - MERGER_T) / 1200);
    this.place(core, p[0], p[1]);
  }

  // ---------------------------------------------------------------- update
  update(sim, timeMs) {
    // Pixi's resizeTo proved unreliable across CSS-driven stage resizes;
    // sync the renderer to the host element explicitly
    const host = this.app.canvas.parentElement;
    const vw = host.clientWidth, vh = host.clientHeight;
    if (vw !== this.vw || vh !== this.vh) {
      this.app.renderer.resize(vw, vh);
      this.vw = vw;
      this.vh = vh;
      this._applyCamera();   // keep the view centred across resizes
    }
    this._pulse = 1 + 0.25 * Math.sin(timeMs * 0.004);
    this._syncDynamic(false, timeMs);
    if (this._sunRing) {
      this._sunRing.alpha = 0.55 + 0.3 * Math.sin(timeMs * 0.004);
    }
    // galaxy-scale overlays fade out as you zoom into a system, so the
    // territory wash / chain links / bubbles never swamp the diagram
    const gf = Math.min(1, Math.max(0, (0.12 - this.scale) / 0.09));
    this.terrLayer.alpha = gf;
    this.linkLayer.alpha = gf;
    this.bubbleLayer.alpha = gf;
    this._updateMerger(sim.time);
    this._drawPlanets();
    this._updateSystem(sim);
  }

  // ------------------------------------------------- star-system diagram
  // Past a zoom threshold, a selected star opens as a screen-space system
  // diagram: orbit rings, state-coloured planets, habitable-zone band, and
  // (for the observer star) Earth's orbit marked.
  _updateSystem(sim) {
    const L = this._sysLayer;
    if (!L) return;
    L.removeChildren();
    this._earthPos = null;
    if (this.selected === null || this.scale < 0.05) return;
    const s = sim.stars[this.selected];
    if (!s) return;
    const [cx, cy] = this.worldToScreen(s.x, s.y);
    const AU = 26;  // px per AU in the diagram
    const g = new Graphics();
    // habitable zone band (conservative-to-wide, from L ~ M^3.5)
    const rHz = Math.pow(s.mass, 1.75);
    const rN = 0.95 * rHz * AU, rW = 1.37 * rHz * AU;
    g.circle(cx, cy, (rN + rW) / 2).stroke({
      width: Math.max(2, rW - rN), color: 0x6effba, alpha: 0.10,
    });
    // Earth: on the observer star, the first world that actually hosts
    // life-and-up gets the white ring + label (recomputed every frame —
    // the layer is rebuilt each frame, so one-shot flags would vanish)
    const earthI = this.selected === sim.observer
      ? s.planets.findIndex(st => st === 1 || st === 2 || st === 3)
      : -1;
    s.planets.forEach((st, i) => {
      const R = 34 + i * 26;
      g.circle(cx, cy, R).stroke({ width: 1, color: 0xffffff, alpha: 0.22 });
      const ang = i * 2.1 + sim.time * 0.002;
      const px = cx + Math.cos(ang) * R, py = cy - Math.sin(ang) * R;
      const dot = new Sprite(this.texDot1);
      dot.anchor.set(0.5);
      dot.tint = [0x8b93a6, 0x6effba, 0xffc460, 0x60cdff, 0x555a66][st] || 0x8b93a6;
      dot.width = dot.height = 7;
      dot.position.set(px, py);
      L.addChild(dot);
      if (i === earthI) {
        const ring = new Sprite(this.texRing);
        ring.anchor.set(0.5);
        ring.tint = 0xffffff;
        ring.alpha = 0.9;
        ring.width = ring.height = 14;
        ring.position.set(px, py);
        L.addChild(ring);
        this._earthPos = [px, py];   // DOM label tracks this dot
      }
    });
    const core = new Sprite(this.texGlow);
    core.anchor.set(0.5);
    core.tint = (s.spec_color[0] << 16) | (s.spec_color[1] << 8) | s.spec_color[2];
    core.width = core.height = 18;
    core.alpha = 0.9;
    core.position.set(cx, cy);
    L.addChild(g);
    L.addChild(core);
    if (this.sim.time >= 10000) { /* survey complete banner handled in HUD */ }
  }

  // ----------------------------------------------------------------- input
  screenToWorld(sx, sy) {
    return [(sx - this.vw / 2) / this.scale + this.camX,
            this.camY - (sy - this.vh / 2) / this.scale];
  }

  zoomAt(factor, sx, sy) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    const ns = Math.min(Math.max(this.scale * factor, this._minScale()), this._maxScale());
    if (ns === this.scale) return;
    this.scale = ns;
    this.camX = wx - (sx - this.vw / 2) / this.scale;
    this.camY = wy + (sy - this.vh / 2) / this.scale;
    this._applyCamera();
  }

  _minScale() { return Math.min(this.vw, this.vh) * 0.92 / (2 * GALAXY_R) * 0.6; }
  _maxScale() { return 1.2; }

  pan(dxPx, dyPx) {
    this.camX -= dxPx / this.scale;
    this.camY += dyPx / this.scale;
    this._applyCamera();
  }

  pick(sx, sy) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    let best = null, bd = 22 / this.scale;
    for (const s of this.sim.stars) {
      const d = Math.hypot(s.x - wx, s.y - wy);
      if (d < bd) { bd = d; best = s.idx; }
    }
    return best;
  }

  tourStep() {
    // handled by main loop using camX/camY/zoomAt
  }
}