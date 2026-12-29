# Fermi Paradox Simulator

> **Where is everybody?** A galaxy-scale population model of the Drake equation,
> running live in your browser: ten billion years of star formation, life,
> empires, expansion waves and self-destruction — rendered one galaxy at a time.

The Fermi paradox is not one question but a population question: *given how
many worlds could host minds, why does the sky show no signal?* This
simulator answers it the way a population ecologist would — not by arguing
about any single civilization, but by simulating **many civilizations across a
whole galaxy** and watching what the aggregate looks like from one ordinary
sun-like star at ~8 kpc. That star is you.

**Live:** https://superxor.github.io/fermi-paradox-simulator/

![Fresh start, inclined 45°: the Milky Way before anyone is watching — central bar, truncated exponential disc, young stars tracing the two-arm density wave, and our own star at R₀ = 8.2 kpc — rotating gently under damped real orbital motion. No empires yet; the galaxy first, the paradox later.](hero.gif)

## Seven hypotheses, one galaxy each

Presets are *claims*, not difficulty levels:

1. **Baseline** — life plausible, civs rare and short-lived: the pessimistic median.
2. **Optimist** — Drake at his most generous; the arms light up with empires, and the sky *still* tends to stay quiet.
3. **Filter: Ahead** — minds common, civs die in a flash: a pure graveyard.
4. **Filter: Behind** — life ignites readily, intelligence almost never evolves.
5. **Dark Forest** — civs thrive but never expand or broadcast: everywhere, silent.
6. **Rare Earth** — abiogenesis itself is the filter: nearly barren, rim to core.
7. **Earth Analog** — our oxygenated Earth with high subsequent evolutionary rates: the question becomes *are we past the filter?*

## Gallery

Four features, one quiet galaxy: a sparse run in which life stays a handful of
worlds, every frame inclined 47°.

**Star selection + inspector** — click any star to open the map inspector; a
K-type out in the disc tells a dead civ's whole story — founding, peak, and
the great filter that ended it

![Star inspector over a quiet inclined galaxy](docs/screenshots/01-star-inspector.png)

**Our own star system** — zoom deep on the Sun and it opens as the *real*
Solar System: eight named planets in true order, the habitable-zone band,
and Earth ringed at 1 au

![The real Solar System, planets named, Earth ringed in the habitable zone](docs/screenshots/02-sol-system.png)

**A living civ overlay** — an empire's chain-link web across its claimed
stars, with the civ dossier open on its home world

![Civ overlay: empire chain links and the civ dossier panel](docs/screenshots/03-civ-overlay.png)

**Merger under tilt** — the satellite's starburst igniting at the galactic
centre, T+4.7 Gyr, inclined 47°

![Merger starburst at 47° tilt](docs/screenshots/04-merger-tilt.png)

---

## The Drake equation, as a simulation

The Drake equation estimates the number N of civilizations in the galaxy;
with an observability term, it can also estimate how many are detectable.
Every population term has a direct counterpart in the engine:

| Drake term | Meaning | In the simulator |
|---|---|---|
| R★ | star formation rate | ongoing star formation during the survey (trickle model) + initial stellar population |
| f_p × n_e | effective habitable-world yield | `f_p` knob: mean habitable worlds per star before environmental scaling, Poisson sampled and scaled by metallicity |
| f_l | life appears | `f_l` knob: abiogenesis rate on settled worlds |
| f_i | intelligence evolves | `f_i` knob: oxygenated life → minds rate |
| f_q | technology arises | `f_q` knob: minds → radio-civilisation rate |
| L | base great-filter timescale | `L` knob: sets the base hazard `1/L`, with an additional early-life hazard; it is not a fixed lifetime |

plus two terms the classical equation hides: an **expansion** term
(colony-ship speed `v_c`, colonisation success `p_col`, expansion drive
`f_c`) and an **observability** term (a civ is only *detectable* when an
emission from its leakage phase has reached the observer). That last term is
where the paradox lives: a galaxy can be full of life and still sound empty,
because light has to travel.

## What the galaxy model gets right

