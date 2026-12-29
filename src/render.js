// PixiJS (WebGL) renderer — browser port of render.py.
// World container holds star/civ sprites in light-year coordinates; the
// camera transform (pan/zoom) is applied to that container. Screen-fixed
// elements (star dots, colony glows, ruins) rescale on zoom so they keep a
// constant on-screen size; physical elements (nebulae, territory splats,
// radio bubbles) live in world units and scale naturally.
import {
  Application, Container, Sprite, Texture, Graphics, Text,
} from "../vendor/pixi.min.js?v=25";
import {
  GALAXY_R, C_LY_PER_MYR, armTheta, MERGER_T, OMEGA_P, ARM_TAN, ARM_R0_LY,
  ORBIT_DAMP,
} from "./params.js?v=25";

const BG = 0x06060e;

// The observer star stands in for the Sun, so when it is selected the system
// diagram draws the *real* Solar System: eight worlds in true order, Earth
// inside the habitable zone, each one named. [name, semi-major axis (AU),
// muted tint, dot radius (px), inspector note]. Orbital radii are compressed
// by sqrt(au) so Neptune still fits the stage while the ordering stays true.
export const SOLAR_SYSTEM = [
  ["Mercury", 0.39, 0x9c8e80, 3.5, "barren, airless"],
  ["Venus", 0.72, 0xd8c08a, 5.5, "barren, runaway greenhouse"],
  ["Earth", 1.00, 0x6aa9d8, 5.5, "oxygenated · home"],
  ["Mars", 1.52, 0xc46a45, 4.5, "barren, cold desert"],
  ["Jupiter", 5.20, 0xcbb98f, 11, "gas giant"],
  ["Saturn", 9.58, 0xdcc98a, 9, "gas giant with rings"],
  ["Uranus", 19.20, 0xa8d4d6, 7, "ice giant"],
  ["Neptune", 30.05, 0x6a8ac8, 7, "ice giant"],
];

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

// Analytic galactic advection (render-side, costs the sim nothing):
// T is the *display clock* — it advances at ORBIT_DAMP × sim time while
// orbital motion is on and freezes when the toggle is off, so flipping the
// toggle never snaps the galaxy. Disc stars orbit at Ω(R) from their
// display birth time (dispB), joining the arm pattern where the pattern
// stood when they ignited, then drifting through it at Ω(R) − Ωp
// (density-wave semantics). Bar/bulge stars ride the rigid pattern frame.
// Positions here are display-only; sim bookkeeping keeps birth radii/angles.
function displaced(s, T) {
  if (s.frame) {
    // Bar/bulge coordinates are pattern-frame coordinates at display epoch
    // zero.  Using the global pattern angle also places late-born stars on
    // the pattern where they ignite, rather than leaving them behind it.
    const a = OMEGA_P * T;
    const ca = Math.cos(a), sa = Math.sin(a);
    return [s.x * ca - s.y * sa, s.x * sa + s.y * ca];
  }
  // theta0 is the birth angle in the arm/pattern frame.  The pattern offset
  // places a newborn on the arm where it ignited; afterwards the star shears
  // through the pattern at Omega(R) - Omega_p.
  const th = s.theta0 + s.omega * (T - s.dispB) + OMEGA_P * s.dispB;
  return [s.r * Math.cos(th), s.r * Math.sin(th)];
}

