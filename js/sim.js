// The headless world: cells, metabolism, movement, division, instruments.
// No DOM or canvas here: it runs in the browser and in Node (tools/balance.mjs).

import { CONFIG } from './config.js';
import { makeRng } from './rng.js';
import { Field } from './fields.js';
import { SpatialHash } from './spatial.js';
import { TRAITS, cloneGenome, mutate, genomeHue } from './genome.js';

const TAU = Math.PI * 2;

export class World {
  constructor({ seed = 1, config = CONFIG } = {}) {
    this.cfg = config;
    this.seed = seed;
    this.rng = makeRng(seed);
    const { size, dishR } = config.world;
    this.size = size;
    this.cx = size / 2;
    this.cy = size / 2;
    this.dishR = dishR;
    this.nutrients = new Field(config.grid.n, size, dishR, config.nutrients.baseline);
    this.nutrientBaseline = config.nutrients.baseline;
    this.nutrientRegen = config.nutrients.regen;
    this.nutrientProfile = null; // optional per-square baseline (Float32Array)
    this.temperature = new Field(config.grid.n, size, dishR, config.temperature.normal);
    this.tempAmbient = config.temperature.normal;
    this.largestColony = 1;      // size of the largest linked colony
    this.largestColonyId = 0;
    this.colonyTimer = 0;
    this.flow = null;            // optional uniform current {x, y} in world units/s
    this.drain = null;           // optional washout: cells past this x (downstream) are removed
    this.hash = new SpatialHash(size, 28);
    this.cells = [];
    this.nextId = 1;
    this.time = 0;
    this.budget = config.budget.max;
    this.events = [];
    this.stats = { births: 0, deaths: 0, starved: 0, maxGen: 0, minPop: Infinity, spent: 0 };
    this.history = [];
    this.historyTimer = 0;
    this.agitating = null;
    this.pipetteCooldown = 0; // seconds until the pipette can drop again
    this.zapCooldown = 0;
    this.lastGenome = config.founders.genome; // most recent successful (dividing) genome, for cryo backups
  }

  // ---------- population ----------

  spawnFounders(count = this.cfg.founders.count, genome = this.cfg.founders.genome) {
    const spread = this.cfg.founders.spread;
    for (let i = 0; i < count; i++) {
      const a = this.rng.range(0, TAU), r = Math.sqrt(this.rng.next()) * spread;
      this.addCell(cloneGenome(genome), this.cx + Math.cos(a) * r, this.cy + Math.sin(a) * r, null, 0,
        this.divEnergy(genome) * 0.6);
    }
  }

  // Cryo backup: thaw clones of the most recent successful genome near the centre.
  thawBackup(count = this.cfg.founders.cryoCount) {
    const g = this.lastGenome;
    this.spawnFounders(count, g);
    this.events.push({ type: 'cryo', count });
  }

  divEnergy(g) {
    const m = this.cfg.metabolism;
    return m.divEnergyBase + m.divEnergyPerSize * g.size;
  }

  radiusOf(c) {
    const { rMin, rMax } = this.cfg.cell;
    const growth = Math.min(1, Math.max(0, c.energy / c.divE));
    return (rMin + (rMax - rMin) * c.g.size) * (0.82 + 0.18 * growth);
  }

  addCell(g, x, y, parent, gen, energy) {
    const m = this.cfg.metabolism;
    const c = {
      id: this.nextId++,
      parentId: parent ? parent.id : null,
      gen,
      g,
      hue: genomeHue(g),
      x, y,
      heading: this.rng.range(0, TAU),
      energy,
      divE: this.divEnergy(g),
      age: 0,
      lifespan: m.lifespan * this.rng.range(0.7, 1.3),
      r: 0,
      speed: 0,
      vx: 0, vy: 0, // external push (agitation), decays
      links: [],    // linked neighbours (colony), symmetric
      cold: 0,      // 0..1, for frost rendering
      colony: 0,
      phase: this.rng.range(0, TAU),
    };
    c.r = this.radiusOf(c);
    this.cells.push(c);
    if (gen > this.stats.maxGen) this.stats.maxGen = gen;
    return c;
  }

  // ---------- colony links ----------

  link(a, b) {
    const max = this.cfg.colony.maxLinks;
    if (a === b || a.links.length >= max || b.links.length >= max || a.links.includes(b)) return false;
    a.links.push(b);
    b.links.push(a);
    return true;
  }