The stellar backdrop is not decoration; it is built from real ingredients so
that the *habitability landscape* has realistic structure:

- **Stellar Kroupa (2001) initial mass function** — a two-segment stellar
  power law (slope −1.3 for 0.08–0.5 M☉ and −2.3 for 0.5–120 M☉), with
  continuity at 0.5 M☉. Brown dwarfs below 0.08 M☉ are excluded. Stars are
  drawn star by star, so red dwarfs dominate and bright giants are rare.
- **Main-sequence lifetimes τ ∝ M^−2.5** — a rough solar-type scaling, with
  numerical clamps at the ends of the mass range. Massive stars sterilise
  their worlds early; red dwarfs outlive the survey. A civilization's
  lifespan is therefore capped by its host star.
- **Chemical evolution** — a radial metallicity gradient (≈ −0.07 dex/kpc,
  solar circle at 8 kpc) combined with a formation-time age–metallicity
  relation: old stars are metal-poor, young disc stars metal-rich, and later
  births inherit more enriched gas. Metallicity drives planet occurrence
  (∝ 10^0.7·[Fe/H], the core-accretion expectation), so planets cluster where
  the galaxy is chemically mature.
- **The Galactic Habitable Zone** (Gonzalez, Wright and co-authors) — the
  core is suppressed (supernova/GRB irradiation, stellar crowding) inside
  ~6 kpc, while the radial metallicity gradient penalizes the metal-poor
  rim. The combined habitability factor favors an annulus rather than a
  uniform field.
- **Red-dwarf penalty** — flare activity and tidal locking halve the habitability
  factor below 0.45 M☉ (the M-dwarf class), reflecting current astrobiological
  debate rather than settling it.
- **Milky Way structure** — a boxy/peanut bulge (~3 % of stars), a central
  bar (~4 kpc half-length, ~10 % of stars), and an exponential disc with a
  ~3.4 kpc scale length truncated at the visible rim (~16 kpc). The observer
  sits at the solar circle, R₀ = 8.2 kpc.
- **Arms as a density wave** — two major log-spiral arms wound at a ~17°
  pitch. Only young stars (<3 Gyr) trace them tightly; old stars sit in the
  smooth disc — which is why real spiral arms look patchy and blue rather
  than like painted swirls. Dark dust lanes hug the inner edge of each arm.
- **Differential rotation is real** — every frame, disc stars are advected
  along a flat ~220 km/s rotation curve while the bar and the arm pattern
  rotate rigidly at ~40 km/s/kpc. Material clumps therefore shear and wind
  through the arms over Gyr — the density-wave semantics made visible — and
  newborn stars flash into view where they ignite, so the star-formation
  rate (including the merger starburst) can be watched as it happens.
- **Orbital motion is damped — and toggleable** — at survey time-warp rates
  the true rotation would blur into churn, so the advection is rendered at
  **a quarter of the true angular rate**: the shear and winding still play
  out over the same Gyr, just stately. The **orbits** button beside the zoom
  controls switches real orbital motion on (damped drift) or off (frozen —
  the display clock halts in place rather than snapping stars back to their
  birth positions, so toggling never jumps the galaxy).
- **Star-formation history** — steady disc SFR, a merger-driven starburst
  around ~4.7 Gyr (the Milky Way / Andromeda encounter), then a long decline
  as the gas runs down. Newborn stars join the young, arm-tracing population.
- **Luminosity-weighted rendering** — faint M/K dwarfs are drawn dimmer so
  massive young stars dominate the picture, the way they do in real images
  of spiral galaxies.
- **Time** — initial stars have ages sampled from a disc age distribution;
  later births start at age zero with formation-time metallicity, so young
  systems with unsettled planets keep entering the pool while old ones die.

## The biology-and-filter pipeline

Each habitable world runs a state machine: **barren → life → oxygenated →
intelligence → technology**, and the great filter acts at the last step.

- **Abiogenesis needs settled worlds.** The life rate ramps in between 500 and
  1200 Myr of system age — no life on newborn systems, mirroring the Earth
  timeline (crust solidified, then life within a few hundred Myr).
