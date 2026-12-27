import './style.css';
import { Sound } from './game/audio.ts';
import { $, Hud } from './game/hud.ts';
import { LocalInput } from './game/input.ts';
import { COLORS, OptionsForm } from './game/options.ts';
import { PEOPLE } from './game/people.ts';
import { bestEarnings, saveEarnings } from './game/records.ts';
import { View } from './render/view.ts';
import { driveAi } from './sim/ai.ts';
import type { CarInput, CarState } from './sim/car.ts';
import { CAR_SPECS, CHECKPOINTS, DIFFICULTIES, DT } from './sim/config.ts';
import { MAPS } from './sim/maps.ts';
import { Track } from './sim/track.ts';
import { createWorld, standings, stepWorld, type Driver, type World } from './sim/world.ts';

const RIVAL_COLORS = [0x1d6fe0, 0xffc21a, 0x12b3a0];
const ME = RIVAL_COLORS.length; // The player starts at the back of the grid.

type Mode = 'menu' | 'race' | 'paused' | 'results';
let mode: Mode = 'menu';
let world: World;
let prev: CarState[];
let accumulator = 0;
let resultsAt = 0;
let clearTextAt = 0;
let best: number | null = null;
let record = false;

// Trackside signs are drawn to canvas, so give the web font a moment to arrive.
await Promise.race([document.fonts.load('700 40px Inter', 'NÁBYTEKÍVŽ').catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);

const tracks = MAPS.map((m) => new Track(m));
let track = tracks[0];
const input = new LocalInput($('pads'));
const sound = new Sound();
let hud: Hud;
let view: View;
try {
  view = new View($<HTMLCanvasElement>('stage'));
} catch (error) {
  $('loading').textContent = 'This game needs WebGL. Turn on hardware acceleration in your browser and reload.';
  throw error;
}

function setMode(next: Mode) {
  mode = next;
  input.enabled = next === 'race';
  document.body.dataset.mode = next;
  const focus = { menu: 'start', paused: 'resume', results: 'again', race: '' }[next];
  if (next === 'menu') measureMenu();
  if (focus) $(focus).focus({ preventScroll: true });
  else (document.activeElement as HTMLElement | null)?.blur();
}

/** Tell the title-screen camera which part of the window the options cover. */
function measureMenu() {
  const r = $('menu').getBoundingClientRect(), stacked = r.width > innerWidth * 0.8;
  view.menuInset = stacked ? { left: 0, bottom: innerHeight - r.top } : { left: r.right, bottom: 0 };
}

/** The player's choices, plus three of the other people in other cars and colours. */
function buildDrivers(): Driver[] {
  const { driver, car, color } = form.value, mine = CAR_SPECS.findIndex((c) => c.id === car);
  const spare = COLORS.map(([, c]) => c).filter((c) => c !== color && !RIVAL_COLORS.includes(c));
  const me = PEOPLE.find((p) => p.id === driver)!;
  const others = PEOPLE.filter((p) => p !== me).map((p) => ({ p, order: Math.random() })).sort((a, b) => a.order - b.order);
  const rivals = RIVAL_COLORS.map((c, i): Driver => ({
    kind: 'ai', name: others[i].p.name, look: others[i].p.look, skill: i,
    color: c === color ? spare[0] : c,
    model: (mine + 1 + i) % CAR_SPECS.length,
  }));
  return [...rivals, { kind: 'human', name: `${me.name} (you)`, look: me.look, color, model: mine, skill: 0 }];
}

function newWorld() {
  const { map, laps, difficulty } = form.value;
  track = tracks.find((t) => t.map.id === map)!;
  world = createWorld(track, buildDrivers(), laps, DIFFICULTIES.findIndex((d) => d.id === difficulty));
  prev = structuredClone(world.cars);
  accumulator = resultsAt = clearTextAt = 0;
  best = bestEarnings(map, laps);
  record = false;
  view.load(track);
  view.reset(world, ME);
  hud.setTrack(track);
  hud.update(world, ME, track);
  $('count').textContent = '';
}

function startRace() {
  sound.start();
  newWorld();
  input.clear();
  setMode('race');
  hud.countdown(world, sound);
}

function tick(control: CarInput) {
  prev = structuredClone(world.cars);
  const before = world.cars[ME].passed, wasOver = world.over;
  stepWorld(world, world.drivers.map((_, i) => (i === ME ? control : undefined)), track);
  hud.countdown(world, sound);
  const car = world.cars[ME];
  if (car.impact > 3 && mode === 'race') sound.hit(car.impact);
  for (const e of world.events) {
    if (e.car !== ME) continue;
    if (e.type === 'pickup') sound.pickup(car.load.length);
    else if (e.type === 'sale') sound.sale(e.value > 0);
    else sound.tone(196, 0.35, 0.25);
  }
  if (world.over && !wasOver) finishRace();
  else if (car.passed > before && car.passed % CHECKPOINTS === 0) startLap(car.passed / CHECKPOINTS + 1);
  if (clearTextAt && world.tick === clearTextAt) $('count').textContent = '';
  if (resultsAt && world.tick === resultsAt) {
    $('count').textContent = '';
    setMode('results');
  }
}

function startLap(lap: number) {
  if (lap > world.settings.laps) return;
  hud.announce(lap === world.settings.laps ? 'Final lap' : `Lap ${lap}`);
  clearTextAt = world.tick + 80;
}

/** The last checkpoint has been sold, by anyone. */
function finishRace() {
  const earned = world.cars[ME].money;
  if (earned > (best ?? 0)) {
    best = earned;
    record = true;
    saveEarnings(track.map.id, world.settings.laps, earned);
  }
  hud.announce('Sold out!');
  sound.fanfare(standings(world)[0] === ME);
  resultsAt = world.tick + 130;
}

function frame(elapsed: number) {
  const live = mode === 'race' || mode === 'results';
  const control = input.read();
  if (live) {
    accumulator += Math.min(elapsed, 0.1);
    while (accumulator >= DT) {
      accumulator -= DT;
      tick(control);
    }
    hud.update(world, ME, track);
    if (mode === 'results') hud.results(world, ME, best, record);
  }
  sound.update(world.cars[ME], control.throttle, live && document.visibilityState === 'visible');
  view.render(prev, world, accumulator / DT, mode === 'paused' ? 0 : Math.min(elapsed, 0.1), ME, mode === 'menu' ? 'orbit' : 'chase');
}

$<HTMLFormElement>('menu').onsubmit = (e) => { e.preventDefault(); startRace(); };
for (const id of ['setup', 'quit']) $(id).onclick = () => { newWorld(); setMode('menu'); };
addEventListener('resize', measureMenu);
$('again').onclick = startRace;
$('restart').onclick = startRace;
$('resume').onclick = () => setMode('race');
const pause = () => { if (mode === 'race') { input.clear(); setMode('paused'); } };
$('pause').onclick = pause;
$('mute').onclick = () => {
  sound.setMuted(!sound.muted);
  $('mute').textContent = sound.muted ? 'Sound off' : 'Sound on';
  $('mute').blur();
};
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (mode === 'paused') setMode('race');
    else pause();
  } else if (e.code === 'KeyM') $('mute').click();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', pause);
