import './style.css';
import { Sound } from './game/audio.ts';
import { ExpressHud } from './game/expressHud.ts';
import { $, Hud } from './game/hud.ts';
import { LocalInput } from './game/input.ts';
import { COLORS, OptionsForm } from './game/options.ts';
import { PEOPLE } from './game/people.ts';
import { bestEarnings, saveEarnings, saveShift } from './game/records.ts';
import type { TuneId } from './game/score.ts';
import { View, type Before } from './render/view.ts';
import { driveAi } from './sim/ai.ts';
import type { CarInput } from './sim/car.ts';
import { City } from './sim/city.ts';
import { CAR_SPECS, CHECKPOINTS, DIFFICULTIES, DT } from './sim/config.ts';
import { createExpress, driveCourier, earned, stepExpress, type ExpressWorld } from './sim/express.ts';
import { MAPS } from './sim/maps.ts';
import { Track } from './sim/track.ts';
import { createWorld, standings, stepWorld, type Driver, type World } from './sim/world.ts';

const RIVAL_COLORS = [0x1d6fe0, 0xffc21a, 0x12b3a0];
const ME = RIVAL_COLORS.length; // The player starts at the back of the grid.

type Mode = 'menu' | 'race' | 'paused' | 'results';
let mode: Mode = 'menu';
let world: World;
/** The shift being driven in the Express mode, or null in a race. */
let shift: ExpressWorld | null = null;
let prev: Before;
let accumulator = 0;
let resultsAt = 0;
let clearTextAt = 0;
let best: number | null = null;
let record = false;

// Trackside signs are drawn to canvas, so give the web font a moment to arrive.
await Promise.race([document.fonts.load('700 40px Inter', 'NÁBYTEKÍVŽ').catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);

const tracks = MAPS.map((m) => new Track(m));
const cities = MAPS.map((m) => new City(m));
let track = tracks[0];
let city = cities[0];
const input = new LocalInput($('pads'));
const sound = new Sound();
let hud: Hud;
let expressHud: ExpressHud;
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
  sound.music.setQuiet(next === 'paused');
  if (next === 'menu' || next === 'results') {
    sound.music.setHurry(false);
    void sound.music.play(next);
  }
  if (focus) $(focus).focus({ preventScroll: true });
  else (document.activeElement as HTMLElement | null)?.blur();
}

/** Tell the title-screen camera which part of the window the options cover. */
function measureMenu() {
  const r = $('menu').getBoundingClientRect(), stacked = r.width > innerWidth * 0.8;
  view.menuInset = stacked ? { left: 0, bottom: innerHeight - r.top } : { left: r.right, bottom: 0 };
}

const snapshot = (): Before => ({ cars: structuredClone((shift ?? world).cars), traffic: shift ? structuredClone(shift.traffic) : [] });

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

/** Set up whichever mode is chosen. The title screen is always by day. */
function newGame(night = false) {
  if (form.value.game === 'express') newShift(night);
  else newWorld(night);
}

/** The colleagues who are not driving are the customers. */
function newShift(night: boolean) {
  const { map, clock, driver } = form.value, me = PEOPLE.find((p) => p.id === driver)!, others = PEOPLE.filter((p) => p !== me);
  city = cities.find((c) => c.map.id === map)!;
  shift = createExpress(city, { ...buildDrivers()[ME], name: me.name }, clock, Math.floor(Math.random() * 1e6));
  prev = snapshot();
  accumulator = resultsAt = clearTextAt = 0;
  view.load(city, night);
  view.reset(shift, 0, others.map((p) => p.look));
  expressHud.begin(shift, city, others.map((p) => ({ name: p.name, face: portraits[PEOPLE.indexOf(p)] })));
  $('count').textContent = '';
}

function newWorld(night: boolean) {
  shift = null;
  const { map, laps, difficulty } = form.value;
  track = tracks.find((t) => t.map.id === map)!;
  world = createWorld(track, buildDrivers(), laps, DIFFICULTIES.findIndex((d) => d.id === difficulty));
  prev = snapshot();
  accumulator = resultsAt = clearTextAt = 0;
  best = bestEarnings(map, laps);
  record = false;
  view.load(track, night);
  view.reset(world, ME);
  hud.setTrack(track);
  hud.update(world, ME, track);
  $('count').textContent = '';
}

/** Each city has its own tune, in both modes. */
const cityTune = () => form.value.map as TuneId;

/** Half of all races and shifts are at night. */
function startRace(night = Math.random() < 0.5) {
  sound.start();
  newGame(night);
  sound.music.setHurry(false);
  void sound.music.play(cityTune(), true);
  input.clear();
  setMode('race');
  hud.countdown(shift ?? world, sound);
}

