// HUD: monitor graph, stats, sample panel, budget bar, notebook line.

import { TRAITS } from './genome.js';
import { BOB_SVG } from './bob.js';
import { flowThreshold, JOURNALS } from './experiments.js';
import { GRADE_POINTS } from './director.js';
import { drawSpecimen } from './render.js';

export const TRAIT_COLORS = {
  size: '#e8c26f',
  motility: '#7fd4ff',
  sensing: '#d79bff',
  membrane: '#9fe8a6',
  adhesion: '#ff9a8a',
};

const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.graph = $('graph');
    this.gctx = this.graph.getContext('2d');
    this.legend = $('legend');
    this.legend.innerHTML = TRAITS.map((k) => `<span><i style="background:${TRAIT_COLORS[k]}"></i>${k}</span>`).join('');
    this.budgetFill = $('budget-fill');
    this.budgetBar = this.budgetFill.parentElement;
    this.sample = $('sample');
    this.nbLine = $('nb-line');
    this.clock = $('clock');
    this.debug = $('debug');
    this.stat = {
      cells: $('stat-cells'), gen: $('stat-gen'), births: $('stat-births'), deaths: $('stat-deaths'),
    };
    this.goal = { label: $('goal-label'), text: $('goal-text'), fill: $('goal-fill'), value: $('goal-value') };
    this.cardLayer = $('card-layer');
    this.histWrap = $('hist-wrap');
    this.hist = $('hist');
    this.hctx = this.hist.getContext('2d');
    this.card = $('card');
    this.tools = [...document.querySelectorAll('.tool')];
    this.lastSampleId = null;
    this.sampleTimer = 0;
    this.highlight = null; // trait to emphasise in the graph
    this.initTips();
  }

  // Hover cards on the bench tools: what each does, how to use it, what it costs.
  initTips() {
    const tip = document.createElement('div');
    tip.id = 'tool-tip';
    tip.hidden = true;
    document.body.appendChild(tip);
    const show = (this.showTip = (b) => {
      const t = TOOL_TIPS[b.dataset.tool];
      if (!t) return;
      const locked = b.classList.contains('locked');
      tip.innerHTML = `<div class="tt-name">${t.name}<span class="tt-key">${locked ? t.unlock : `key ${t.key}`}</span></div>
        <div class="tt-what">${t.what}</div>
        <ul>${t.how.map((h) => `<li>${h}</li>`).join('')}</ul>
        <div class="tt-cost">${t.cost}</div>`;
      tip.classList.toggle('locked', locked);
      this.tipFor = b;
      tip.hidden = false;
      const r = b.getBoundingClientRect();
      tip.style.left = `${r.right + 10}px`;
      tip.style.top = `${Math.max(8, Math.min(window.innerHeight - tip.offsetHeight - 8, r.top))}px`;
    });
    for (const b of this.tools) {
      b.removeAttribute('title');
      b.addEventListener('mouseenter', () => show(b));
      b.addEventListener('mouseleave', () => { tip.hidden = true; this.tipFor = null; });
      b.addEventListener('click', () => { if (!tip.hidden) show(b); }); // refresh after a mode swap
    }
  }

  note(text) {
    this.nbLine.textContent = text;
  }

  update(world, hover, dt) {
    const pct = Math.max(0, Math.min(1, world.budget / world.cfg.budget.max));
    this.budgetFill.style.width = `${(pct * 100).toFixed(1)}%`;
    this.budgetBar.classList.toggle('empty', world.budget < world.cfg.pipette.cost);

    for (const [name, left, full] of [
      ['pipette', world.pipetteCooldown, world.cfg.pipette.cooldown],
      ['zapper', world.zapCooldown, world.cfg.zapper.cooldown],
    ]) {
      const b = this.tools.find((t) => t.dataset.tool === name);
      if (!b) continue;
      const cd = left / full;
      b.style.setProperty('--cd', cd.toFixed(3));
      b.classList.toggle('cooling', cd > 0);
    }

    this.stat.cells.textContent = world.cells.length;
    this.stat.gen.textContent = world.stats.maxGen;
    this.stat.births.textContent = world.stats.births;
    this.stat.deaths.textContent = world.stats.deaths;


    this.sampleTimer -= dt;
    if (hover?.id !== this.lastSampleId || this.sampleTimer <= 0) {
      this.renderSample(hover);
      this.lastSampleId = hover?.id ?? null;
      this.sampleTimer = 0.25;
    }
  }

  renderSample(c) {
    if (!c) {
      this.sample.innerHTML = '<div class="empty">No cell under the lens.</div>';
      return;
    }
    const rows = TRAITS.map((k) => {
      const v = c.g[k];
      return `<div class="gene"><span>${k}</span><span class="bar"><div style="width:${(v * 100).toFixed(0)}%;background:${TRAIT_COLORS[k]}"></div></span><span class="num">${v.toFixed(2)}</span></div>`;
    }).join('');
    const energy = Math.max(0, Math.min(1, c.energy / c.divE));
    this.sample.innerHTML =
      `<div class="sample-head"><span class="swatch" style="background:hsl(${c.hue.toFixed(0)},65%,60%)"></span>Cell #${c.id}</div>` +
      rows +
      `<div class="sample-meta">gen ${c.gen} · energy ${(energy * 100).toFixed(0)}% to division · age ${c.age.toFixed(0)}s</div>`;
  }

  // Histogram of the highlighted trait, with the chemostat's survival threshold as a red line.
  drawHist(world) {
    const trait = this.highlight;
    this.histWrap.hidden = !trait;
    if (!trait) return;
    const cvs = this.hist, ctx = this.hctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cvs.clientWidth, h = cvs.clientHeight;
    if (cvs.width !== Math.round(w * dpr) || cvs.height !== Math.round(h * dpr)) {
      cvs.width = Math.round(w * dpr);
      cvs.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const BINS = 25, bins = new Array(BINS).fill(0);
    for (const c of world.cells) bins[Math.min(BINS - 1, Math.floor(c.g[trait] * BINS))]++;
    const max = Math.max(1, ...bins);
    const thr = flowThreshold(world);
    const bw = w / BINS;
    for (let i = 0; i < BINS; i++) {
      const bh = (bins[i] / max) * (h - 14);
      const below = thr !== null && (i + 1) / BINS <= thr;
      ctx.fillStyle = below ? 'rgba(255,95,80,0.75)' : TRAIT_COLORS[trait];
      ctx.fillRect(i * bw + 1, h - 12 - bh, bw - 2, bh);
    }
    // axis labels
    ctx.fillStyle = 'rgba(127,154,151,0.8)';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left'; ctx.fillText('0', 2, h - 1);
    ctx.textAlign = 'right'; ctx.fillText('1', w - 2, h - 1);
    const sub = document.getElementById('hist-sub');
    const subText = thr !== null ? 'red = too slow' : `${trait} · stickier cells link up`;
    if (sub.textContent !== subText) sub.textContent = subText;
    if (thr !== null) {
      // goal marker (Day 2: average motility 0.5)
      ctx.strokeStyle = 'rgba(200,242,160,0.7)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(0.5 * w, 0); ctx.lineTo(0.5 * w, h - 12); ctx.stroke();
      ctx.setLineDash([]);
      const x = thr * w;
      ctx.strokeStyle = 'rgba(255,95,80,0.95)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h - 12); ctx.stroke();
      ctx.lineWidth = 1;
    }
  }

  drawGraph(world) {
    const cvs = this.graph, ctx = this.gctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cvs.clientWidth, h = cvs.clientHeight;
    if (cvs.width !== Math.round(w * dpr) || cvs.height !== Math.round(h * dpr)) {
      cvs.width = Math.round(w * dpr);
      cvs.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // grid
    ctx.strokeStyle = 'rgba(127,154,151,0.15)';
    ctx.lineWidth = 1;
    for (let k = 1; k < 4; k++) {
      const y = Math.round((h * k) / 4) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    const hist = world.history;
    if (hist.length < 2) return;
    const span = Math.max(60, hist[hist.length - 1].t - hist[0].t);
    const t0 = hist[hist.length - 1].t - span;
    const pad = 4;
    for (const k of TRAITS) {
      const emph = this.highlight === k;
      ctx.strokeStyle = TRAIT_COLORS[k];
      ctx.globalAlpha = this.highlight && !emph ? 0.35 : 1;
      ctx.lineWidth = emph ? 2.5 : 1.5;
      ctx.beginPath();
      let first = true;
      for (const p of hist) {
        if (p.t < t0) continue;
        const x = ((p.t - t0) / span) * w;
        const y = h - pad - p.means[k] * (h - pad * 2);
        if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- goal bar & clock ----------
  updateGoal(director) {
    const exp = director.exp;
    if (!exp) return;
    this.goal.label.textContent = exp.day.toUpperCase();
    this.goal.text.textContent = exp.goalText;
    const running = director.phase === 'running';
    const p = running ? director.progress ?? 0 : director.phase === 'results' ? (director.results.at(-1)?.reached ? 1 : director.progress ?? 0) : 0;
    this.goal.fill.style.width = `${(p * 100).toFixed(1)}%`;
    this.goal.value.textContent = running || director.phase === 'results' ? exp.progressLabel(director.world, director.state ?? {}) : '';
    const left = running ? director.timeLeft() : exp.cap;
    const t = Math.ceil(left);
    this.clock.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    this.clock.classList.toggle('low', running && left < 20);
  }

  // ---------- tools ----------
  setTools(available, fresh, active) {
    for (const b of this.tools) {
      const name = b.dataset.tool;
      const on = available.includes(name);
      b.setAttribute('aria-disabled', String(!on)); // not `disabled`: locked tools still need hover tips
      b.classList.toggle('locked', !on);
      b.classList.toggle('active', name === active);
      b.classList.toggle('fresh', Array.isArray(fresh) ? fresh.includes(name) : name === fresh);
      const key = b.querySelector('.tool-key');
      if (on) key.textContent = key.dataset.key;
    }
    if (this.tipFor) this.showTip(this.tipFor); // a day just unlocked the tool under the mouse
  }

  // Agitator mode label on its bench button (null hides it while locked).
  setAgitMode(mode) {
    const b = this.tools.find((t) => t.dataset.tool === 'agitator');
    const m = b?.querySelector('.tool-mode');
    if (m) m.textContent = mode ? `${mode} · 2` : '';
    b?.classList.toggle('spin', mode === 'spin');
  }

  // Incubator mode label on its bench button.
  setHeat(sign) {
    const b = this.tools.find((t) => t.dataset.tool === 'incubator');
    if (!b) return;
    b.classList.toggle('chill', sign < 0);
    const m = b.querySelector('.tool-mode');
    if (m) m.textContent = sign === 0 ? '' : sign < 0 ? 'chill · Q' : 'warm · Q';
  }

  // ---------- cards ----------
  hideCard() {
    this.cardLayer.hidden = true;
    if (this.cardKey) { window.removeEventListener('keydown', this.cardKey); this.cardKey = null; }
  }

  showCard(html, button, onClick, cls = '') {
    this.card.className = cls;
    this.card.innerHTML = html + `<div class="actions"><button class="go">${button}</button></div>`;
    this.cardLayer.hidden = false;
    const btn = this.card.querySelector('button.go');
    if (this.cardKey) window.removeEventListener('keydown', this.cardKey);
    const go = () => { this.hideCard(); onClick(); };
    const key = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    btn.addEventListener('click', go, { once: true });
    window.addEventListener('keydown', key);
    this.cardKey = key;
    btn.focus();
  }

  showExperimentCard(exp, onStart) {
    const brief = exp.brief.map((l) => `<p>"${l}"</p>`).join('');
    this.showCard(
      `<div class="kicker">LAB NOTEBOOK · EXPERIMENT ${exp.number} · ${exp.day.toUpperCase()}</div>
       <h2>${exp.title}</h2>
       <div class="brief"><div class="bob-face">${BOB_SVG}</div><div>${brief}</div></div>
       <div class="row"><span class="k">GOAL</span><span>${exp.goalText}</span></div>
       <div class="row"><span class="k">TIME</span><span>${Math.floor(exp.cap / 60)}:${String(exp.cap % 60).padStart(2, '0')} max. Hit the goal early and Bob ends it.</span></div>
       <div class="row"><span class="k">NEW KIT</span><span>${exp.newToolText}</span></div>`,
      'Start experiment ▸',
      onStart,
    );
  }

  showResultsCard(result, line, onNext, nextLabel) {
    const exp = result.exp;
    const mm = Math.floor(result.time / 60), ss = Math.floor(result.time % 60);
    const bonusHtml = result.bonus
      ? `<div class="bonus got">Secret bonus: <b>${exp.bonus.text}</b>. "${exp.bonus.line}"</div>`
      : `<div class="bonus">Secret bonus (missed): <b>${exp.bonus.text}</b>.</div>`;
    const stamp = result.grade === 'Inconclusive' ? `<div class="stamp small Inconclusive">INCON-<br>CLUSIVE</div>` : `<div class="stamp ${result.grade}">${result.grade}</div>`;
    this.showCard(
      `${stamp}
       <div class="kicker">RESULTS · EXPERIMENT ${exp.number} · ${exp.day.toUpperCase()}</div>
       <h2>${exp.title}</h2>
       <div class="brief"><div class="bob-face">${BOB_SVG}</div><div><p>"${line}"</p></div></div>
       <div class="row"><span class="k">GOAL</span><span>${result.reached ? `Reached in ${mm}:${String(ss).padStart(2, '0')}` : 'Not reached'}</span></div>
       ${bonusHtml}`,
      nextLabel,
      onNext,
      'results',
    );
  }

  // The end of the run: a generated paper. Bob is first author.
  showPublication(results, world, director, renderer, onRestart) {
    const pts = results.length ? results.reduce((a, r) => a + GRADE_POINTS[r.grade], 0) / results.length : 1;
    const journal = JOURNALS.find((j) => pts >= j.min) ?? JOURNALS.at(-1);
    const sp = speciesName(world);
    const colony = world.largestColony;
    const strains = countStrains(world);
    const cryo = director.cryoUsed ?? 0;
    const title = paperTitle(journal, sp, colony);
    const vol = 1 + (world.seed ?? 7) % 97, page = 100 + Math.round(pts * 37);
    const rows = results.map((r) => {
      const t = `${Math.floor(r.time / 60)}:${String(Math.floor(r.time % 60)).padStart(2, '0')}`;
      return `<tr><td>${r.exp.day}: ${r.exp.title}</td><td class="t">${r.reached ? t : '—'}</td><td class="b">${r.bonus ? '★' : ''}</td><td>${r.grade === 'Inconclusive' ? 'Inc.' : r.grade}</td></tr>`;
    }).join('');
    const did = {
      day1: 'learned to eat',
      day2: 'out-swam a current that wanted them gone',
      day3: 'stuck together against the cold',
    };
    const deeds = results.map((r) => `${did[r.id] ?? r.exp.title.toLowerCase()} (${r.exp.day}, grade ${r.grade === 'Inconclusive' ? 'inconclusive' : r.grade})`);
    const deedText = deeds.length > 1 ? `${deeds.slice(0, -1).join(', ')} and ${deeds.at(-1)}` : deeds[0] ?? 'did very little';
    const abstract = `We plated twelve identical clones and left them alone with a stranger. Over ${world.stats.maxGen} generations they ${deedText}. `
      + (colony >= 2
        ? `The result, <i>${sp}</i>, is a ${colony}-cell colony that shares food and keeps itself warm. We believe this is alive. Bob supervised.`
        : `The result, <i>${sp}</i>, is a single cell with ambitions. Bob supervised.`)
      + (cryo ? ` ${cryo === 1 ? 'One cryo backup was' : `${cryo} cryo backups were`} used and will not be discussed.` : '');
    this.showCard(
      `<div class="paper-head">
         <div class="kicker">${journal.name.toUpperCase()} · VOL. ${vol} · PP. ${page}–${page + 3}</div>
         <div class="accepted">ACCEPTED<small>${journal.name}</small></div>
       </div>
       <h2 class="paper-title">${title}</h2>
       <div class="authors">Bob B.<sup>1</sup>, You<sup>2</sup>, The Freezer<sup>3</sup></div>
       <div class="affil"><sup>1</sup>Lab director; did not do the work. <sup>2</sup>Did the work. <sup>3</sup>Left open, possibly by Bob.</div>
       <div class="paper-body">
         <div class="paper-text">
           <div class="sec">ABSTRACT</div>
           <p class="abstract">${abstract}</p>
           <div class="sec">RESULTS</div>
           <table class="res">${rows}</table>
           <div class="facts">
             <span><b>${world.stats.maxGen}</b> generations</span>
             <span><b>${world.stats.births}</b> births</span>
             <span><b>${world.stats.deaths}</b> deaths</span>
             <span><b>${strains}</b> strains alive</span>
             <span><b>${cryo}</b> cryo backups</span>
           </div>
         </div>
         <figure class="fig">
           <canvas id="specimen"></canvas>
           <figcaption><b>Fig. 1.</b> <i>${sp}</i>${colony >= 2 ? `, ${colony} linked cells` : ''}. Drawn from life. Bob's thumb not shown.</figcaption>
         </figure>
       </div>
       <div class="brief verdict"><div class="bob-face">${BOB_SVG}</div><div><p>"${journal.blurb} I'm putting it on my CV. You can have a footnote."</p></div></div>`,
      'Plate a fresh dish ▸',
      onRestart,
      'paper',
    );
    drawSpecimen(this.card.querySelector('#specimen'), renderer, world);
  }
}

const TOOL_TIPS = {
  pipette: {
    name: 'Pipette', key: '1', unlock: 'Day 1',
    what: 'Drops a blob of nutrient broth. Cells near it feed, grow and divide.',
    how: ['Click the dish to drop food.', 'One drop a second at most.'],
    cost: 'Costs a tenth of your reagents per drop.',
  },
  agitator: {
    name: 'Agitator', key: '2', unlock: 'Unlocks Day 2',
    what: 'Shoves every cell in the ring. Big cells are harder to move. Linked cells pulled too far apart snap off.',
    how: ['Hold the mouse to run it.', '<b>Blast</b> pushes cells to the right (down the drain on Day 2).', '<b>Spin</b> whirls them clockwise, shaking weak clumps apart.', 'Click the tool again (or press 2) to swap modes.'],
    cost: 'Uses reagents slowly while held.',
  },
  zapper: {
    name: 'UV Zapper', key: '4', unlock: 'Unlocks Day 2',
    what: 'Kills every cell inside the small crosshair. Their offspring never happen.',
    how: ['Click a cell you want gone.', 'Recharges for 2 seconds.'],
    cost: 'Costs 15% of your reagents per zap.',
  },
  incubator: {
    name: 'Incubator', key: '3', unlock: 'Unlocks Day 3',
    what: 'Paints heat or cold onto the dish. Fades back in about 12 s.',
    how: ['<b>Warm</b> (left-drag): cells feed up to 2× and divide sooner. Too long and it turns red: they cook.', '<b>Chill</b> (right-drag): cold drains energy. Loners freeze; linked cells keep each other warm.', 'Q (or click the tool again) swaps which button warms.'],
    cost: 'Uses reagents while painting.',
  },
};

// A made-up binomial from the final organism's look.
function speciesName(world) {
  const id = world.largestColonyId;
  const cells = id ? world.cells.filter((c) => c.colony === id) : world.cells;
  const genera = ['Bobella', 'Petria', 'Clumpia', 'Agarius', 'Frigidella', 'Cultura', 'Mundanella'];
  if (!cells.length) return 'Nihil absentum';
  const m = {};
  for (const t of TRAITS) m[t] = cells.reduce((a, c) => a + c.g[t], 0) / cells.length;
  const hue = cells.reduce((a, c) => a + c.hue, 0) / cells.length;
  const genus = genera[Math.abs(Math.floor(hue / 30)) % genera.length];
  const epithets = { adhesion: 'tenax', motility: 'velox', size: 'magna', membrane: 'crassa', sensing: 'olfacta' };
  const top = TRAITS.reduce((a, t) => (m[t] > m[a] ? t : a), TRAITS[0]);
  return `${genus} ${epithets[top] ?? 'bobii'}`;
}

function paperTitle(journal, sp, colony) {
  const multi = colony >= 2;
  const lead = {
    Nurture: multi ? 'Spontaneous multicellularity' : 'Spontaneous persistence',
    'Cell-ish': multi ? 'Cold-driven clumping' : 'Mild survival',
    'The Journal of Mild Results': multi ? 'Some cells stuck together' : 'Some cells existed',
  }[journal.name] ?? 'Things happened in a dish';
  const tail = {
    Nurture: 'it\'s alive',
    'Cell-ish': 'a clump worth noting',
    'The Journal of Mild Results': 'results were observed',
  }[journal.name] ?? 'please read my blog';
  return `${lead} in <i>${sp}</i> under neglect: ${tail}`;
}

// Strains: groups of at least three living cells whose colours sit within the same 24-degree band.
function countStrains(world) {
  const bins = new Map();
  for (const c of world.cells) {
    const k = Math.floor((((c.hue % 360) + 360) % 360) / 24);
    bins.set(k, (bins.get(k) ?? 0) + 1);
  }
  let n = 0;
  for (const v of bins.values()) if (v >= 3) n++;
  return Math.max(1, n);
}
