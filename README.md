# Fermi Paradox Simulator

A browser-based galaxy simulator for exploring a simple question: if life and
intelligence are common, why don't we see them?

It follows star formation, life, civilizations, expansion, and extinction for
10 billion years. The view is from an ordinary Sun-like star about 8 kpc from
the galactic centre—our star, Sol.

**Live:** https://superxor.github.io/fermi-paradox-simulator/

![A quiet galaxy at 47°, with its bar, disc, spiral arms, and Sol at 8.2 kpc.](hero.gif)

## Scenarios

Each preset is a different assumption, not a difficulty setting.

1. **Baseline** — a cautious starting point: life is plausible, but civilizations are rare and short-lived.
2. **Optimist** — generous Drake parameters; a useful test of whether a busy galaxy still looks quiet.
3. **Filter: Ahead** — intelligence is common, but civilizations die quickly.
4. **Filter: Behind** — life appears easily, but intelligence rarely follows.
5. **Dark Forest** — civilizations survive but neither expand nor broadcast.
6. **Rare Earth** — abiogenesis is the bottleneck, with few life-bearing worlds.
7. **Earth Analog** — starts with oxygenated Earth and faster subsequent evolution; the question is whether we get past the filter.

## Gallery

A few views from the simulator, all tilted 47°.

**Star inspector.** Click any star to see its planets and civilization history.
A dead civilization's founding, peak, and extinction are all in the panel.

![Star inspector over an inclined galaxy](docs/screenshots/01-star-inspector.png)

**Sol.** Zoom in on the Sun to see the real Solar System: eight named planets
in order, a habitable-zone band, and Earth ringed at 1 au.

![The real Solar System with Earth in the habitable zone](docs/screenshots/02-sol-system.png)

**Civilization overlay.** See an empire's chain-link web across its claimed
stars, with its dossier open on the home world.

![Civilization overlay and dossier](docs/screenshots/03-civ-overlay.png)

**Merger.** Watch the satellite galaxy's starburst at the galactic centre at
T+4.7 Gyr.

![Merger starburst at 47° tilt](docs/screenshots/04-merger-tilt.png)

---

## Drake equation

The simulator uses Drake-style terms to track the galaxy's population. The
main terms have direct counterparts in the engine:

| Drake term | Meaning | In the simulator |
|---|---|---|
| R★ | star formation rate | the initial stellar population plus a simple ongoing star-formation rate |
| f_p × n_e | effective habitable-world yield | `f_p`: mean habitable worlds per star before environmental scaling, Poisson sampled and scaled by metallicity |
| f_l | life appears | `f_l`: abiogenesis rate on settled worlds |
| f_i | intelligence evolves | `f_i`: oxygenated life → minds rate |
| f_q | technology arises | `f_q`: minds → radio-civilization rate |
| L | base great-filter timescale | `L`: sets the base hazard `1/L`, with an additional early-life hazard; it is not a fixed lifetime |

Two additional ingredients matter just as much: **expansion** (colony-ship
speed `v_c`, colonization success `p_col`, and expansion drive `f_c`) and
**observability**. A civilization counts as detectable only when an emission
from its leakage phase has had time to reach the observer.

## Galaxy Model

The galaxy is a simplified Milky Way, built from published anchors and explicit
approximations.

- **Stars:** A two-segment Kroupa (2001) initial mass function, with slopes
  −1.3 for 0.08–0.5 M☉ and −2.3 for 0.5–120 M☉, continuous at 0.5 M☉.
  Brown dwarfs below 0.08 M☉ are excluded. Red dwarfs dominate; bright giants
  are rare.
- **Lifetimes:** Main-sequence lifetimes scale roughly as τ ∝ M^−2.5, with
  numerical clamps at the ends of the mass range. Massive stars sterilize
  their worlds early, red dwarfs outlive the survey, and a civilization's
  lifespan is capped by its host star.
- **Chemistry:** A radial metallicity gradient of about −0.07 dex/kpc,
  centered on the solar circle at 8 kpc, is combined with a formation-time
  age–metallicity relation. Older stars tend to be metal-poor and later births
  inherit more enriched gas. Metallicity also scales planet occurrence
  (∝ 10^0.7·[Fe/H]), so planets are more common in chemically mature regions.
- **Habitable zone:** A simplified, GHZ-inspired radial factor suppresses the
  core inside about 6 kpc and reaches full habitability near the solar circle.
  The metallicity gradient separately penalizes the metal-poor rim, producing
  an annulus rather than a uniform field.