- **Oxygenation is a gate.** Minds are not a coin flip from simple life: a
  living world must first oxidise its atmosphere — Earth took ~2 Gyr of
  oxygenation before intelligence appeared — modelled as a separate rate step
  between life and intelligence.
- **Mass extinctions can revoke life.** A per-world hazard resets simple or
  oxygenated life to barren, the fossil-record logic that makes complex life
  rare even when simple life is common; the reset world is requeued for
  abiogenesis.
- **The great filter is a hazard rate.** Every civ carries a base per-Myr
  death rate `1/L`, plus an early "suicide window": the hazard starts at 4×
  and decays exponentially over ~50 Myr. This encodes the hypothesis that
  civilizations are most fragile in their youth (self-destruction, runaway
  engineering, or simply arriving at technology before they survive it).
  The step uses the integrated hazard, `1 − exp(−∫λ dt)`, rather than treating
  a large rate timestep as a probability.
- **Expansion is physical.** Colony ships travel at `v_c × c` in waves from a
  rotating budget of parent colonies. Each colony's reach is `v_c × c` times
  its own time since formation, and its launch point is that colony—not the
  civilization's home star. Abandoned worlds become ruins that living
  neighbours can reclaim; dead stars take their colonies with them.
- **Detectability is retarded by light speed.** A civ broadcasts during a
  leakage window fixed at founding. The simulator records the actual emission
  intervals, clips them to the civ's lifetime, and shifts them by
  `distance/c`. Signals emitted before extinction can still arrive afterward,
  and switching off the broadcast drive does not erase emissions already in
  flight. Arrival endpoints are evaluated between 0.1 Myr state steps so a
  short signal is not missed by the timestep or by the sensitivity sweep.

## Reading the dashboard

- **SKY:** the paradox line. `empty` → `silent — N civ(s) out there` →
  `1 signal(s) detected` → `graveyard`. Most runs visit all four.
- **Observer strips:** what our sun-like observer at ~8 kpc would actually
  measure externally, in four bands — **radio** (leakage arrivals, light-time
  gated), **biosignatures** (≤30 ly, using the world state at emission time),
  **waste-heat IR** (≤100 ly, retarded by light travel), **laser** (≤3 kpc,
  using the same emission ledger). Sol's own civilization and Earth's own
  biosignature stay in the global demographics but are excluded from these
  external measurements, next to the real SETI null results, which are all
  zero. When the simulator's sky goes quiet while its stats say
  "thousands of civs", that is not a bug; that is the Fermi paradox.
- **N ≈ …:** a survival-weighted *ensemble* estimate conditional on realized
  civilization birth times. For each birth it integrates the historical
  great-filter hazard, including the early window, and removes the contribution
  after host-star death. It is not the realized **Alive** counter, which also
  conditions on the simulated extinction outcomes; nor is it a fixed 1000 Myr
  rate denominator or an assumption that `L` is a guaranteed lifetime. The
  observer-specific radio count is reported separately as **Signals / radio
  now**, so the population estimate is not confused with detectability.
- **Graphs:** alive / extinct / claimed / life-worlds curves over the survey —
  the demographic shape of the paradox (boom, filter, ruin fields).

## Cinematic & analysis tools

- **Tilted view** — an inclination slider inclines the disc up to 60°: an
  orthographic projection (screen-y compresses by cos tilt) with depth
  sorting and far-side dimming, so the galaxy reads as the inclined disc in
  telescope images instead of a painted top-down spiral.
- **Photo mode** (`p`) — letterbox bars, vignette, a light grade, all UI
  hidden, and a `save png` button that captures the WebGL canvas at full
  resolution (render + capture in one task, before the buffer is cleared).
- **Satellite merger** — around T+4.7 Gyr a companion galaxy spirals in from
  outside the disc and is absorbed; the simulation logs the merger and the
  star-formation history (a ~3× SFR burst at the encounter, then decline)
  matches it.
- **Sensitivity sweep** — pick any factor, and a worker thread re-simulates
  the galaxy five times across its range (same seed), plotting peak
  *detectable* civ count per value: a direct picture of which term of the
  Drake equation actually silences the sky.