function tickShift(s: ExpressWorld, control: CarInput) {
  prev = snapshot();
  const wasOver = s.over, before = s.clock;
  stepExpress(s, control, city);
  hud.countdown(s, sound);
  const car = s.cars[0];
  if (car.impact > 3 && mode === 'race') sound.hit(car.impact);
  for (const e of s.events) {
    if (e.type === 'load') sound.pickup(e.order.load.length + 2);
    else if (e.type === 'deliver') sound.sale(true);
    else if (e.type === 'cancel') sound.tone(196, 0.5, 0.3);
    else if (e.type === 'tip') sound.tip(e.combo);
    else if (e.type === 'land') sound.hit(7);
    else if (e.type === 'smash') sound.hit(5);
  }
  expressHud.react(s);
  if (s.clock < 1200 !== before < 1200) sound.music.setHurry(s.clock < 1200);
  // The last ten seconds tick.
  if (!s.over && s.clock < 600 && Math.ceil(before / 60) !== Math.ceil(s.clock / 60)) sound.tone(s.clock < 240 ? 988 : 740, 0.09, 0.25);
  if (s.over && !wasOver) {
    hud.announce('Time!');
    sound.fanfare(s.deliveries.length > 2);
    resultsAt = s.tick + 130;
  }
  if (resultsAt && s.tick === resultsAt) {
    $('count').textContent = '';
    const { name, color } = s.drivers[0], { top, rank } = saveShift(s.settings.map, s.settings.clock, { name, color, money: earned(s) });
    expressHud.results(s, top, rank);
    setMode('results');
  }
}

function tick(control: CarInput) {
  if (shift) return tickShift(shift, control);
  prev = snapshot();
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
  if (lap === world.settings.laps) sound.music.setHurry(true);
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

function showHud() {
  if (shift) return expressHud.update(shift);
  hud.update(world, ME, track);
  if (mode === 'results') hud.results(world, ME, best, record);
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
    showHud();
  }
  const shown = shift ?? world, me = shift ? 0 : ME;
  sound.update(shown.cars[me], control.throttle, live && document.visibilityState === 'visible');
  view.render(prev, shown, accumulator / DT, mode === 'paused' ? 0 : Math.min(elapsed, 0.1), me, mode === 'menu' ? 'orbit' : 'chase');
}

$<HTMLFormElement>('menu').onsubmit = (e) => { e.preventDefault(); startRace(); };
for (const id of ['setup', 'quit']) $(id).onclick = () => { newGame(); setMode('menu'); };
addEventListener('resize', measureMenu);
for (const id of ['again', 'restart']) $(id).onclick = () => startRace();
$('resume').onclick = () => setMode('race');
const pause = () => { if (mode === 'race') { input.clear(); setMode('paused'); } };
$('pause').onclick = pause;
const showMusic = () => { $('music').textContent = sound.music.on ? 'Music on' : 'Music off'; };
$('music').onclick = () => {
  sound.start();
  sound.music.toggle();
  showMusic();
  $('music').blur();
};
showMusic();
// Browsers allow sound only after the first click or key press.
for (const type of ['pointerup', 'keydown'] as const) addEventListener(type, () => sound.start(), { once: true });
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
  else if (e.code === 'KeyN') $('music').click();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  sound.setHidden(document.hidden);
});
addEventListener('blur', pause);
document.body.classList.toggle('touch', input.touch);
addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  input.touch = true;
  document.body.classList.add('touch');
}, true);

const icons = view.productIcons(), portraits = view.portraits(PEOPLE.map((p) => p.look));
hud = new Hud(icons);
expressHud = new ExpressHud(icons);
const form = new OptionsForm($('options'), tracks, cities, portraits, () => { newGame(); measureMenu(); sound.music.prepare(cityTune()); });
newGame();
setMode('menu');
$('loading').remove();
sound.music.prepare(cityTune());

if (import.meta.env.DEV) {
  // Test hook: advance without a draw loop, optionally on autopilot.
  Object.assign(window, {
    game: {
      get world() { return world; }, get shift() { return shift; }, get city() { return city; }, get mode() { return mode; }, frame, startRace, view,
      run(ticks: number, auto = true, extra: Partial<CarInput> = {}) {
        for (let i = 0; i < ticks; i++) tick({ ...(auto ? shift ? driveCourier(shift, city) : driveAi(world, ME, track, { grip: 0.92, speed: 1, reaction: 10, greed: 1 }) : input.read()), ...extra });
        showHud();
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