  unlink(a, b) {
    const i = a.links.indexOf(b); if (i >= 0) a.links.splice(i, 1);
    const j = b.links.indexOf(a); if (j >= 0) b.links.splice(j, 1);
  }

  // Natural death inside a colony: the neighbours close the gap so the colony holds together.
  healAround(c) {
    const ps = c.links.slice();
    this.unlinkAll(c);
    for (let i = 1; i < ps.length; i++) this.link(ps[i - 1], ps[i]);
  }

  unlinkAll(c) {
    for (const p of c.links) { const j = p.links.indexOf(c); if (j >= 0) p.links.splice(j, 1); }
    c.links.length = 0;
  }

  // Connected components over links. Sets c.colony, this.largestColony, this.largestColonyId.
  computeColonies() {
    let id = 0, best = 1, bestId = 0;
    for (const c of this.cells) c.colony = 0;
    for (const c of this.cells) {
      if (c.colony) continue;
      id++;
      let size = 0;
      const stack = [c];
      c.colony = id;
      while (stack.length) {
        const x = stack.pop();
        size++;
        for (const y of x.links) if (!y.colony) { y.colony = id; stack.push(y); }
      }
      if (size > best) { best = size; bestId = id; }
    }
    this.largestColony = best;
    this.largestColonyId = best > 1 ? bestId : 0;
  }

  // ---------- instruments ----------

  // Incubator: paints temperature. sign +1 warms, -1 chills. Call each sim step while painting.
  incubate(x, y, sign, dt) {
    const k = this.cfg.incubator;
    if (!this.insideDish(x, y, -20)) return false;
    if (!this.spend(k.cost * dt)) return false;
    this.temperature.addBlob(x, y, k.radius, sign * k.rate * dt);
    const d = this.temperature.data, m = this.temperature.mask;
    for (let i = 0; i < d.length; i++) if (m[i]) { if (d[i] < 0) d[i] = 0; else if (d[i] > 1.6) d[i] = 1.6; }
    return true;
  }


  insideDish(x, y, margin = 0) {
    const dx = x - this.cx, dy = y - this.cy, R = this.dishR - margin;
    return dx * dx + dy * dy <= R * R;
  }

  spend(cost) {
    if (this.budget < cost) return false;
    this.budget -= cost;
    this.stats.spent += cost;
    return true;
  }

  pipette(x, y) {
    const p = this.cfg.pipette;
    if (!this.insideDish(x, y, 4)) return false;
    if (this.pipetteCooldown > 0) {
      this.events.push({ type: 'cooldown', x, y });
      return false;
    }
    if (!this.spend(p.cost)) {
      this.events.push({ type: 'noBudget', x, y });
      return false;
    }
    this.pipetteCooldown = p.cooldown;
    this.nutrients.addBlob(x, y, p.radius, p.amount);
    this.events.push({ type: 'drop', x, y, r: p.radius });
    return true;
  }

  // UV Zapper: kills every cell inside a small circle. Blunt on purpose: in a crowd you can't
  // pick off only the cells you don't want. Returns the killed cells, or null if it didn't fire.
  zap(x, y) {
    const z = this.cfg.zapper;
    if (!this.insideDish(x, y, -10)) return null;
    if (this.zapCooldown > 0) { this.events.push({ type: 'cooldown', x, y }); return null; }
    if (!this.spend(z.cost)) { this.events.push({ type: 'noBudget', x, y }); return null; }
    this.zapCooldown = z.cooldown;
    const killed = [];
    this.cells = this.cells.filter((c) => {
      const hit = Math.hypot(c.x - x, c.y - y) <= z.radius + c.r * 0.5;
      if (hit) killed.push(c);
      return !hit;
    });
    for (const c of killed) {
      this.unlinkAll(c);
      this.stats.deaths++;
      this.stats.zapped = (this.stats.zapped ?? 0) + 1;
      this.nutrients.addBlob(c.x, c.y, 10, (this.cfg.nutrients.corpseReturn * c.divE) / 3);
      this.events.push({ type: 'death', x: c.x, y: c.y, r: c.r, hue: c.hue, zapped: true });
    }
    this.events.push({ type: 'zap', x, y, r: z.radius, killed: killed.length });
    return killed;
  }

