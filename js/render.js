// Draws the microscope view: dish, nutrient haze, cells (genome -> visuals), effects.

const TAU = Math.PI * 2;

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    this.effects = [];
    this.streaks = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), l: 0.4 + Math.random() * 0.6 }));
    // Offscreen nutrient haze, one pixel per field square.
    const n = world.nutrients.n;
    this.haze = document.createElement('canvas');
    this.haze.width = n;
    this.haze.height = n;
    this.hazeCtx = this.haze.getContext('2d');
    this.hazeImg = this.hazeCtx.createImageData(n, n);
    // Offscreen temperature tint: blue frost where cold, orange where warmed.
    this.therm = document.createElement('canvas');
    this.therm.width = n;
    this.therm.height = n;
    this.thermCtx = this.therm.getContext('2d');
    this.thermImg = this.thermCtx.createImageData(n, n);
    this.resize();
  }

  setWorld(world) {
    this.world = world;
    this.effects.length = 0;
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = dpr;
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    const w = this.world;
    this.scale = (Math.min(this.w, this.h) * 0.94) / (w.dishR * 2);
    this.ox = this.w / 2 - w.cx * this.scale;
    this.oy = this.h / 2 - w.cy * this.scale;
  }

  screenToWorld(sx, sy) {
    return { x: (sx - this.ox) / this.scale, y: (sy - this.oy) / this.scale };
  }

  consumeEvents(events) {
    for (const e of events) {
      if (e.type === 'drop') this.effects.push({ kind: 'drop', x: e.x, y: e.y, r: e.r, t: 0, life: 1.1 });
      else if (e.type === 'death') this.effects.push({ kind: e.zapped ? 'zapdeath' : 'death', x: e.x, y: e.y, r: e.r, hue: e.hue, t: 0, life: e.zapped ? 0.7 : 1.4 });
      else if (e.type === 'divide') this.effects.push({ kind: 'divide', x: e.x, y: e.y, r: e.r, hue: e.hue, t: 0, life: 0.45 });
      else if (e.type === 'noBudget') this.effects.push({ kind: 'nobudget', x: e.x, y: e.y, t: 0, life: 0.6 });
      else if (e.type === 'zap') { this.effects.push({ kind: 'zap', x: e.x, y: e.y, r: e.r, t: 0, life: 0.5 }); }
      else if (e.type === 'cooldown') this.effects.push({ kind: 'cooldown', x: e.x, y: e.y, t: 0, life: 0.35 });
      else if (e.type === 'washout') this.effects.push({ kind: 'washout', x: e.x, y: e.y, r: e.r, hue: e.hue, t: 0, life: 0.9 });
      else if (e.type === 'link') this.effects.push({ kind: 'link', x: e.x, y: e.y, t: 0, life: 0.6 });
      else if (e.type === 'snap') this.effects.push({ kind: 'snap', x: e.x, y: e.y, t: 0, life: 0.5 });
      else if (e.type === 'cryo') this.effects.push({ kind: 'cryo', x: this.world.cx, y: this.world.cy, r: 90, t: 0, life: 1.6 });
    }
    if (this.effects.length > 600) this.effects.splice(0, this.effects.length - 600);
  }

  updateHaze() {
    const f = this.world.nutrients, d = f.data, m = f.mask, px = this.hazeImg.data;
    for (let k = 0; k < d.length; k++) {
      // baseline media stays dim; anything richer glows amber-green
      const v = m[k] ? Math.max(0, Math.min(1, (d[k] - 0.12) / 0.7)) : 0;
      const o = k * 4;
      px[o] = 140 + 100 * v;
      px[o + 1] = 180 + 60 * v;
      px[o + 2] = 110 - 50 * v;
      px[o + 3] = m[k] ? Math.round(255 * (0.03 + 0.85 * Math.pow(v, 0.8))) : 0;
    }
    this.hazeCtx.putImageData(this.hazeImg, 0, 0);
  }

  // Returns false when the whole dish is at normal temperature (nothing to draw).
  updateTherm() {
    const t = this.world.temperature, d = t.data, m = t.mask, px = this.thermImg.data;
    const tc = this.world.cfg.temperature;
    let any = false;
    for (let k = 0; k < d.length; k++) {
      const o = k * 4;
      if (!m[k]) { px[o + 3] = 0; continue; }
      const v = d[k];
      if (v < tc.normal - 0.03) {
        // cold: pale blue, strongest once below the comfort line
        const c = Math.min(1, (tc.normal - v) / (tc.normal - 0.1));
        px[o] = 150; px[o + 1] = 200; px[o + 2] = 255;
        px[o + 3] = Math.round(255 * 0.2 * Math.pow(c, 1.3));
        any = true;
      } else if (v > tc.overheat) {
        // too hot: angry red
        const c = Math.min(1, (v - tc.overheat) / 0.2);
        px[o] = 255; px[o + 1] = 60; px[o + 2] = 50;
        px[o + 3] = Math.round(255 * (0.45 + 0.25 * c));
      } else if (v > tc.normal + 0.03) {
        const c = Math.min(1, (v - tc.normal) / (tc.overheat - tc.normal));
        px[o] = 255; px[o + 1] = 150; px[o + 2] = 60;
        px[o + 3] = Math.round(255 * 0.4 * Math.min(1, c * 1.5));
        any = true;
      } else px[o + 3] = 0;
    }
    if (any) this.thermCtx.putImageData(this.thermImg, 0, 0);
    return any;
  }

  // overlay: { hint: {x,y}|null, cursor: {x,y}|null, tool, agitating }
  draw(time, dt, hover, overlay = {}) {
    const ctx = this.ctx, w = this.world, s = this.scale;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    const cx = this.ox + w.cx * s, cy = this.oy + w.cy * s, R = w.dishR * s;

    // Light spill under the dish
    const spill = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.25);
    spill.addColorStop(0, 'rgba(120,220,200,0.10)');
    spill.addColorStop(1, 'rgba(120,220,200,0)');
    ctx.fillStyle = spill;
    ctx.fillRect(0, 0, this.w, this.h);

    // Dish body
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.clip();
    const bg = ctx.createRadialGradient(cx, cy - R * 0.2, R * 0.1, cx, cy, R);
    bg.addColorStop(0, '#13282a');
    bg.addColorStop(1, '#081314');
    ctx.fillStyle = bg;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Nutrient haze
    this.updateHaze();
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.7;
    ctx.drawImage(this.haze, this.ox, this.oy, w.size * s, w.size * s);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // Temperature tint (only once someone has touched the thermostat)
    if (this.updateTherm()) ctx.drawImage(this.therm, this.ox, this.oy, w.size * s, w.size * s);

    // Effects under cells
    ctx.translate(this.ox, this.oy);
    ctx.scale(s, s);
    if (w.flow) this.drawFlow(ctx, dt);
    this.drawEffects(ctx, dt, true);

    // Colonies: glow under the biggest one, then the links
    if (w.largestColony >= 2) this.drawColonyGlow(ctx, time);
    this.drawLinks(ctx);

    // Cells
    for (const c of w.cells) this.drawCell(ctx, c, time, c === hover);

    this.drawEffects(ctx, dt, false);
    this.drawOverlay(ctx, time, overlay);
    ctx.restore();

    // Lens vignette and rim
    const vig = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vig;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(190,240,235,0.35)';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,120,120,0.10)'; // faint chromatic fringe
    ctx.beginPath();
    ctx.arc(cx + 1.5, cy, R - 2, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120,160,255,0.10)';
    ctx.beginPath();
    ctx.arc(cx - 1.5, cy, R - 2, 0, TAU);
    ctx.stroke();
  }

  // Chemostat: drifting streaks along the flow, inflow glow on the left, drain line on the right.
  drawFlow(ctx, dt) {
    const w = this.world, R = w.dishR;
    const speed = Math.hypot(w.flow.x, w.flow.y);
    ctx.strokeStyle = `rgba(170,220,255,${Math.min(0.35, 0.08 + speed / 120)})`;
    ctx.lineWidth = 1.2;
    for (const st of this.streaks) {
      st.x += (w.flow.x * dt) / (2 * R) * 1.6;
      if (st.x > 1) { st.x -= 1; st.y = Math.random(); }
      const x = w.cx - R + st.x * 2 * R, y = w.cy - R + st.y * 2 * R;
      const len = 10 + speed * 0.9 * st.l;
      ctx.beginPath();
      ctx.moveTo(x - len, y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    if (w.drain !== null) {
      // drain zone: hatched red band past the washout line
      const x0 = w.drain;
      const g = ctx.createLinearGradient(x0, 0, w.cx + R, 0);
      g.addColorStop(0, 'rgba(255,90,70,0.05)');
      g.addColorStop(1, 'rgba(255,90,70,0.28)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, w.cy - R, w.cx + R - x0, 2 * R);
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,120,100,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, w.cy - R);
      ctx.lineTo(x0, w.cy + R);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,150,130,0.85)';
      ctx.font = '600 13px ui-monospace, monospace';
      ctx.save();
      ctx.translate(x0 + 18, w.cy);
      ctx.rotate(Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText('DRAIN  ▸  WASHOUT', 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(w.cx - R + 26, w.cy);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(210,240,180,0.75)';
      ctx.fillText('FRESH MEDIA IN  ▸', 0, 0);
      ctx.restore();
    }
  }

  drawColonyGlow(ctx, time) {
    const w = this.world, id = w.largestColonyId;
    const pulse = 0.75 + 0.25 * Math.sin(time * 2.4);
    ctx.fillStyle = `rgba(255,225,140,${0.10 * pulse})`;
    ctx.beginPath();
    for (const c of w.cells) {
      if (c.colony !== id) continue;
      ctx.moveTo(c.x + c.r + 9, c.y);
      ctx.arc(c.x, c.y, c.r + 9, 0, TAU);
    }
    ctx.fill();
  }

  drawLinks(ctx) {
    const id = this.world.largestColonyId;
    ctx.lineCap = 'round';
    for (const c of this.world.cells) {
      for (const p of c.links) {
        if (p.id < c.id) continue; // each link once
        const big = c.colony === id;
        ctx.strokeStyle = big ? 'rgba(255,230,160,0.75)' : `hsla(${c.hue},70%,80%,0.55)`;
        ctx.lineWidth = big ? 2.6 : 1.8;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  }

  drawOverlay(ctx, time, o) {
    if (o.hint) {
      const p = 0.5 + 0.5 * Math.sin(time * 4);
      ctx.strokeStyle = `rgba(230,240,170,${0.45 + 0.4 * p})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(o.hint.x, o.hint.y, 26 + 6 * p, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(230,240,170,0.9)';
      ctx.font = '600 13px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('click to drop food', o.hint.x, o.hint.y - 42);
    }
    if (o.cursor && o.tool === 'zapper') {
      const r = this.world.cfg.zapper.radius;
      const ready = this.world.zapCooldown <= 0;
      ctx.strokeStyle = ready ? 'rgba(210,180,255,0.9)' : 'rgba(210,180,255,0.3)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(o.cursor.x, o.cursor.y, r, 0, TAU);
      ctx.moveTo(o.cursor.x - r - 8, o.cursor.y); ctx.lineTo(o.cursor.x - r + 6, o.cursor.y);
      ctx.moveTo(o.cursor.x + r - 6, o.cursor.y); ctx.lineTo(o.cursor.x + r + 8, o.cursor.y);
      ctx.moveTo(o.cursor.x, o.cursor.y - r - 8); ctx.lineTo(o.cursor.x, o.cursor.y - r + 6);
      ctx.moveTo(o.cursor.x, o.cursor.y + r - 6); ctx.lineTo(o.cursor.x, o.cursor.y + r + 8);
      ctx.stroke();
    }
    if (o.cursor && o.tool === 'incubator') {
      const r = this.world.cfg.incubator.radius;
      const warm = o.heat > 0;
      const col = warm ? '255,160,90' : '150,205,255';
      const a = o.incubating ? 0.9 : 0.45;
      ctx.strokeStyle = `rgba(${col},${a})`;
      ctx.lineWidth = o.incubating ? 2.5 : 1.5;
      ctx.setLineDash(o.incubating ? [] : [6, 5]);
      ctx.beginPath();
      ctx.arc(o.cursor.x, o.cursor.y, r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (o.incubating) {
        // heat shimmer rising / frost flakes falling
        for (let k = 0; k < 6; k++) {
          const ph = (time * 0.9 + k / 6) % 1;
          const x = o.cursor.x + Math.sin(k * 2.3 + time) * r * 0.55;
          const y = o.cursor.y + (warm ? r * 0.6 - ph * r * 1.2 : -r * 0.6 + ph * r * 1.2);
          ctx.fillStyle = `rgba(${col},${0.8 * (1 - Math.abs(ph - 0.5) * 2)})`;
          ctx.beginPath();
          ctx.arc(x, y, 2.2, 0, TAU);
          ctx.fill();
        }
      }
      ctx.fillStyle = `rgba(${col},0.95)`;
      ctx.font = '600 12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(warm ? 'WARM' : 'CHILL', o.cursor.x, o.cursor.y - r - 8);
    }
    if (o.cursor && o.tool === 'agitator' && o.agitMode === 'spin') {
      const r = this.world.cfg.agitator.radius;
      ctx.strokeStyle = o.agitating ? 'rgba(170,220,255,0.85)' : 'rgba(170,220,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(o.cursor.x, o.cursor.y, r, 0, TAU);
      ctx.stroke();
      // rotating arc arrows, clockwise on screen like the sim's whirl
      const rot = time * (o.agitating ? 5 : 1);
      ctx.lineWidth = o.agitating ? 2.5 : 1.5;
      for (const rr of [r * 0.45, r * 0.75]) {
        for (let k = 0; k < 3; k++) {
          const a1 = rot + (k * TAU) / 3, a0 = a1 - 1.2;
          ctx.beginPath();
          ctx.arc(o.cursor.x, o.cursor.y, rr, a0, a1);
          ctx.stroke();
          const hx = o.cursor.x + Math.cos(a1) * rr, hy = o.cursor.y + Math.sin(a1) * rr;
          const tx = -Math.sin(a1), ty = Math.cos(a1); // direction of travel at the head
          ctx.beginPath();
          ctx.moveTo(hx - tx * 6 + ty * 5, hy - ty * 6 - tx * 5);
          ctx.lineTo(hx, hy);
          ctx.lineTo(hx - tx * 6 - ty * 5, hy - ty * 6 + tx * 5);
          ctx.stroke();
        }
      }
    } else if (o.cursor && o.tool === 'agitator') {
      const r = this.world.cfg.agitator.radius;
      ctx.strokeStyle = o.agitating ? 'rgba(170,220,255,0.85)' : 'rgba(170,220,255,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(o.cursor.x, o.cursor.y, r, 0, TAU);
      ctx.stroke();
      // rightward chevrons, racing while held
      const cx0 = o.cursor.x, cy0 = o.cursor.y;
      const shift = ((time * (o.agitating ? 220 : 40)) % 40);
      ctx.lineWidth = o.agitating ? 2.5 : 1.5;
      for (let row = -1; row <= 1; row++) {
        for (let k = 0; k < 4; k++) {
          const x = cx0 - r * 0.7 + k * 40 + shift;
          if (x > cx0 + r * 0.75) continue;
          const y = cy0 + row * 26;
          ctx.beginPath();
          ctx.moveTo(x - 7, y - 9);
          ctx.lineTo(x + 4, y);
          ctx.lineTo(x - 7, y + 9);
          ctx.stroke();
        }
      }
    }
  }

  drawCell(ctx, c, time, hovered) {
    const g = c.g, r = c.r, h = c.hue;
    const vit = Math.max(0.25, Math.min(1, c.energy / (c.divE * 0.35))); // starving cells dim
    const cos = Math.cos(c.heading), sin = Math.sin(c.heading);

    // Flagella (behind the cell), count/length from motility
    if (g.motility > 0.08) {
      const count = 1 + Math.round(g.motility * 3);
      const len = r * (0.9 + 2.2 * g.motility);
      ctx.strokeStyle = `hsla(${h},60%,75%,${0.45 * vit})`;
      ctx.lineWidth = 0.7;
      for (let f = 0; f < count; f++) {
        const off = (f - (count - 1) / 2) * 0.5;
        const a = c.heading + Math.PI + off;
        const bx = c.x + Math.cos(a) * r, by = c.y + Math.sin(a) * r;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        const segs = 6;
        for (let k = 1; k <= segs; k++) {
          const t = k / segs;
          const wave = Math.sin(c.phase * 1.6 - t * 6 + f) * r * 0.35 * t;
          const px = bx + Math.cos(a) * len * t - Math.sin(a) * wave;
          const py = by + Math.sin(a) * len * t + Math.cos(a) * wave;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }

    // Body: wobbling membrane polygon
    const pts = 14;
    ctx.beginPath();
    for (let k = 0; k <= pts; k++) {
      const a = (k / pts) * TAU;
      const wob = 1 + 0.06 * Math.sin(a * 3 + c.phase * 0.7) + 0.04 * Math.sin(a * 5 - c.phase * 0.5);
      // slight elongation along heading
      const ex = Math.cos(a) * r * wob * 1.08, ey = Math.sin(a) * r * wob * 0.94;
      const x = c.x + ex * cos - ey * sin, y = c.y + ex * sin + ey * cos;
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.fillStyle = `hsla(${h},65%,${48 + 10 * vit}%,${0.22 + 0.2 * vit})`;
    ctx.fill();
    ctx.lineWidth = 0.6 + 2.4 * g.membrane;
    ctx.strokeStyle = hovered ? 'rgba(255,255,255,0.95)' : `hsla(${h},70%,72%,${0.5 + 0.45 * vit})`;
    ctx.stroke();

    // Chemostat: cells too slow to beat the current get a red dashed ring ("going down the drain")
    if (this.world.flow) {
      const mv = this.world.cfg.movement;
      const top = mv.speedMin + (mv.speedMax - mv.speedMin) * g.motility;
      if (top < this.world.flow.x) {
        ctx.strokeStyle = 'rgba(255,95,80,0.85)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([2.5, 2.5]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, r + 3.5, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Nucleus
    ctx.fillStyle = `hsla(${h},55%,30%,${0.55 + 0.3 * vit})`;
    ctx.beginPath();
    ctx.arc(c.x - cos * r * 0.15, c.y - sin * r * 0.15, r * 0.36, 0, TAU);
    ctx.fill();

    // Receptors: dots on the front half of the membrane, count from sensing
    const rc = Math.round(g.sensing * 9);
    if (rc > 0) {
      ctx.fillStyle = `hsla(${h},90%,85%,${0.8 * vit})`;
      for (let k = 0; k < rc; k++) {
        const a = c.heading + ((k + 0.5) / rc - 0.5) * Math.PI * 1.2;
        ctx.beginPath();
        ctx.arc(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, 0.9, 0, TAU);
        ctx.fill();
      }
    }

    // Warmth: a soft orange glow on cells being sped up
    if ((c.warm ?? 0) > 0.05 && !(c.hot > 0)) {
      ctx.strokeStyle = `rgba(255,170,80,${0.2 + 0.45 * c.warm})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r + 2, 0, TAU);
      ctx.stroke();
    }
    // Overheating: a red, shimmering ring
    if ((c.hot ?? 0) > 0) {
      ctx.strokeStyle = `rgba(255,70,50,${0.5 + 0.45 * c.hot})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let k = 0; k <= 18; k++) {
        const a = (k / 18) * TAU;
        const rr = r + 3 + 1.8 * Math.sin(a * 6 + time * 14);
        if (k === 0) ctx.moveTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr);
        else ctx.lineTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr);
      }
      ctx.stroke();
    }

    // Frost: icy spikes around cells taking cold stress
    if (c.cold > 0.05) {
      const f = c.cold;
      ctx.strokeStyle = `rgba(200,230,255,${0.25 + 0.6 * f})`;
      ctx.lineWidth = 1;
      const spikes = 6 + Math.round(f * 6);
      ctx.beginPath();
      for (let k = 0; k < spikes; k++) {
        const a = (k / spikes) * TAU + c.id;
        const len = r * (0.25 + 0.45 * f) * (k % 2 ? 0.6 : 1);
        ctx.moveTo(c.x + Math.cos(a) * (r + 0.5), c.y + Math.sin(a) * (r + 0.5));
        ctx.lineTo(c.x + Math.cos(a) * (r + 0.5 + len), c.y + Math.sin(a) * (r + 0.5 + len));
      }
      ctx.stroke();
    }

    // Adhesion halo (visible once sticky)
    if (g.adhesion > 0.25) {
      ctx.strokeStyle = `hsla(${h},80%,80%,${0.25 * (g.adhesion - 0.25) / 0.75 + 0.05})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([1.5, 2.5]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, r + 2.5, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawEffects(ctx, dt, under) {
    const keep = [];
    for (const e of this.effects) {
      if (under) e.t += dt;
      if (e.t >= e.life) continue;
      keep.push(e);
      const p = e.t / e.life;
      if (under && e.kind === 'drop') {
        // splash: two expanding rings
        for (const lag of [0, 0.18]) {
          const q = Math.max(0, p - lag);
          if (q <= 0) continue;
          ctx.strokeStyle = `rgba(230,240,170,${0.7 * (1 - q)})`;
          ctx.lineWidth = 2 * (1 - q) + 0.5;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.r * (0.15 + 0.95 * Math.sqrt(q)), 0, TAU);
          ctx.stroke();
        }
      } else if (under && e.kind === 'death') {
        ctx.fillStyle = `hsla(${e.hue},20%,60%,${0.25 * (1 - p)})`;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (1 + 0.6 * p), 0, TAU);
        ctx.fill();
      } else if (!under && e.kind === 'divide') {
        ctx.strokeStyle = `hsla(${e.hue},90%,85%,${0.6 * (1 - p)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (1 + 1.4 * p), 0, TAU);
        ctx.stroke();
      } else if (under && e.kind === 'washout') {
        ctx.strokeStyle = `rgba(255,120,100,${0.7 * (1 - p)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(e.x + p * 25, e.y, e.r * (1 - 0.6 * p), 0, TAU);
        ctx.stroke();
      } else if (!under && e.kind === 'cryo') {
        ctx.strokeStyle = `rgba(190,230,255,${0.8 * (1 - p)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.3 + 1.2 * p), 0, TAU);
        ctx.stroke();
      } else if (!under && e.kind === 'zap') {
        // violet-white UV flash with a crackle ring
        const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 1.6);
        g.addColorStop(0, `rgba(255,255,255,${0.95 * (1 - p)})`);
        g.addColorStop(0.4, `rgba(200,160,255,${0.7 * (1 - p)})`);
        g.addColorStop(1, 'rgba(160,100,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * 1.6, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = `rgba(220,190,255,${0.9 * (1 - p)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k <= 16; k++) {
          const a = (k / 16) * TAU;
          const rr = e.r * (1 + 0.5 * p) * (k % 2 ? 0.85 : 1.1);
          if (k === 0) ctx.moveTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr);
          else ctx.lineTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr);
        }
        ctx.stroke();
      } else if (!under && e.kind === 'zapdeath') {
        // burst into fragments
        ctx.fillStyle = `hsla(${e.hue},30%,80%,${0.8 * (1 - p)})`;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU + e.x;
          const d = e.r * (0.3 + 1.6 * p);
          ctx.beginPath();
          ctx.arc(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, Math.max(0.5, e.r * 0.22 * (1 - p)), 0, TAU);
          ctx.fill();
        }
      } else if (!under && e.kind === 'link') {
        ctx.strokeStyle = `rgba(255,235,170,${0.8 * (1 - p)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 3 + 10 * p, 0, TAU);
        ctx.stroke();
      } else if (!under && e.kind === 'snap') {
        ctx.strokeStyle = `rgba(255,150,120,${0.9 * (1 - p)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const a = k * TAU / 4 + 0.6;
          ctx.moveTo(e.x + Math.cos(a) * 3, e.y + Math.sin(a) * 3);
          ctx.lineTo(e.x + Math.cos(a) * (5 + 10 * p), e.y + Math.sin(a) * (5 + 10 * p));
        }
        ctx.stroke();
      } else if (!under && e.kind === 'cooldown') {
        ctx.strokeStyle = `rgba(230,240,170,${0.6 * (1 - p)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 6 + 4 * p, 0, TAU);
        ctx.stroke();
      } else if (!under && e.kind === 'nobudget') {
        ctx.strokeStyle = `rgba(255,110,90,${0.8 * (1 - p)})`;
        ctx.lineWidth = 2;
        const k = 7;
        ctx.beginPath();
        ctx.moveTo(e.x - k, e.y - k); ctx.lineTo(e.x + k, e.y + k);
        ctx.moveTo(e.x + k, e.y - k); ctx.lineTo(e.x - k, e.y + k);
        ctx.stroke();
      }
    }
    if (!under) this.effects = keep;
  }
}

// The publication figure: the final organism (largest colony, or the best single cell),
// drawn on its own canvas with the microscope's cell art. Animates gently until the canvas leaves the page.
export function drawSpecimen(canvas, renderer, world) {
  const id = world.largestColonyId;
  let cells = id ? world.cells.filter((c) => c.colony === id) : [];
  if (!cells.length && world.cells.length) cells = [world.cells.reduce((a, c) => (c.gen > a.gen ? c : a))];
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth || 260, H = canvas.clientHeight || 260;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  if (!cells.length) return;
  // Snapshot positions so the drawing is stable even if the world changes.
  const snap = cells.map((c) => ({ ...c, cold: 0, warm: 0, hot: 0, energy: c.divE, links: [] }));
  const byId = new Map(snap.map((c, i) => [cells[i].id, c]));
  cells.forEach((c, i) => { snap[i].links = c.links.map((p) => byId.get(p.id)).filter(Boolean); });
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of snap) {
    minX = Math.min(minX, c.x - c.r * 3); maxX = Math.max(maxX, c.x + c.r * 3);
    minY = Math.min(minY, c.y - c.r * 3); maxY = Math.max(maxY, c.y + c.r * 3);
  }
  const k = Math.min(W / (maxX - minX), H / (maxY - minY), 4.5);
  const ox = W / 2 - ((minX + maxX) / 2) * k, oy = H / 2 - ((minY + maxY) / 2) * k;
  const savedWorld = renderer.world;
  const t0 = performance.now();
  const frame = (now) => {
    if (!canvas.isConnected) return;
    const time = (now - t0) / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.7);
    bg.addColorStop(0, '#16302f');
    bg.addColorStop(1, '#081314');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.translate(ox, oy);
    ctx.scale(k, k);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,230,160,0.7)';
    ctx.lineWidth = 2.2;
    for (const c of snap) for (const p of c.links) {
      if (p.id < c.id) continue;
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    renderer.world = { flow: null, cfg: world.cfg };
    for (const c of snap) { c.phase = (c.phase ?? 0) + 0.05; renderer.drawCell(ctx, c, time, false); }
    renderer.world = savedWorld;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