document.body.classList.toggle('touch', input.touch);
addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  input.touch = true;
  document.body.classList.add('touch');
}, true);

hud = new Hud(view.productIcons());
const form = new OptionsForm($('options'), tracks, view.portraits(PEOPLE.map((p) => p.look)), newWorld);
newWorld();
setMode('menu');
$('loading').remove();

if (import.meta.env.DEV) {
  // Test hook: advance without a draw loop, optionally on autopilot.
  Object.assign(window, {
    game: {
      get world() { return world; }, get mode() { return mode; }, frame, startRace, view,
      run(ticks: number, auto = true, extra: Partial<CarInput> = {}) {
        for (let i = 0; i < ticks; i++) tick({ ...(auto ? driveAi(world, ME, track, { grip: 0.92, speed: 1, reaction: 10, greed: 1 }) : input.read()), ...extra });
        hud.update(world, ME, track);
        if (mode === 'results') hud.results(world, ME, best, record);
      },
    },
  });
}

if (!location.search.includes('manual')) {
  let last = performance.now();
  view.renderer.setAnimationLoop((now) => {
    const elapsed = Math.max(0, now - last) / 1000;
    last = now;
    if (document.visibilityState === 'visible' && elapsed < 0.5) view.adaptQuality(elapsed);
    frame(elapsed);
  });
}