// ------------------------------------------------------------- civ colours
const civColors = new Map();
export function civColor(cid) {
  if (!civColors.has(cid)) {
    const hue = ((cid * 137.508) % 360) * 255 / 360;
    // saturated hue (HSV s=1, v=1) -> rgb int, then washed below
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
    // muted palette: wash the hue toward a soft off-white (60%) so empire
    // colours read as elegant pastels rather than a neon rainbow
    const w = 245 * 0.6;
    r = Math.round(r * 0.4 + w * 0.6);
    g = Math.round(g * 0.4 + w * 0.6);
    b = Math.round(b * 0.4 + w * 0.6);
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
    // real orbital motion: on = damped advection, off = display clock frozen
    this.orbitsOn = true;
    this._advT = 0;      // display clock (advects at ORBIT_DAMP × sim time)
    this._advSimT = 0;   // sim time the display clock last caught up to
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
    this.dustLayer = new Container();
    this.world.addChild(this.nebulaLayer, this.terrLayer, this.starLayer,
      this.dustLayer, this.ruinLayer, this.colonyLayer, this.bubbleLayer,
      this.linkLayer, this.sunLayer);
    this._nebulaSprites = [];
    this._dustSprites = [];
    this._terrSprites = [];

    // textures (screen-fixed sprites use small px radii)
    this.texDot1 = dotTexture(2, 0.5);
    this.texDot2 = dotTexture(3, 0.5);
    this.texGlow = glowTexture(16);
    this.texHalo = dotTexture(6, 0.15, 0.30);
    this.texBlob = blobTexture();
    this.texRing = ringTexture();

    // birth-sparkle pool (one-shot flashes where new stars ignite)
    this._sparks = [];
    for (let i = 0; i < 48; i++) {
      const sp = new Sprite(this.texGlow);
      sp.anchor.set(0.5);
      sp.tint = 0xbfe8ff;
      sp.blendMode = "add";
      sp._px = 12;
      sp.visible = false;
      this.sunLayer.addChild(sp);
      this._sparks.push(sp);
    }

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
      // Match the stellar disc: inside the arm detachment radius, use a smooth
      // angular distribution rather than armTheta's clamped inner sentinel.
      const theta = r < ARM_R0_LY
        ? rngN() * 2 * Math.PI
        : armTheta(r, arm) + gauss() * 0.12;
      const x = r * Math.cos(theta), y = r * Math.sin(theta);
      const rad = 900 + rngN() * 1700;
      const sp = new Sprite(this.texBlob);
      sp.anchor.set(0.5);
      sp.width = sp.height = rad * 2;
      const pink = rngN() < 0.5;
      // muted HII / dust tints (dusty rose + slate) instead of neon pink/blue
      sp.tint = pink ? 0xc38496 : 0x8496c5;
      if (pink) sp.blendMode = "add";   // HII knots glow; blue dust does not
      sp._aBase = pink ? 0.08 : 0.06;
      sp._nr = r;
      sp._nth = theta;
      this.place(sp, x, y);
      this.nebulaLayer.addChild(sp);
      this._nebulaSprites.push(sp);
    }
    // dust lanes: dark, elongated splats hugging the inner arm edge.
    // confined to r > ARM_R0 — inside the arm detach radius armTheta()
    // clamps to a constant angle, which would stack the dust into spokes
    for (let i = 0; i < 170; i++) {
      const r = 12600 + rngN() * 11400;
      const arm = rngN() < 0.5 ? 0 : 1;
      const theta = armTheta(r, arm) - 0.07 + rngN() * 0.05;
      const sp = new Sprite(this.texBlob);
      sp.anchor.set(0.5);
      sp.width = 1900 + rngN() * 1700;
      sp.height = sp.width * 0.42;
      // align the long axis with the local log-spiral tangent so the splats
      // read as a lane hugging the arm, not a row of horizontal smudges
      const m = ARM_TAN;
      // For r = r0 exp(theta * tan(p)), the tangent is theta + atan2(1, tan(p)).
      sp._tangent = Math.atan2(1, m);
      sp.rotation = theta + sp._tangent;
      sp.tint = 0x4a4a58;
      sp.alpha = 0.55;
      sp.blendMode = "multiply";
      sp._nr = r;
      sp._nth = theta;
      this.place(sp, r * Math.cos(theta), r * Math.sin(theta));
      this.dustLayer.addChild(sp);
      this._dustSprites.push(sp);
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
    if (obs && this._sunRing) {
      const p = displaced(obs, this._advT);
      this.place(this._sunRing, p[0], p[1]);
    }
  }

  // display position of a star under analytic advection (for overlays/picking)
  dispOf(idx) {
    const s = this.sim.stars[idx];
    return s ? displaced(s, this._advT) : [0, 0];
  }

  worldToScreen(x, y) {
    const p = this.project(x, y);
    return [(p[0] - this.camX) * this.scale + this.vw / 2,
            this.vh / 2 - (p[1] - this.camY) * this.scale];
  }

  _makeStarSprite(s, i) {
    const sp = new Sprite(s.mass >= 2.5 ? this.texDot2 : this.texDot1);
    sp.anchor.set(0.5);
    sp.tint = (s.spec_color[0] << 16) | (s.spec_color[1] << 8) | s.spec_color[2];
    sp._aBase = starAlpha(s);
    sp._lastAlive = s.alive;
    sp._star = i;
    sp._px = s.mass >= 2.5 ? 5 : 3;   // desired on-screen diameter
    sp.width = sp.height = sp._px / this.scale;
    // bloom halo on the massive young stars that light the arms
    if (s.mass >= 8) {
      const h = new Sprite(this.texGlow);
      h.anchor.set(0.5);
      h.tint = sp.tint;
      h.alpha = 0.16;
      h.blendMode = "add";
      h._px = sp._px * 6;
      h.width = h.height = h._px / this.scale;
      this.starLayer.addChild(h);
      sp._halo = h;
    }
    this.starLayer.addChild(sp);
    this._starSprites.push(sp);
    return sp;
  }

  _rebuildStars() {
    this.starLayer.removeChildren();
    this._starSprites = [];
    this.sim.stars.forEach((s, i) => this._makeStarSprite(s, i));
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
      if (sp._halo) {
        sp._halo.width = sp._halo.height = sp._halo._px / this.scale;
      }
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
    // and rewind the display clock with it
    if (sim.gen !== this._genSeen) {
      this._genSeen = sim.gen;
      this._advT = 0;
      this._advSimT = sim.time;
      this._rebuildStars();
      // A reset replaces the stellar population.  Old flashes must not remain
      // visible, and the new initial population must not sparkle as newborns.
      for (const sp of this._sparks) sp.visible = false;
      this._sparkSeen = sim.stars.length;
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
        s.dispB = this._advT;   // joins the pattern where it stands now
        const sp = this._makeStarSprite(s, i);
        sp.position.set(s.x, s.y);
        if (sp._halo) sp._halo.position.set(s.x, s.y);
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
      this._terrSprites = [];
      for (const s of sim.stars) {
        if (s.civ < 0) continue;
        const col = civColor(s.civ);
        if (s.ruin) {
          const sp = new Sprite(this.texDot1);
          sp.anchor.set(0.5);
          sp.tint = col;
          sp._aBase = 0.55;
          sp._px = 4;
          sp._star = s.idx;
          this.place(sp, s.x, s.y);
          this.ruinLayer.addChild(sp);
          this._ruinSprites.push(sp);
        } else if (s.colony) {
          const glow = new Sprite(this.texGlow);
          glow.anchor.set(0.5);
          glow.tint = col;
          glow._aBase = 0.55;
          glow._px = 14;
          glow._star = s.idx;
          const core = new Sprite(this.texDot1);
          core.anchor.set(0.5);
          core.tint = col;
          core._px = 4;
          core._star = s.idx;
          const terr = new Sprite(this.texBlob);
          terr.anchor.set(0.5);
          terr.tint = col;
          terr._aBase = 0.05;
          terr._star = s.idx;
          terr.width = terr.height = 2400;  // physical splat
          this.place(glow, s.x, s.y);
          this.place(core, s.x, s.y);
          this.place(terr, s.x, s.y);
          this.terrLayer.addChild(terr);
          this._terrSprites.push(terr);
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
    // Ownership transitions can preserve claimed + ruins (colony -> ruin or
    // ruin -> colony), so the revision—not just the two counters—is required.
    // Include the generation so a reset cannot reuse stale territory sprites.
    return `${this.sim.gen}:${this.sim.territoryRev}`;
  }

  // ------------------------------------------------------- analytic advection
  // Display-only pass: every frame, re-place stars, gas tracers and colony
  // furniture at their advected positions. The sim keeps birth coordinates;
  // only what the camera sees moves.
  _advect(t, nowMs) {
    const sim = this.sim;
    const dt = this._lastAdv === undefined
      ? 0 : Math.min(0.1, (nowMs - this._lastAdv) / 1000);
    this._lastAdv = nowMs;
    // advance the display clock: damped real orbital motion while the
    // toggle is on; frozen (positions hold) while it is off
    if (this.orbitsOn) this._advT += (t - this._advSimT) * ORBIT_DAMP;
    this._advSimT = t;
    const T = this._advT;

    // stars ride the rotation curve; bar/bulge ride the pattern frame
    for (let i = 0; i < this._starSprites.length; i++) {
      const sp = this._starSprites[i], s = sim.stars[i];
      if (!s) continue;
      if (sp._lastAlive !== s.alive) {
        sp._lastAlive = s.alive;
        sp._aBase = starAlpha(s);
      }
      const p = displaced(s, T);
      this.place(sp, p[0], p[1]);
      if (sp._halo) this.place(sp._halo, p[0], p[1]);
    }
    // HII knots and dust lanes trace the gas: they ride the rotating
    // density-wave pattern rigidly (that is what keeps the arms from
    // winding up — stars shear past them instead)
    const pa = OMEGA_P * T;
    for (const arr of [this._nebulaSprites, this._dustSprites]) {
      for (const sp of arr) {
        const th = sp._nth + pa;
        if (sp._tangent !== undefined) sp.rotation = th + sp._tangent;
        this.place(sp, sp._nr * Math.cos(th), sp._nr * Math.sin(th));
      }
    }
    // territory wash, ruins and colony glows follow their home star
    const follow = (sp) => {
      const s = sim.stars[sp._star];
      if (!s) return;
      const p = displaced(s, T);
      this.place(sp, p[0], p[1]);
    };
    for (const sp of this._terrSprites) follow(sp);
    for (const sp of this._ruinSprites) follow(sp);
    for (const [glow, core] of this._colonySprites) {
      const s = sim.stars[glow._star];
      if (!s) continue;
      const p = displaced(s, T);
      this.place(glow, p[0], p[1]);
      this.place(core, p[0], p[1]);
    }
    this._placeSun();
    this._sparkles(sim, T, dt);
  }

  // birth sparkles: each newly formed star flashes where it ignited, so the
  // SFR curve becomes visible — a calm trickle normally, a spark storm in the
  // merger starburst
  _sparkles(sim, t, dt) {
    const n = sim.stars.length;
    if (this._sparkSeen === undefined) this._sparkSeen = n;
    if (n > this._sparkSeen) {
      for (let i = this._sparkSeen; i < n; i++) {
        const q = this._sparks.find(sp => !sp.visible);
        if (!q) break;
        const s = sim.stars[i];
        const p = displaced(s, t);
        q._age = 0;
        q.visible = true;
        q._px = 8 + Math.random() * 10;
        q.x = p[0]; q.y = p[1];
        q.alpha = 0.7;
      }
      this._sparkSeen = n;
    } else if (n < this._sparkSeen) {
      this._sparkSeen = n;   // reset / reseed
    }
    for (const sp of this._sparks) {
      if (!sp.visible) continue;
      sp._age += dt;
      const f = sp._age / 0.9;
      if (f >= 1) { sp.visible = false; continue; }
      sp.alpha = 0.7 * (1 - f);
      sp.width = sp.height = (sp._px * (0.6 + 1.8 * f)) / this.scale;
      this.place(sp, sp.x, sp.y);
    }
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
    const now = sim.time;
    const addRing = (h, radius, alpha) => {
      if (radius < 50 || radius > GALAXY_R * 1.5) return;
      const hp = displaced(h, this._advT);
      const sp = new Sprite(this.texRing);
      sp.anchor.set(0.5);
      sp.tint = 0xbed7ff;
      sp._aBase = alpha;
      sp.width = sp.height = radius * 2;
      this.place(sp, hp[0], hp[1]);
      this.bubbleLayer.addChild(sp);
      this._bubbles.push(sp);
    };
    for (const civ of sim.civs) {
      const h = sim.stars[civ.home];
      if (!h || !Array.isArray(civ.emissions)) continue;
      // An emission interval becomes a shell: its leading edge keeps expanding
      // after extinction, and its trailing edge marks the end of broadcast.
      // This is deliberately driven by the same ledger as detectableCount().
      for (const [start, end] of civ.emissions) {
        if (now < start) continue;
        addRing(h, (now - start) * C_LY_PER_MYR, 0.28);
        if (now > end) {
          addRing(h, (now - end) * C_LY_PER_MYR, 0.16);
        }
      }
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
    const dp = (st) => displaced(this.sim.stars[st], this._advT);
    let q = dp(civ.colonies[0]);
    const p0 = this.project(q[0], q[1]);
    g.moveTo(p0[0], p0[1]);
    for (let i = 1; i < civ.colonies.length; i++) {
      q = dp(civ.colonies[i]);
      const p = this.project(q[0], q[1]);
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
    const COL = [0x8b93a6, 0x6effba, 0x4fd6a0, 0xffc460, 0x60cdff, 0x555a66];
    // barren, life, oxygenated, intel, tech, sterile
    const r0 = 26;
    const sp0 = displaced(s, this._advT);
    s.planets.forEach((st, i) => {
      const ang = i * 2.1 + this.sim.time * 0.002;
      const r = (r0 + i * 7) / this.scale;
      const sp = new Sprite(this.texDot1);
      sp.anchor.set(0.5);
      sp.tint = COL[st] || COL[0];
      sp.width = sp.height = 6 / this.scale;
      this.place(sp, sp0[0] + Math.cos(ang) * r, sp0[1] + Math.sin(ang) * r);
      this._planetLayer.addChild(sp);
    });
    const ring = new Sprite(this.texRing);
    ring.anchor.set(0.5);
    ring.tint = 0x60cdff;
    ring._aBase = 0.45;
    ring.width = ring.height =
      (r0 + s.planets.length * 7 + 12) * 2 / this.scale;
    this.place(ring, sp0[0], sp0[1]);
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
                         this.dustLayer, this.ruinLayer, this.colonyLayer,
                         this.bubbleLayer, this.sunLayer]) {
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
      // muted satellite tints (dusty rose + slate) to match the nebula palette
      sp.tint = rnd() < 0.5 ? 0xc38496 : 0x8496c5;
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
    this._advect(sim.time, timeMs);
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
  // diagram. Ordinary stars get the generic view — orbit rings with
  // state-coloured planets and a mass-derived habitable-zone band. The
  // observer star is us, so it instead draws the real Solar System (see
  // _drawSolarSystem): eight named worlds in true order, Earth in the HZ.
  _updateSystem(sim) {
    const L = this._sysLayer;
    if (!L) return;
    L.removeChildren();
    if (this.selected === null || this.scale < 0.05) return;
    const s = sim.stars[this.selected];
    if (!s) return;
    const sp0 = displaced(s, this._advT);
    const [cx, cy] = this.worldToScreen(sp0[0], sp0[1]);
    if (this.selected === sim.observer) {
      this._drawSolarSystem(sim, L, cx, cy, s);
      return;
    }
    const AU = 26;  // px per AU in the diagram
    const g = new Graphics();
    // habitable zone band (conservative-to-wide, from L ~ M^3.5)
    const rHz = Math.pow(s.mass, 1.75);
    const rN = 0.95 * rHz * AU, rW = 1.37 * rHz * AU;
    g.circle(cx, cy, (rN + rW) / 2).stroke({
      width: Math.max(2, rW - rN), color: 0x6effba, alpha: 0.10,
    });
    s.planets.forEach((st, i) => {
      const R = 34 + i * 26;
      g.circle(cx, cy, R).stroke({ width: 1, color: 0xffffff, alpha: 0.22 });
      const ang = i * 2.1 + sim.time * 0.002;
      const px = cx + Math.cos(ang) * R, py = cy - Math.sin(ang) * R;
      const dot = new Sprite(this.texDot1);
      dot.anchor.set(0.5);
      dot.tint = [0x8b93a6, 0x6effba, 0x4fd6a0, 0xffc460, 0x60cdff,
        0x555a66][st] || 0x8b93a6;
      dot.width = dot.height = 7;
      dot.position.set(px, py);
      L.addChild(dot);
    });
    L.addChild(g);
    this._drawStarCore(L, cx, cy, s);
  }

  // The observer's diagram is the real Solar System. Orbit radii are
  // compressed by sqrt(au) so all eight worlds fit the stage while keeping
  // their true order; Earth (1 au) lands inside the Sun's habitable-zone
  // band, and every planet carries its name.
  _drawSolarSystem(sim, L, cx, cy, s) {
    const g = new Graphics();
    const maxR = Math.min(this.vw, this.vh) / 2 - 70;
    const k = maxR / Math.sqrt(SOLAR_SYSTEM[SOLAR_SYSTEM.length - 1][1]);
    const rad = au => k * Math.sqrt(au);
    // Sun's habitable zone (0.95–1.37 au), same conservative-to-wide band
    const rN = rad(0.95), rW = rad(1.37);
    g.circle(cx, cy, (rN + rW) / 2).stroke({
      width: Math.max(2, rW - rN), color: 0x6effba, alpha: 0.12,
    });
    SOLAR_SYSTEM.forEach(([name, au, col, size], i) => {
      const R = rad(au);
      g.circle(cx, cy, R).stroke({ width: 1, color: 0xffffff, alpha: 0.20 });
      const ang = i * 2.1 + sim.time * 0.002;
      const px = cx + Math.cos(ang) * R, py = cy - Math.sin(ang) * R;
      const dot = new Sprite(this.texDot1);
      dot.anchor.set(0.5);
      dot.tint = col;
      dot.width = dot.height = size * 2;
      dot.position.set(px, py);
      L.addChild(dot);
      if (name === "Earth") {
        const ring = new Sprite(this.texRing);
        ring.anchor.set(0.5);
        ring.tint = 0xffffff;
        ring.alpha = 0.9;
        ring.width = ring.height = size * 2 + 9;
        ring.position.set(px, py);
        L.addChild(ring);
      }
      // name label pushed radially outward so neighbouring orbits stay clear
      const ox = Math.cos(ang), oy = -Math.sin(ang);
      const lab = new Text({
        text: name,
        style: {
          fontSize: 11,
          fill: name === "Earth" ? 0xbfe3ff : 0xc7cede,
          fontFamily: "Menlo, Monaco, monospace",
        },
      });
      lab.anchor.set(ox >= 0 ? 0 : 1, 0.5);
      lab.position.set(px + ox * (size + 8), py + oy * (size + 8));
      L.addChild(lab);
    });
    L.addChild(g);
    this._drawStarCore(L, cx, cy, s);
  }

  _drawStarCore(L, cx, cy, s) {
    const core = new Sprite(this.texGlow);
    core.anchor.set(0.5);
    core.tint = (s.spec_color[0] << 16) | (s.spec_color[1] << 8) | s.spec_color[2];
    core.width = core.height = 18;
    core.alpha = 0.9;
    core.position.set(cx, cy);
    L.addChild(core);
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
    const t = this._advT;
    for (const s of this.sim.stars) {
      const p = displaced(s, t);
      const d = Math.hypot(p[0] - wx, p[1] - wy);
      if (d < bd) { bd = d; best = s.idx; }
    }
    return best;
  }

  tourStep() {
    // handled by main loop using camX/camY/zoomAt
  }
}