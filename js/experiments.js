// Experiment definitions: setup, per-step pressure, goal, secret bonus, and Bob's lines.
// Data + small pure functions only (no DOM), so the balance harness can run them.

const motilityMean = (w) => {
  if (!w.cells.length) return 0;
  let s = 0;
  for (const c of w.cells) s += c.g.motility;
  return s / w.cells.length;
};

export const EXPERIMENTS = [
  // ------------------------------------------------------------------ Day 1
  {
    id: 'day1',
    number: 1,
    day: 'Day 1',
    title: 'Viability',
    cap: 120,
    tools: ['pipette'],
    newTool: 'pipette',
    newToolText: 'Pipette: click the dish to drop nutrients.',
    highlight: null,
    brief: [
      "Lab's making life again. You're on cells.",
      'Make more of them. Pipette is on the left.',
      "I'll be at lunch.",
    ],
    goalText: 'Grow the culture to 60 cells',
    setup(w) {
      w.nutrientBaseline = w.cfg.day1.baseline;
      w.nutrientRegen = w.cfg.nutrients.regen;
    },
    update() {},
    progress: (w) => Math.min(1, w.cells.length / 60),
    progressLabel: (w) => `${w.cells.length} / 60 cells`,
    done: (w) => w.cells.length >= 60,
    bonus: {
      text: 'Never let the population fall below 10',
      test: (run) => run.minPop >= 10,
      line: "You didn't kill anything. Low bar. Cleared it.",
    },
    results: {
      A: "Sixty cells. Fast. Don't let it go to your head.",
      B: 'Sixty cells. Fine. Next.',
      C: 'Sixty cells, eventually. I finished my sandwich.',
      Inconclusive: 'Result: inconclusive. Classic.',
    },
  },

  // ------------------------------------------------------------------ Day 2
  {
    id: 'day2',
    number: 2,
    day: 'Day 2',
    title: 'Nutrient Limitation',
    cap: 180,
    tools: ['pipette', 'agitator', 'zapper'],
    newTool: 'agitator',
    newTools: ['agitator', 'zapper'],
    newToolText: 'Agitator: hold to blast cells right, toward the drain. UV Zapper: click to kill every cell in a small circle.',
    highlight: 'motility',
    brief: [
      "Dish is hooked up to the chemostat. Media flows in on the left, drains out on the right.",
      "Anything that can't swim upstream goes down the drain. Literally. Flow goes up over time.",
      'Feed the slow ones and they stick around. Blast them downstream and only swimmers come back.',
      "There's a UV zapper too. It kills everything it touches. Don't zap your hand. Again.",
    ],
    goalText: 'Evolve average motility to 0.50 (keep 20+ cells)',
    setup(w, state) {
      const k = w.cfg.day2;
      const N = w.nutrients;
      // left-to-right media gradient
      const prof = new Float32Array(N.n * N.n);
      for (let j = 0; j < N.n; j++) {
        for (let i = 0; i < N.n; i++) {
          const x = (i + 0.5) * N.cs;
          const u = Math.max(0, Math.min(1, (x - (w.cx - w.dishR)) / (2 * w.dishR)));
          prof[j * N.n + i] = k.mediaHigh + (k.mediaLow - k.mediaHigh) * u;
        }
      }
      w.nutrientProfile = prof;
      w.nutrientRegen = k.regen;
      w.drain = w.cx + w.dishR * k.drainAt;
      w.flow = { x: k.flow[0], y: 0 };
      state.startMotility = motilityMean(w);
      state.washStart = w.stats.washedOut ?? 0;
      state.t = 0;
    },
    update(w, dt, state) {
      const k = w.cfg.day2;
      state.t += dt;
      const ramp = Math.min(1, state.t / k.rampTime);
      w.flow.x = k.flow[0] + (k.flow[1] - k.flow[0]) * ramp;
    },
    teardown(w) {
      w.flow = null;
      w.drain = null;
      w.nutrientProfile = null;
    },
    progress: (w, state) => {
      const from = state.startMotility ?? 0.2;
      return Math.max(0, Math.min(1, (motilityMean(w) - from) / Math.max(0.05, 0.5 - from)));
    },
    progressLabel: (w, state) => `avg motility ${motilityMean(w).toFixed(2)} / 0.50 · ${w.cells.length} cells · ${(w.stats.washedOut ?? 0) - (state.washStart ?? 0)} washed out`,
    done: (w) => w.cells.length >= 20 && motilityMean(w) >= 0.5,
    bonus: {
      text: 'Spend less than half the reagents available',
      test: (run) => run.spent < run.available * 0.5,
      line: 'Frugal. Accounting will love you.',
    },
    results: {
      A: "Fast little things. Cheap, too. I'm almost impressed. Almost.",
      B: 'They swim now. Good for them.',
      C: 'They swim. Slowly got there. Like you.',
      Inconclusive: 'Result: inconclusive. They mostly just sat there. Relatable.',
    },
  },

  // ------------------------------------------------------------------ Day 3
  {
    id: 'day3',
    number: 3,
    day: 'Day 3',
    title: 'Breakthrough',
    cap: 240,
    extension: true,
    tools: ['pipette', 'agitator', 'zapper', 'incubator'],
    newTool: 'incubator',
    newToolText: 'Incubator: left-drag to warm, right-drag (or Q) to chill. Warm cells feed and divide faster, but red means too hot and they cook. Fades back in about 12 s.',
    highlight: 'adhesion',
    brief: [
      'Someone left the freezer door open. Not me. Probably.',
      'Loners freeze. Cells that stick together keep each other warm. Like a staff party.',
      'Incubator is unlocked. Warm the clumps, chill the loners. Blast them and weak clumps fall apart.',
    ],
    goalText: 'Grow one colony of 20 linked cells',
    setup(w, state) {
      const k = w.cfg.day3;
      w.nutrientBaseline = k.nutrientBaseline;
      w.nutrientRegen = w.cfg.nutrients.regen;
      state.t = 0;
      // Nudge, not script: a few cells get an adhesion mutation burst so colonies can appear in time.
      const pool = w.cells.slice();
      for (let i = 0; i < Math.min(k.burstCells, pool.length); i++) {
        const c = pool.splice(Math.floor(w.rng.next() * pool.length), 1)[0];
        c.g = { ...c.g, adhesion: Math.min(1, c.g.adhesion + k.burstAmount) };
      }
    },
    update(w, dt, state) {
      const k = w.cfg.day3, normal = w.cfg.temperature.normal;
      state.t += dt;
      const p = Math.min(1, state.t / k.coldRamp);
      w.tempAmbient = normal + (k.coldTo - normal) * p;
    },
    teardown(w) {
      w.tempAmbient = w.cfg.temperature.normal;
    },
    // If the extension runs out too, Bob grows one in the back so the breakthrough always arrives.
    rescue(w) {
      let best = w.lastGenome;
      for (const c of w.cells) if (c.g.adhesion > best.adhesion) best = c.g;
      const g = { ...best, adhesion: Math.max(0.85, best.adhesion) };
      const made = [];
      for (let i = 0; i < w.cfg.day3.goal; i++) {
        const a = i * 2.4, r = 9 * Math.sqrt(i);
        made.push(w.addCell({ ...g }, w.cx + Math.cos(a) * r, w.cy + Math.sin(a) * r, null, w.stats.maxGen, w.divEnergy(g) * 0.8));
      }
      for (let i = 1; i < made.length; i++) {
        let near = null, nd = Infinity;
        for (let j = 0; j < i; j++) {
          const d = Math.hypot(made[i].x - made[j].x, made[i].y - made[j].y);
          if (d < nd && made[j].links.length < w.cfg.colony.maxLinks) { nd = d; near = made[j]; }
        }
        if (near) w.link(made[i], near);
      }
      w.computeColonies();
      w.events.push({ type: 'cryo', count: made.length });
    },
    progress: (w) => Math.min(1, w.largestColony / w.cfg.day3.goal),
    progressLabel: (w) => `largest colony ${w.largestColony} / ${w.cfg.day3.goal} · ${w.cells.length} cells`,
    done: (w) => w.largestColony >= w.cfg.day3.goal,
    bonus: {
      text: 'Get there without using the Zapper',
      test: (run) => run.zaps === 0,
      line: "Didn't vaporise anyone. Gentle. Weird, but gentle.",
    },
    results: {
      A: "...huh. That's actually alive. ...Anyway, paperwork.",
      B: "...huh. It's alive. Big day. I'll get the forms.",
      C: "It's alive. Took its time. Like me in the mornings.",
      Inconclusive: "I grew one in the back myself. You're welcome. Inconclusive.",
    },
  },
];