- **Red dwarfs:** A flat 0.5 habitability multiplier applies below 0.45 M☉.
  This is inspired by flare-activity and tidal-locking concerns, but it is a
  contested prior, not a resolved physical model.
- **Milky Way layout:** A compact Gaussian bulge contains about 3% of stars,
  a central bar with a 4 kpc half-length contains about 10%, and an exponential disc
  has a 3.4 kpc scale length and is truncated at the visible rim around 16
  kpc. Sol sits at R₀ = 8.2 kpc.
- **Spiral arms:** Two major log-spiral arms have a roughly 17° pitch. Only
  young stars (<3 Gyr) trace them tightly; older stars occupy the smooth disc.
  Dark dust lanes are drawn along the inner edges of the arms.
- **Rotation:** Outside a small inner solid-body region, the disc follows a
  roughly flat 220 km/s rotation curve. The bar and arm pattern rotate
  rigidly at about 40 km/s/kpc. This is analytic display motion, not an N-body
  simulation.
- **Damped display:** Rotation is shown at one quarter of the true angular
  rate so it remains watchable at high time warp. This slows the visible shear
  and winding; it does not preserve the same physical timescale. The
  **orbits** button freezes the display without snapping stars back to their
  birth positions.
- **Star formation:** A steady trickle is followed by a merger-driven burst
  around 4.7 Gyr and then a long decline. New stars begin at age zero and join
  the young, arm-tracing population. Newborn stars flash into view where they
  ignite.
- **Brightness:** A mass-based visual proxy dims faint M/K dwarfs so massive
  stars stand out. It is not a radiative-transfer calculation.
- **Ages:** Initial stars receive ages from a disc age distribution. Later
  births start at age zero with formation-time metallicity, so young systems
  keep entering the pool as older ones die.

## Life and civilizations

Each habitable world moves through **barren → life → oxygenated →
intelligence → technology**. The great filter acts at the last step.

- **Abiogenesis:** The life rate ramps in between 500 and 1200 Myr of system
  age, so no life is assigned to newborn systems. This is an illustrative
  delay, not a calibrated Earth timeline.
- **Oxygenation:** A living world must first oxidize its atmosphere before
  intelligence can evolve. This is a separate rate step and an illustrative
  prior, not a calibrated Earth chronology.
- **Extinctions:** A per-world hazard can reset simple or oxygenated life to
  barren. The world is then queued for abiogenesis again.
- **The great filter:** The base death rate is `1/L`, with a 1.3× multiplier
  for M dwarfs. An early “suicide window” makes the initial hazard 4× the base
  rate and decays over about 50 Myr. The simulator integrates that hazard
  instead of treating a rate timestep as a probability.
- **Expansion:** Expansion is a discrete, distance-aware approximation.
  Colony-ship waves use `v_c × c` and a rotating budget of parent colonies.
  Each colony's reach is `v_c × c` times its own time since formation, and its
  launch point is that colony—not the civilization's home star. Abandoned
  worlds become ruins that living neighbours can reclaim; dead stars take
  their colonies with them.
- **Signals:** Each civilization gets a leakage window when it is founded.
  The simulator records the emission intervals, clips them to the
  civilization's lifetime, and shifts them by `distance/c`. Signals emitted
  before extinction can still arrive afterward, and switching off the
  broadcast drive does not erase emissions already in flight. Arrival
  endpoints are evaluated between 0.1 Myr state steps so short signals are
  not missed by the timestep or the sensitivity sweep.

## Dashboard

- **SKY:** This is the observer-specific status, not the galaxy's total
  population. It can say `empty`, `silent — N civ(s) out there`,
  `N signal(s) detected`, or `graveyard — N civs extinct`, with `Survey
  complete` at the horizon. These are states, not a guaranteed sequence;
  global **Alive** and **Emerged** counters also include Sol.
- **Observer strips:** These are simplified external-observer proxies, not a
  full observational model. **Radio** uses leakage arrivals with light-time
  gating; **biosignatures** (≤30 ly) use the world state at emission time;
  **waste-heat IR** (≤100 ly) is a civilization-existence proxy retarded by
  light travel; **laser** (≤3 kpc) uses the same emission ledger as radio.
  Sol's own civilization and Earth's own biosignature stay in global
  demographics but are excluded from these external measurements. These are
  proxies, not predictions of real SETI measurements.
