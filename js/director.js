// Runs experiments: card -> running -> results. Grades, bonuses, Bob triggers.
// Headless: the UI listens to `director.events`; the balance harness drives it directly.

import { EXPERIMENTS, BOB_REACTIONS } from './experiments.js';

export const GRADE_POINTS = { A: 4, B: 3, C: 2, Inconclusive: 1 };

export function gradeFor({ reached, time, cap, bonus }) {
  if (!reached) return 'Inconclusive';
  const fast = time <= cap * 0.5;
  if (fast && bonus) return 'A';
  if (fast || bonus) return 'B';
  return 'C';
}

export class Director {
  constructor(world, experiments = EXPERIMENTS) {
    this.world = world;
    this.experiments = experiments;
    this.index = -1;
    this.exp = null;
    this.phase = 'idle'; // idle | card | running | results | finished
    this.events = [];
    this.results = [];
  }

  // Show the card for experiment i (game paused until begin()).
  load(i) {
    this.index = i;
    this.exp = this.experiments[i];
    this.phase = 'card';
    this.events.push({ type: 'card', exp: this.exp });
  }

  begin() {
    const w = this.world, exp = this.exp;
    this.state = {};
    this.elapsed = 0;
    this.run = {
      minPop: w.cells.length,
      spentStart: w.stats.spent,
      budgetStart: w.budget,
      spent: 0,
      available: w.budget,
      drops: 0,
      agitated: false,
      zaps: 0,
      zapKills: 0,
    };
    this.zappedGood = false;
    this.capNow = exp.cap;
    this.extended = false;
    this.rescued = false;
    this.fired = new Set();
    this.recentDrops = [];
    this.recentDeaths = [];
    this.lastDeaths = w.stats.deaths;
    this.thawed = false;
    if (w.cells.length < 10) { w.thawBackup(); this.thawed = true; this.cryoUsed = (this.cryoUsed ?? 0) + 1; }
    exp.setup(w, this.state);
    this.phase = 'running';
    this.events.push({ type: 'start', exp });
  }

  // Called by the input layer so Bob can react.
  noteDrop() { this.run && (this.run.drops++, this.recentDrops.push(this.elapsed)); }
  noteAgitate() { if (this.run) this.run.agitated = true; }
  // killed: cells removed by the zap. Flags a zap that hit cells better than the culture's average goal trait.
  noteZap(killed) {
    if (!this.run || !killed) return;
    this.run.zaps++;
    this.run.zapKills += killed.length;
    const trait = this.exp.highlight;
    if (trait && killed.length >= 2 && this.world.cells.length) {
      const avg = this.world.cells.reduce((a, c) => a + c.g[trait], 0) / this.world.cells.length;
      const hit = killed.reduce((a, c) => a + c.g[trait], 0) / killed.length;
      if (hit > avg + 0.08) this.zappedGood = true;
    }
  }

  // Advance one sim step. The caller steps the world itself (before this).
  step(dt) {
    if (this.phase !== 'running') return;
    const w = this.world, exp = this.exp;
    this.elapsed += dt;
    exp.update(w, dt, this.state);

    const run = this.run;
    if (w.cells.length < run.minPop) run.minPop = w.cells.length;
    run.spent = w.stats.spent - run.spentStart;
    run.available = run.budgetStart + w.cfg.budget.regen * this.elapsed;

    // death tracking for Bob (via the stats counter, so it doesn't matter who clears world.events)
    const newDeaths = w.stats.deaths - (this.lastDeaths ?? w.stats.deaths);
    this.lastDeaths = w.stats.deaths;
    for (let k = 0; k < newDeaths; k++) this.recentDeaths.push(this.elapsed);
    const cut = this.elapsed - 4;
    while (this.recentDeaths.length && this.recentDeaths[0] < cut) this.recentDeaths.shift();
    while (this.recentDrops.length && this.recentDrops[0] < this.elapsed - 3) this.recentDrops.shift();

    this.progress = exp.progress(w, this.state);

    // Bob reactions (once each per experiment; UI rate-limits display)
    const ctx = {
      world: w, exp, progress: this.progress, drops: run.drops, recentDrops: this.recentDrops.length,
      recentDeaths: this.recentDeaths.length, agitated: run.agitated,
      zaps: run.zaps, zapKills: run.zapKills, zappedGood: this.zappedGood,
    };
    for (const r of BOB_REACTIONS) {
      if (this.fired.has(r.id)) continue;
      if (r.when(ctx)) {
        this.fired.add(r.id);
        this.events.push({ type: 'bob', id: r.id, text: r.text });
      }
    }

    run.maxColony = Math.max(run.maxColony ?? 1, w.largestColony ?? 1);

    const reached = exp.done(w, this.state);
    if (reached) { this.finish(true); return; }
    if (this.elapsed >= this.capNow) {
      if (exp.extension && !this.extended) {
        this.extended = true;
        this.capNow += w.cfg[exp.id]?.extension ?? 60;
        this.events.push({ type: 'extension', seconds: this.capNow - exp.cap });
        return;
      }
      if (exp.rescue && !this.rescued) {
        this.rescued = true;
        exp.rescue(w, this.state);
        this.cryoUsed = (this.cryoUsed ?? 0) + 1;
        this.events.push({ type: 'rescue' });
      }
      this.finish(false);
    }
  }

  finish(reached) {
    const exp = this.exp, run = this.run;
    exp.teardown?.(this.world, this.state);
    const bonus = reached && exp.bonus.test(run);
    const grade = gradeFor({ reached, time: this.elapsed, cap: exp.cap, bonus });  // grading uses the original cap
    const result = { id: exp.id, exp, reached, time: this.elapsed, bonus, grade, run: { ...run } };
    this.results.push(result);
    this.phase = 'results';
    this.events.push({ type: 'results', result });
  }

  next() {
    if (this.index + 1 < this.experiments.length) this.load(this.index + 1);
    else {
      this.phase = 'finished';
      this.events.push({ type: 'finished', results: this.results });
    }
  }

  timeLeft() {
    return this.exp ? Math.max(0, (this.capNow ?? this.exp.cap) - (this.elapsed ?? 0)) : 0;
  }
}
