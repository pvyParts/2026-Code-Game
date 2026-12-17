// Boot, fixed-timestep loop, input, and wiring between the director and the UI.

import { CONFIG } from './config.js';
import { World } from './sim.js';
import { Director } from './director.js';
import { Renderer } from './render.js';
import { UI } from './ui.js';
import { Bob } from './bob.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const seedParam = params.get('seed');
const startAt = Number(params.get('exp') ?? 0); // debug: jump to an experiment index

const canvas = document.getElementById('dish');
const pausedEl = document.getElementById('paused');

const ui = new UI();
const bob = new Bob(document.getElementById('bob'));
let world, director, renderer;

let paused = false;
let timeScale = 1;
let hover = null;
let mouse = null;        // pointer in world coords, or null
let tool = 'pipette';
let dragging = false;    // agitator / incubator held down
let heat = 1;            // incubator mode: +1 warm, -1 chill
let agitMode = 'blast';  // agitator mode: 'blast' (push right) or 'spin' (whirl)
let dragSign = 1;        // sign of the current incubator drag (right button chills)
let hint = null;         // Day 1 guided first drop
let resultsTimer = -1;   // delay between goal/cap and the results card

function plate() {
  const seed = seedParam ? Number(seedParam) : (Math.random() * 2 ** 31) | 0;
  world = new World({ seed });
  world.spawnFounders();
  director = new Director(world);
  if (renderer) renderer.setWorld(world); else renderer = new Renderer(canvas, world);
  bob.clear();
  // debug: fast-forward to a later experiment with a plausible population
  if (DEBUG && startAt > 0) {
    world.spawnFounders(50);
  }
  director.load(Math.min(startAt, director.experiments.length - 1));
  handleDirectorEvents();
}

// ---------- director events -> UI ----------
function handleDirectorEvents() {
  for (const e of director.events) {
    if (e.type === 'card') {
      ui.setTools(e.exp.tools, null, null);
      ui.highlight = e.exp.highlight;
      ui.showExperimentCard(e.exp, () => director.begin() || handleDirectorEvents());
    } else if (e.type === 'start') {
      tool = e.exp.newTool;
      ui.setTools(e.exp.tools, e.exp.newTools ?? e.exp.newTool, tool);
      heat = 1;
      ui.setHeat(e.exp.tools.includes('incubator') ? heat : 0);
      agitMode = 'blast';
      ui.setAgitMode(e.exp.tools.includes('agitator') ? agitMode : null);
      ui.note(`${e.exp.day}: ${e.exp.title}. ${e.exp.goalText}.`);
      if (director.thawed) {
        bob.say("Wow, they all died. I thawed a backup from the freezer. I'm writing this down.", { priority: true });
      }
      hint = null;
      if (e.exp.id === 'day1') {
        const c = world.centroid();
        const a = Math.atan2(world.cy - c.y, world.cx - c.x) + 0.9;
        hint = { x: c.x + Math.cos(a) * 95, y: c.y + Math.sin(a) * 95 };
      }
    } else if (e.type === 'bob') {
      bob.say(e.text);
      ui.note(`Bob: "${e.text}"`);
    } else if (e.type === 'results') {
      dragging = false;
      resultsTimer = 1.2; // let the moment land before the card
      const r = e.result;
      ui.note(r.reached ? `${r.exp.day} complete. Grade ${r.grade}.` : `${r.exp.day}: out of time. Grade ${r.grade}.`);
      bob.say(r.reached ? 'Fine. Next.' : 'Time. Pens down.', { priority: true });
    } else if (e.type === 'extension') {
      ui.note(`Overtime: +${e.seconds} s.`);
      bob.say(`Fine. ${e.seconds} more seconds. I was going to stay late anyway. I wasn't.`, { priority: true });
    } else if (e.type === 'rescue') {
      ui.note('Out of time. Bob raided the freezer for a pre-grown colony.');
      bob.say("I found a colony in the back of the freezer. Labelled 'DO NOT'. We're using it.", { priority: true });
    } else if (e.type === 'finished') {
      ui.showPublication(e.results, world, director, renderer, () => plate());
    }
  }
  director.events.length = 0;
}

// Debug: jump straight to the next day's card from anywhere (mid-experiment, card or results).
// A running experiment is recorded as reached so the end-of-run summary still has a row for it.
function skipDay() {
  resultsTimer = -1;
  dragging = false;
  ui.hideCard();
  bob.clear();
  if (director.phase === 'running') director.finish(true);
  director.events.length = 0;
  if (director.phase === 'finished') { plate(); return; }
  director.next();
  handleDirectorEvents();
}

function showResults() {
  const r = director.results.at(-1);
  const line = r.exp.results[r.grade];
  const last = director.index + 1 >= director.experiments.length;
  bob.clear();
  ui.showResultsCard(r, line, () => { director.next(); handleDirectorEvents(); }, last ? 'File the results ▸' : 'Next experiment ▸');
}

// ---------- input ----------
function pointerWorld(e) {
  const rect = canvas.getBoundingClientRect();
  return renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
}

const running = () => director.phase === 'running' && !paused;