- **N ≈ …:** This is a survival-weighted ensemble estimate conditional on the
  realized civilization birth times. For each birth, it integrates the
  historical great-filter hazard, including the early window, using the hazard
  history rather than rewriting the past when `L` changes. It removes the
  contribution after host-star death. It is not the realized **Alive** count,
  a fixed 1000 Myr denominator, or an assumption that `L` is a guaranteed
  lifetime. The observer-specific radio count is reported separately as
  **Signals / radio now**.
- **Graphs:** Alive, extinct, claimed, and life-world curves show the
  demographic shape of the run.

## Tools and views

- **Tilt:** The inclination slider goes from 0° to 60°. The orthographic
  projection compresses screen-y by cos(tilt), with depth sorting and
  far-side dimming.
- **Photo mode (`p`):** Adds letterbox bars, vignette, and a light grade, hides
  the UI, and provides `save png`. The canvas is rendered and captured in one
  task before the buffer is cleared.
- **Satellite merger:** Around T+4.7 Gyr, a companion galaxy spirals in from
  outside the disc and is absorbed. The simulation logs the merger, and the
  nominal star-formation factor peaks near 3.5× at the encounter before
  declining.
- **Sensitivity sweep:** Choose a factor and a worker re-simulates the galaxy
  five times across its range with the same seed. The plot shows peak
  *detectable* civilization count for each value.
- **Star-system view:** Zoom in past a selected star to see orbit rings,
  state-coloured planets, and a habitable-zone band derived from L ≈ M^3.5.
  Sol instead opens as the real Solar System: all eight planets in order,
  with radii compressed by √au so Neptune fits, and Earth ringed inside the
  habitable zone. Galaxy-scale overlays fade out as you zoom in.
- **Observer marker:** A pulsing ring and chip mark Sol at R₀ = 8.2 kpc, and
  the light-year scale bar adapts to zoom. There is no galaxy-wide light-horizon bubble:
  light crosses the 50 kly galaxy in about 50 kyr against a Myr–Gyr clock, so
  such a bubble would fill almost immediately. The per-civilization radio
  bubbles show the light-travel story instead.
- **Filter taxonomy:** The histogram shows why civilizations died: early
  great-filter extinction (civilization age <100 Myr), late great-filter
  extinction, or host-star death.

## Model limitations

This is an illustrative Monte Carlo model, not a validated predictor of the
real sky.

The IMF, rough lifetime scaling, metallicity gradient, GHZ idea, red-dwarf
penalty, and light-travel delay are literature-inspired. The abiogenesis
delay, `f_l`, `f_i`, `f_q`, `L`, `p_col`, and the suicide window are priors,
not measurements.

The display uses analytic 2-D advection rather than N-body gravitational
dynamics, and the merger is a schematic star-formation event. Expansion,
distances, and light travel use fixed birth coordinates; display advection is
not fed back into those calculations.

The simulation uses a 0.1 Myr state timestep. Biological and civic transitions
remain timestep-resolved. Emission intervals are clipped to those transitions,
and signal arrival endpoints are evaluated analytically between steps so
sub-step signals are retained in peak statistics.

There is one galactic chemical-evolution curve rather than per-star
enrichment, star formation is a trickle rather than a resolved Kennicutt–S
law, and civilizations are treated as a single point of origin per world.

## Controls

| Input | Action |
|---|---|
| drag | pan |
| scroll / trackpad swipe | zoom at cursor |
| `+` `−` | time-warp up / down |
| `[` `]` | zoom out / in |
| `0` | fit the galaxy |
| click a star | open the map inspector with spectrum, age, planets, and civilization history |
| zoom deep on a selected star | open the star-system diagram; Sol shows the real Solar System |
| `+` `−` `fit` buttons | on-screen zoom controls, top-right of the map |
| `orbits` button | turn damped orbital motion on/off; off freezes in place |
| `space` | pause / resume |
| `1`–`7` | choose a scenario preset |
| hover a scenario | show its explanation card, including on keyboard focus |
| `t` | cinematic tour of civilizations, or random stars when none are alive |
| `p` | photo mode with `save png` export |
| VIEW · tilt slider | incline the disc from 0° to 60° |
| SENSITIVITY SWEEP | re-simulate one factor across its range in a worker thread |
| `m` | mute / unmute the synth ambience |
| `r` / `n` | reset / new random seed |
| ×1 ×4 ×12 ×36 | time warp, with adaptive frame yielding |
