// All tuning constants live here. The balance harness (tools/balance.mjs) tunes against these.

export const CONFIG = {
  world: {
    size: 800,        // world units, square
    dishR: 370,       // dish radius in world units
  },
  grid: {
    n: 100,           // field grid resolution (n x n squares over the world)
  },
  sim: {
    hz: 30,
    maxCells: 700,    // hard cap: division is blocked above this
  },
  founders: {
    count: 12,
    cryoCount: 14,   // cells thawed when a dish is nearly empty
    spread: 70,
    genome: { size: 0.3, motility: 0.2, sensing: 0.2, membrane: 0.2, adhesion: 0.05, marker1: 0.5, marker2: 0.5 },
  },
  mutation: {
    sigma: 0.08,
  },
  metabolism: {
    uptake: 0.45,        // energy/s per unit nutrient concentration
    uptakeReach: 6,      // cells feed from squares within radius + this
    drainBase: 0.05,
    drainSize: 0.05,
    drainMotility: 0.05, // times motility^2
    drainSensing: 0.03,
    drainMembrane: 0.02,
    drainAdhesion: 0.003,
    divEnergyBase: 0.7,  // energy needed to divide = base + perSize * size
    divEnergyPerSize: 0.6,
    divisionCost: 0.03,
    startEnergyFraction: 0.5,
    lifespan: 45,        // seconds, +/- 30%
    minCycle: 6,         // seconds a cell must live before it can divide
    dormantBelow: 0.2,   // energy fraction (of division energy) below which a cell goes dormant
    dormantDrain: 0.35,  // drain multiplier while dormant
  },
  movement: {
    speedMin: 5,
    speedMax: 75,
    wander: 2.2,          // random turn rate
    senseMin: 8,
    senseMax: 60,         // gradient probe distance
    chemotaxisMin: 0.2,
    chemotaxisMax: 6,     // turn rate toward gradient
    foodSlowdown: 0.9,    // fraction of speed lost inside rich food
    richSpan: 0.25,       // how much above background counts as fully 'rich'
    push: 0.5,            // overlap separation strength
    pushDrag: 1.6,        // decay rate of external push velocity (lower = blasts carry further)
  },
  cell: {
    rMin: 6,
    rMax: 15,
  },
  nutrients: {
    diffusion: 0.5,     // per second
    regen: 0.02,        // relax toward baseline per second
    baseline: 0.3,
    corpseReturn: 0.4,  // fraction of division energy returned on death
  },
  pipette: {
    cooldown: 1.0,   // minimum seconds between drops
    amount: 0.3,
    radius: 38,
    cost: 0.1,
  },
  agitator: {
    radius: 85,
    blast: 900,   // rightward acceleration (world units/s^2) while held
    maxSpeed: 300,
    spin: 0.35,   // spin mode: tangential acceleration as a fraction of blast (sticky clumps survive, weak ones shear)
    cost: 0.06,   // per second while held
  },
  temperature: {
    normal: 1.0,        // ambient temperature (comfortable)
    comfort: 0.55,      // below this, cells take cold stress
    coldStress: 0.29,   // energy/s per unit of cold below comfort (before protection)
    huddlePerLink: 0.75,// each linked neighbour removes this fraction of cold stress
    minHuddle: 0.1,     // a fully surrounded cell still feels this much
    // Warmth above normal speeds cells up (like a real incubator); too hot cooks them.
    warmUptake: 1.0,    // feeding multiplier gained at full warmth (up to 2x)
    warmCycle: 0.4,     // fraction knocked off the minimum division cycle at full warmth
    warmDrain: 0.3,     // extra upkeep at full warmth (faster metabolism)
    overheat: 1.4,      // above this, heat damage; full warmth is reached just below it
    heatStress: 1.5,    // energy/s per unit above overheat (membrane halves it; huddling doesn't help)
    diffusion: 0.4,
    regen: 0.09,        // painted temperature relaxes back to ambient (~11 s)
  },
  colony: {
    maxLinks: 4,
    share: 0.6,         // energy sharing rate along a link (per second)
    needBelow: 0.5,     // sharing only kicks in when one side is below this fraction of division energy
    stiffness: 0.5,     // spring correction per step
    breakBase: 1.35,    // a link snaps when stretched past rest * (breakBase + breakAdh * adhesion)
    breakAdh: 1.3,
  },
  incubator: {
    radius: 55,
    rate: 2.2,          // temperature change per second at the brush centre
    cost: 0.1,          // per second while painting
  },
  // Per-experiment pressures (read by js/experiments.js; swept by the balance harness).
  day1: {
    baseline: 0.2,
  },
  day2: {
    // Chemostat: media flows in from the left and drains out on the right.
    // Cells that can't swim upstream get washed out. The flow ramps up.
    mediaHigh: 0.45,       // nutrient level at the inflow (left) edge
    mediaLow: 0.05,        // nutrient level at the outflow (right) edge
    regen: 0.1,
    flow: [8, 34],         // world units/s, ramps from start to end
    rampTime: 100,
    drainAt: 0.8,          // washout line, as a fraction of dish radius right of centre
  },
  zapper: {
    radius: 22,    // kills every cell inside
    cost: 0.15,
    cooldown: 2.0,
  },
  day3: {
    goal: 20,              // linked cells in one colony
    nutrientBaseline: 0.4,
    coldTo: 0.15,          // ambient temperature after the cold shock
    coldRamp: 30,          // seconds for the freezer to win
    burstCells: 10,        // cells that get an adhesion mutation burst at the start
    burstAmount: 0.6,
    extension: 60,
  },
  budget: {
    max: 1,
    regen: 0.045, // per second
  },
};