  // Agitator: blasts every cell within the radius of (x, y) to the right (+x, downstream on Day 2).
  // Call once per sim step while the button is held. Returns false when out of budget.
  // mode 'blast': shove everything in range to the right. mode 'spin': whirl them clockwise (on screen)
  // around the cursor (shears colonies, and links snap).
  agitate(x, y, dt, mode = 'blast') {
    const a = this.cfg.agitator;
    if (!this.insideDish(x, y, -20)) return false;
    if (!this.spend(a.cost * dt)) return false;
    const R = a.radius;
    for (const c of this.cells) {
      const dx = c.x - x, dy = c.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const f = 1 - Math.sqrt(d2) / R * 0.5;      // strong across the whole blast, a bit stronger in the middle
      const inertia = 1 / (0.6 + c.g.size);       // big cells are harder to shove
      if (mode === 'spin') {
        const d = Math.sqrt(d2) || 1;
        const tx = -dy / d, ty = dx / d;               // tangent (clockwise on screen, y points down)
        const acc = a.blast * a.spin * f * inertia * dt;
        c.vx += tx * acc - (dx / d) * acc * 0.35;     // slight pull inward keeps them orbiting
        c.vy += ty * acc - (dy / d) * acc * 0.35;
        const sp = Math.hypot(c.vx, c.vy);
        if (sp > a.maxSpeed) { c.vx *= a.maxSpeed / sp; c.vy *= a.maxSpeed / sp; }
      } else {
        c.vx += a.blast * f * inertia * dt;
        if (c.vx > a.maxSpeed) c.vx = a.maxSpeed;
      }
    }
    return true;
  }

  // Random point inside the dish, at least `margin` from the wall.
  randomPoint(margin = 30) {
    const a = this.rng.range(0, TAU), r = Math.sqrt(this.rng.next()) * (this.dishR - margin);
    return { x: this.cx + Math.cos(a) * r, y: this.cy + Math.sin(a) * r };
  }

  centroid() {
    let x = 0, y = 0;
    const n = this.cells.length;
    if (!n) return { x: this.cx, y: this.cy };
    for (const c of this.cells) { x += c.x; y += c.y; }
    return { x: x / n, y: y / n };
  }

  // ---------- simulation ----------