- **Star-system view** — zoom deep past a selected star and it opens as a
  diagram: orbit rings, state-coloured planets, and the habitable-zone band
  (from L ≈ M^3.5). The observer star is us, so its diagram is the *real*
  Solar System — all eight planets in true order (radii compressed by √au so
  Neptune still fits the stage), each one named, with Earth ringed inside the
  habitable zone. Galaxy-scale overlays (territory wash, chain links, radio
  bubbles) fade out as you zoom in, so the diagram stays legible.
- **Observer "you are here"** — a pulsing ring and chip mark our star at
  R₀ = 8.2 kpc on the map, plus a scale bar in light-years that adapts to
  zoom. (No expanding light-horizon bubble: light crosses the 50 kly galaxy
  in ~50 kyr against a Myr–Gyr clock, so such a bubble would be instantly
  full — the per-civ radio bubbles already carry the light-travel story.)
- **Filter taxonomy** — a histogram of *which* filter did the killing in the
  current run: early self-destruction (suicide window), late great filter,
  or host-star death. The cause class is tagged in the simulation.

## An honest account of accuracy

**Anchored in literature:** the IMF slopes and segment break (Kroupa 2001);
τ ∝ M^−2.5 main-sequence lifetimes; the ~−0.07 dex/kpc metallicity gradient
and metallicity–planet correlation; the GHZ annulus geometry (Gonzalez+01);
red-dwarf flare/tidal penalties as a contested-but-real effect; light-travel
retardation for signals; the Earth timeline for abiogenesis settling.

**Illustrative by design:** `f_l`, `f_i`, `f_q`, `L`, `p_col` and the suicide
window are *priors, not measurements* — nobody has observed them. The
simulator's value is not predicting numbers but exposing sensitivity: which
terms actually silence the sky, and how differently seven defensible
hypotheses behave under identical galaxy physics. Treat any single run as one
Monte-Carlo realization of an unmeasured parameter space.

**Model limits:** the display uses analytic 2-D advection rather than N-body
gravitational dynamics, and the merger is a schematic star-formation event.
Interaction calculations (expansion, distances and light travel) use fixed
birth coordinates; display advection is not fed back into those calculations.
The simulation uses a 0.1 Myr state timestep. Biological and civic state
transitions remain timestep-resolved; emission intervals are clipped to those
transitions, and signal arrival endpoints are evaluated analytically between
steps so sub-step signals are retained in peak statistics. There is one
galactic chemical-evolution curve rather than per-star enrichment, star
formation is a trickle rather than a resolved Kennicutt–S law, and
"civilization" is a single point of origin per world. This is an illustrative
Monte-Carlo model, not a validated predictor of the real sky.

## Controls

| input | action |
|---|---|
| drag | pan |
| scroll / trackpad swipe | zoom at cursor |
| `+` `−`, `[` `]`, `0` | zoom in / out / fit the galaxy |
| click a star | map inspector panel (python-style): spectrum, age, planets, civ biography; planets orbit the star, state-coloured |
| zoom deep on a selected star | star-system diagram: orbits, planets, habitable zone; the observer opens as the real Solar System, planets named, Earth ringed in the HZ |
| `+` `−` `fit` buttons | on-screen zoom controls, top-right of the map |
| `orbits` button | real orbital motion on/off — shown at quarter speed; off freezes in place |
| `space` | pause / resume |
| `1`–`7` | scenario presets |
| hover a scenario | explanation card for that hypothesis (also on keyboard focus) |
| `t` | cinematic tour (camera glides between living empires) |
| `p` | photo mode: letterbox, vignette, grade, hidden UI, `save png` export |
| VIEW · tilt slider | incline the disc 0–60° — face-on to edge-on, depth-sorted |
| SENSITIVITY SWEEP | re-simulate one factor across its range in a worker thread and plot where the sky goes loud |
| `m` | mute / unmute the synth ambience |
| `r` / `n` | reset / new random seed |
| ×1 ×4 ×12 ×36 | time warp (adaptive: yields the frame rather than janking) |