canvas.addEventListener('pointermove', (e) => { mouse = pointerWorld(e); });
canvas.addEventListener('pointerleave', () => { mouse = null; dragging = false; });
canvas.addEventListener('pointerdown', (e) => {
  if (!running()) return;
  const p = pointerWorld(e);
  mouse = p;
  if (tool === 'incubator' && (e.button === 0 || e.button === 2)) {
    dragSign = e.button === 2 ? -heat : heat;
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 0) return;
  if (tool === 'pipette') {
    if (world.pipette(p.x, p.y)) {
      director.noteDrop();
      hint = null;
      ui.setTools(director.exp.tools, null, tool);
    }
  } else if (tool === 'zapper') {
    const killed = world.zap(p.x, p.y);
    if (killed) director.noteZap(killed);
  } else if (tool === 'agitator') {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
  }
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

for (const b of ui.tools) {
  b.addEventListener('click', () => selectTool(b.dataset.tool));
}

function selectTool(name) {
  if (!director.exp || !director.exp.tools.includes(name)) return;
  if (name === 'incubator' && tool === 'incubator') { toggleHeat(); return; }
  if (name === 'agitator' && tool === 'agitator') { toggleAgit(); return; }
  tool = name;
  ui.setTools(director.exp.tools, null, tool);
}

function toggleAgit() {
  agitMode = agitMode === 'blast' ? 'spin' : 'blast';
  ui.setAgitMode(agitMode);
}

function toggleHeat() {
  heat = -heat;
  ui.setHeat(heat);
}

window.addEventListener('keydown', (e) => {
  if (DEBUG && (e.key === 'n' || e.key === 'N')) { skipDay(); return; }
  if (!ui.cardLayer.hidden) return; // cards handle their own keys
  if (e.code === 'Space') {
    paused = !paused;
    pausedEl.hidden = !paused;
    e.preventDefault();
  } else if (e.key === '1') selectTool('pipette');
  else if (e.key === '2') selectTool('agitator');
  else if (e.key === '3') selectTool('incubator');
  else if (e.key === '4') selectTool('zapper');
  else if ((e.key === 'q' || e.key === 'Q') && director.exp?.tools.includes('incubator')) {
    if (tool !== 'incubator') selectTool('incubator'); else toggleHeat();
  }
  else if (DEBUG && e.key === ']') timeScale = Math.min(8, timeScale * 2);
  else if (DEBUG && e.key === '[') timeScale = Math.max(0.25, timeScale / 2);
});

window.addEventListener('resize', () => renderer.resize());

if (DEBUG) {
  const skip = document.getElementById('skip-day');
  skip.hidden = false;
  skip.addEventListener('click', () => { skip.blur(); skipDay(); });
}

// ---------- loop ----------
const STEP = 1 / CONFIG.sim.hz;
let acc = 0;
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, fps = 0;
let graphTimer = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (running()) {
    acc += dt * timeScale;
    let steps = 0;
    while (acc >= STEP && steps < 16 && director.phase === 'running') {
      if (dragging && tool === 'agitator' && mouse) {
        if (world.agitate(mouse.x, mouse.y, STEP, agitMode)) director.noteAgitate();
        else if (steps === 0 && Math.random() < 0.1) world.events.push({ type: 'noBudget', x: mouse.x, y: mouse.y });
      }
      if (dragging && tool === 'incubator' && mouse) {
        if (!world.incubate(mouse.x, mouse.y, dragSign, STEP) && steps === 0 && Math.random() < 0.1) {
          world.events.push({ type: 'noBudget', x: mouse.x, y: mouse.y });
        }
      }
      world.step(STEP);
      director.step(STEP);
      acc -= STEP;
      steps++;
    }
    if (steps === 16) acc = 0;
  } else {
    acc = 0;
  }
  handleDirectorEvents();

  if (resultsTimer > 0) {
    resultsTimer -= dt;
    if (resultsTimer <= 0) { resultsTimer = -1; showResults(); }
  }

  renderer.consumeEvents(world.events);
  world.events.length = 0;

  hover = mouse ? world.cellAt(mouse.x, mouse.y) : null;
  if (hover && !world.cells.includes(hover)) hover = null;

  const simDt = running() ? dt * timeScale : 0;
  renderer.draw(now / 1000, simDt, hover, {
    hint, cursor: mouse, tool, agitating: dragging && running(),
    incubating: dragging && running() && tool === 'incubator', agitMode, heat: dragging ? dragSign : heat,
  });
  ui.update(world, hover, dt);
  ui.updateGoal(director);
  bob.update(dt);

  graphTimer -= dt;
  if (graphTimer <= 0) { ui.drawGraph(world); ui.drawHist(world); graphTimer = 0.25; }

  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) { fps = fpsFrames / fpsAcc; fpsAcc = 0; fpsFrames = 0; }
  if (DEBUG) ui.debug.textContent = `${fps.toFixed(0)} fps · ${world.cells.length} cells · x${timeScale}`;

  requestAnimationFrame(frame);
}

plate();
requestAnimationFrame(frame);

if (DEBUG) window.cs = { get world() { return world; }, get director() { return director; }, CONFIG };