  step(dt) {
    const cfg = this.cfg, met = cfg.metabolism, mv = cfg.movement, rng = this.rng;
    this.time += dt;
    this.agitating = null;

    // Fields
    this.nutrients.diffuse(cfg.nutrients.diffusion, dt);
    if (this.nutrientProfile) this.nutrients.relaxTo(this.nutrientProfile, this.nutrientRegen, dt);
    else this.nutrients.relax(this.nutrientBaseline, this.nutrientRegen, dt);

    const tc = cfg.temperature;
    this.temperature.diffuse(tc.diffusion, dt);
    this.temperature.relax(this.tempAmbient, tc.regen, dt);

    // Budget and pipette cooldown
    if (this.pipetteCooldown > 0) this.pipetteCooldown = Math.max(0, this.pipetteCooldown - dt);
    if (this.zapCooldown > 0) this.zapCooldown = Math.max(0, this.zapCooldown - dt);
    this.budget = Math.min(cfg.budget.max, this.budget + cfg.budget.regen * dt);

    const cells = this.cells;
    const N = this.nutrients;
    const born = [];

    for (const c of cells) {
      const g = c.g;
      c.age += dt;

      // --- metabolism ---
      const reach = c.r + met.uptakeReach;
      const conc = N.areaMean(c.x, c.y, reach);
      // Temperature here: warmth speeds everything up, cold drains, overheating cooks.
      const T = this.temperature.sample(c.x, c.y);
      const warm = Math.max(0, Math.min(1, (T - tc.normal) / (tc.overheat - tc.normal)));
      c.warm = warm;
      const want = (1 + tc.warmUptake * warm) * met.uptake * conc * (0.7 + 0.6 * g.size) * (1 - 0.4 * g.membrane) * dt;
      c.energy += N.takeArea(c.x, c.y, reach, want);
      const drain = met.drainBase + met.drainSize * g.size + met.drainMotility * g.motility * g.motility +
        met.drainSensing * g.sensing + met.drainMembrane * g.membrane + met.drainAdhesion * g.adhesion;
      // Dormancy: starving cells throttle their metabolism and stop swimming,
      // so famines thin the population gradually instead of crashing it.
      const fed = c.energy / c.divE;
      c.dormant = fed < met.dormantBelow;
      c.energy -= drain * (1 + tc.warmDrain * warm) * (c.dormant ? met.dormantDrain : 1) * dt;

      // Overheating: past the line cells cook. Membrane helps; huddling doesn't.
      const heat = Math.max(0, T - tc.overheat);
      c.hot = Math.min(1, heat / 0.2);
      if (heat > 0) c.energy -= heat * tc.heatStress * (1 - 0.5 * g.membrane) * dt;

      // Cold: stress below comfort, softened by membrane and size, and strongly by huddling (links).
      const coldness = Math.max(0, tc.comfort - T);
      c.cold = Math.min(1, coldness / tc.comfort);
      if (coldness > 0) {
        const huddle = Math.max(tc.minHuddle, 1 - tc.huddlePerLink * c.links.length);
        c.energy -= coldness * tc.coldStress * (1 - 0.5 * g.membrane) * (1 - 0.3 * g.size) * huddle * dt;
      }

      // --- steering: wander + chemotaxis up the nutrient gradient ---
      const d = mv.senseMin + (mv.senseMax - mv.senseMin) * g.sensing;
      const gx = N.sample(c.x + d, c.y) - N.sample(c.x - d, c.y);
      const gy = N.sample(c.x, c.y + d) - N.sample(c.x, c.y - d);
      const gmag = Math.hypot(gx, gy);
      let turn = rng.gaussian() * mv.wander * dt;
      if (gmag > 1e-4) {
        const target = Math.atan2(gy, gx);
        let diff = target - c.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const strength = (mv.chemotaxisMin + (mv.chemotaxisMax - mv.chemotaxisMin) * g.sensing) * Math.min(1, gmag * 8);
        turn += diff * Math.min(1, strength * dt);
      }
      c.heading += turn;

      // brake inside food that's richer than the background, so swimmers park on patches
      const bgc = this.nutrientProfile ? this.nutrientProfile[N.index(c.x, c.y)] : this.nutrientBaseline;
      const rich = Math.max(0, Math.min(1, (conc - bgc) / mv.richSpan));
      const slow = 1 - mv.foodSlowdown * rich;
      c.speed = (mv.speedMin + (mv.speedMax - mv.speedMin) * g.motility) * slow * (c.dormant ? 0.25 : 1);
      const fx = this.flow ? this.flow.x : 0, fy = this.flow ? this.flow.y : 0;
      c.x += (Math.cos(c.heading) * c.speed + c.vx + fx) * dt;
      c.y += (Math.sin(c.heading) * c.speed + c.vy + fy) * dt;
      const damp = Math.exp(-mv.pushDrag * dt);
      c.vx *= damp; c.vy *= damp;
      c.phase += dt * (4 + 14 * g.motility);
    }

    // --- collisions (soft separation) ---
    this.hash.build(cells);
    const push = mv.push;
    for (const a of cells) {
      this.hash.query(a.x, a.y, a.r + this.cfg.cell.rMax, (b) => {
        if (b.id <= a.id) return;
        const dx = b.x - a.x, dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 === 0) return;
        const dist = Math.sqrt(d2);
        const o = ((min - dist) / dist) * push * 0.5;
        a.x -= dx * o; a.y -= dy * o;
        b.x += dx * o; b.y += dy * o;
      });
    }