// Motility a cell needs to out-swim the current chemostat flow (0..1), or null with no flow.
export function flowThreshold(w) {
  if (!w.flow) return null;
  const mv = w.cfg.movement;
  return Math.max(0, Math.min(1, (w.flow.x - mv.speedMin) / (mv.speedMax - mv.speedMin)));
}

export { motilityMean };

// Bob's in-game reactions. Each fires at most once per experiment; the UI rate-limits.
export const BOB_REACTIONS = [
  { id: 'firstDrop', when: (ctx) => ctx.drops >= 1, text: "Yep. That's food. Cells like food. Groundbreaking." },
  { id: 'spam', when: (ctx) => ctx.recentDrops >= 6, text: "Easy on the pipette. That stuff isn't free. Well, it is. For you." },
  { id: 'broke', when: (ctx) => ctx.world.budget < 0.05, text: "Out of reagents. It refills. Slowly. Like my will to live." },
  { id: 'massDeath', when: (ctx) => ctx.recentDeaths >= 25, text: 'Lot of dying going on in there. Not my department.' },
  { id: 'fastOne', when: (ctx) => ctx.exp.id === 'day2' && ctx.world.cells.some((c) => c.g.motility > 0.55), text: "One of them's got a proper tail now. Look at it go. Wow. Anyway." },
  { id: 'shakeClumps', when: (ctx) => ctx.agitated && ctx.exp.id === 'day3', text: 'Shaking the clumps to see which ones hold. Survival of the stickiest. Put that on a mug.' },
  { id: 'firstShake', when: (ctx) => ctx.agitated && ctx.exp.id !== 'day3', text: 'Blasting them down the drain. Very scientific. I do that to the vending machine.' },
  { id: 'firstZap', when: (ctx) => ctx.zaps >= 1, text: 'Playing god with a UV lamp. HR will want a word.' },
  { id: 'zappedGood', when: (ctx) => ctx.zappedGood, text: 'You zapped the good ones. Bold.' },
  { id: 'zapSpree', when: (ctx) => ctx.zapKills >= 40, text: "That's forty cells you've personally vaporised. I'm not judging. I'm writing it down." },
  { id: 'firstLink', when: (ctx) => ctx.exp.id === 'day3' && ctx.world.largestColony >= 2, text: 'Two of them are stuck together. Gross. Promising.' },
  { id: 'cooking', when: (ctx) => ctx.exp.id === 'day3' && ctx.world.cells.filter((c) => c.hot > 0.5).length >= 3, text: "You're cooking them. That's a different lab. Downstairs." },
  { id: 'colony6', when: (ctx) => ctx.exp.id === 'day3' && ctx.world.largestColony >= 6, text: "Six in a clump. That's a family. Or a cult." },
  { id: 'colony12', when: (ctx) => ctx.exp.id === 'day3' && ctx.world.largestColony >= 12, text: "Twelve. It's got a shape now. I don't like the shape." },
  { id: 'freezing', when: (ctx) => ctx.exp.id === 'day3' && ctx.world.tempAmbient < 0.4 && ctx.recentDeaths >= 10, text: "They're freezing. The loners, mostly. Told you. Staff party." },
  { id: 'halfway', when: (ctx) => ctx.progress >= 0.5, text: "You're halfway. I'd clap but my hands are full. Of coffee." },
  { id: 'lowPop', when: (ctx) => ctx.world.cells.length > 0 && ctx.world.cells.length < 8, text: "There's like six cells left. Maybe feed them? Just a thought." },
];

export const JOURNALS = [
  { min: 3.5, name: 'Nurture', blurb: 'The big one. Your mum will be proud.' },
  { min: 2.5, name: 'Cell-ish', blurb: 'Respectable. Peer reviewed. Mostly.' },
  { min: 1.5, name: 'The Journal of Mild Results', blurb: 'It counts.' },
  { min: 0, name: "Bob's Blog", blurb: 'Three readers. One is Bob.' },
];