    // --- colony links: springs, snapping, energy sharing ---
    const col = cfg.colony;
    for (const a of cells) {
      for (let i = a.links.length - 1; i >= 0; i--) {
        const b = a.links[i];
        if (b.id < a.id) continue; // handle each pair once
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1e-3;
        const rest = a.r + b.r;
        const adh = (a.g.adhesion + b.g.adhesion) * 0.5;
        if (d > rest * (col.breakBase + col.breakAdh * adh)) {
          this.unlink(a, b);
          this.events.push({ type: 'snap', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          continue;
        }
        const o = ((d - rest) / d) * col.stiffness * 0.5;
        a.x += dx * o; a.y += dy * o;
        b.x -= dx * o; b.y -= dy * o;
        // Lifeline, not equaliser: energy only flows to a neighbour below half its division energy,
        // so sharing keeps struggling members alive without stopping healthy ones from dividing.
        const fa = a.energy / a.divE, fb = b.energy / b.divE;
        if (Math.min(fa, fb) < col.needBelow && Math.abs(fa - fb) > 0.05) {
          const [rich, poor] = fa > fb ? [a, b] : [b, a];
          const t = (rich.energy - poor.energy) * Math.min(0.5, col.share * dt);
          rich.energy -= t; poor.energy += t;
        }
      }
    }

    // --- dish wall, division, death ---
    const survivors = [];
    for (const c of cells) {
      const dx = c.x - this.cx, dy = c.y - this.cy;
      const R = this.dishR - c.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > R * R) {
        const dist = Math.sqrt(d2);
        c.x = this.cx + (dx / dist) * R;
        c.y = this.cy + (dy / dist) * R;
        // turn back inward with a little randomness
        c.heading = Math.atan2(-dy, -dx) + rng.range(-1, 1);
      }

      if (this.drain !== null && c.x > this.drain) {
        this.unlinkAll(c);
        this.stats.deaths++;
        this.stats.washedOut = (this.stats.washedOut ?? 0) + 1;
        this.events.push({ type: 'washout', x: c.x, y: c.y, r: c.r, hue: c.hue });
        continue;
      }

      if (c.energy <= 0 || c.age >= c.lifespan) {
        this.healAround(c);
        this.stats.deaths++;
        if (c.energy <= 0) this.stats.starved++;
        N.addBlob(c.x, c.y, 10, (cfg.nutrients.corpseReturn * c.divE) / 3);
        this.events.push({ type: 'death', x: c.x, y: c.y, r: c.r, hue: c.hue, starved: c.energy <= 0, cold: c.cold > 0.3, hot: (c.hot ?? 0) > 0.1 });
        continue;
      }

      if (c.energy >= c.divE && c.age >= met.minCycle * (1 - tc.warmCycle * (c.warm ?? 0)) && cells.length + born.length < this.cfg.sim.maxCells) {
        this.lastGenome = c.g;
        const e = (c.energy - met.divisionCost) * 0.5;
        const px = Math.cos(c.heading + Math.PI / 2) * c.r * 0.5;
        const py = Math.sin(c.heading + Math.PI / 2) * c.r * 0.5;
        const sigma = this.cfg.mutation.sigma;
        const pair = [];
        for (const s of [-1, 1]) {
          const child = {
            g: mutate(c.g, rng, sigma),
            x: c.x + px * s, y: c.y + py * s,
            energy: e, parent: c, pair,
          };
          pair.push(child);
          born.push(child);
        }
        this.stats.births += 2;
        this.events.push({ type: 'divide', x: c.x, y: c.y, r: c.r, hue: c.hue });
        continue;
      }

      c.r = this.radiusOf(c);
      survivors.push(c);
    }

    this.cells = survivors;
    for (const b of born) {
      b.cell = this.addCell(b.g, b.x, b.y, b.parent, b.parent.gen + 1, b.energy);
      b.cell.heading = b.parent.heading + rng.range(-1.2, 1.2);
    }
    // Budding, like snowflake yeast: daughter A takes the parent's place in its colony (all links),
    // and daughter B stays attached with probability = adhesion (to A, or to a neighbour with room).
    // So division can grow a colony but never split one.
    for (let i = 0; i < born.length; i += 2) {
      const A = born[i].cell, B = born[i + 1].cell, parent = born[i].parent;
      const partners = parent.links.slice();
      this.unlinkAll(parent);
      for (const p of partners) this.link(A, p);
      if (rng.chance((A.g.adhesion + B.g.adhesion) * 0.5)) {
        const host = A.links.length < this.cfg.colony.maxLinks ? A : A.links.find((p) => p.links.length < this.cfg.colony.maxLinks);
        if (host && this.link(host, B)) this.events.push({ type: 'link', x: (host.x + B.x) / 2, y: (host.y + B.y) / 2 });
      }
    }

    this.colonyTimer -= dt;
    if (this.colonyTimer <= 0) { this.colonyTimer = 0.25; this.computeColonies(); }

    if (this.cells.length < this.stats.minPop) this.stats.minPop = this.cells.length;

    // History, sampled once per second
    this.historyTimer += dt;
    if (this.historyTimer >= 1) {
      this.historyTimer -= 1;
      this.history.push({ t: this.time, n: this.cells.length, means: this.traitMeans() });
      if (this.history.length > 600) this.history.shift();
    }

    if (this.events.length > 4000) this.events.splice(0, this.events.length - 4000);
  }

  traitMeans() {
    const out = {};
    for (const k of TRAITS) out[k] = 0;
    const n = this.cells.length;
    if (!n) return out;
    for (const c of this.cells) for (const k of TRAITS) out[k] += c.g[k];
    for (const k of TRAITS) out[k] /= n;
    return out;
  }

  cellAt(x, y, slop = 4) {
    let best = null, bestD = Infinity;
    this.hash.query(x, y, this.cfg.cell.rMax + slop, (c) => {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d <= c.r + slop && d < bestD) { best = c; bestD = d; }
    });
    return best;
  }
}
