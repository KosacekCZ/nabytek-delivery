import './style.css';
import { Sound } from './game/audio.ts';
import { ExpressHud } from './game/expressHud.ts';
import { $, formatMoney, Hud, ordinal } from './game/hud.ts';
import { LocalInput } from './game/input.ts';
import { COLORS, OptionsForm } from './game/options.ts';
import { PEOPLE } from './game/people.ts';
import { NAME_LENGTH, PlayerProfile } from './game/profile.ts';
import { cleanGear, COSMETICS, CRATE_PRICE, gearColor } from './game/cosmetics.ts';
import { Garage } from './game/garage.ts';
import { Recorder } from './game/replay.ts';
import { ReplayView } from './game/replayView.ts';
import { ProfileView } from './game/profileView.ts';
import { RoomPanel } from './game/roomPanel.ts';
import { bestEarnings, bestTime, saveEarnings, saveShift, saveTime } from './game/records.ts';
import { BigScreen } from './game/bigScreen.ts';
import { BountyPanel } from './game/bountyPanel.ts';
import { ItemSlot, Pockets } from './game/itemSlot.ts';
import type { TuneId } from './game/score.ts';
import { loadSettings, saveSettings } from './game/settings.ts';
import { VoicePanel, type Scene } from './game/voicePanel.ts';
import { VolumePanel } from './game/volume.ts';
import { joinRoom, openRoom } from './net/peer.ts';
import { GuestPlay, HostPlay } from './net/play.ts';
import type { Game, Profile, Shared, Start } from './net/protocol.ts';
import { GuestRoom, HostRoom, type Room } from './net/room.ts';
import { startTicker } from './net/ticker.ts';
import { View, type Before } from './render/view.ts';
import { driveAi } from './sim/ai.ts';
import { clamp, type CarInput } from './sim/car.ts';
import { City, hasCity } from './sim/city.ts';
import { CAR_SPECS, CHECKPOINTS, DIFFICULTIES, DT } from './sim/config.ts';
import { createExpress, driveCourier, earned, ranking, stepExpress, type ExpressWorld } from './sim/express.ts';
import { BANANA, BANG, BOMB, BURNT, NITRO, OIL, SUV, type ItemEvent } from './sim/items.ts';
import { tierOf } from './sim/drift.ts';
import { MAPS } from './sim/maps.ts';
import { RIDE } from './sim/vehicles.ts';
import { inVan, MAYHEM, PACES, whereabouts, watched } from './sim/mayhem.ts';
import { Track } from './sim/track.ts';
import { weatherFor, type Weather } from './sim/weather.ts';
import { createWorld, standings, stepWorld, type Driver, type World } from './sim/world.ts';

const RIVAL_COLORS = [0x1d6fe0, 0xffc21a, 0x12b3a0];
const GRID = 4;

type Mode = 'menu' | 'race' | 'paused' | 'results';
let mode: Mode = 'menu';
let world: World;
/** The shift being driven in the Express mode, or null in a race. */
let shift: ExpressWorld | null = null;
/** This player's place in the world's lists. */
let me = 0;
/** The room shared with friends, and this computer's part in the game running there. Null when playing alone. */
let room: Room | null = null;
let play: HostPlay | GuestPlay | null = null;
/** Set if this page is a big screen, which only watches. */
let big: BigScreen | null = null;
let prev: Before;
let accumulator = 0;
let resultsAt = 0;
let clearTextAt = 0;
let best: number | null = null;
let record = false;

// Trackside signs are drawn to canvas, so give the web font a moment to arrive.
await Promise.race([document.fonts.load('700 40px Inter', 'NÁBYTEKÍVŽ').catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);

const tracks = MAPS.map((m) => new Track(m));
const cities = MAPS.filter(hasCity).map((m) => new City(m));
let track = tracks[0];
let city = cities[0];
const profile = new PlayerProfile();
const input = new LocalInput($('pads'), $('stage'));
const sound = new Sound();
let hud: Hud;
let expressHud: ExpressHud;
let slot: ItemSlot;
let pockets: Pockets;
let bounties: BountyPanel;
let view: View;
let recorder = new Recorder();
let replays: ReplayView;
try {
  view = new View($<HTMLCanvasElement>('stage'));
  replays = new ReplayView(view);
} catch (error) {
  $('loading').textContent = 'This game needs WebGL. Turn on hardware acceleration in your browser and reload.';
  throw error;
}
const settings = loadSettings();
view.clouds = settings.clouds;

function setMode(next: Mode) {
  mode = next;
  input.enabled = next === 'race';
  document.body.dataset.mode = next;
  const focus = { menu: 'start', paused: 'resume', results: 'again', race: '' }[next];
  if (next === 'menu') measureMenu();
  if (next === 'results') {
    showBalance();
    replays.start(recorder, shift ?? world, shift ? customers().map((p) => p.look) : []);
  }
  sound.music.setQuiet(next === 'paused');
  if (next === 'menu' || next === 'results') {
    sound.music.setHurry(false);
    void sound.music.play(next);
  }
  if (focus) $(focus).focus({ preventScroll: true });
  else (document.activeElement as HTMLElement | null)?.blur();
}

/** What the player has to spend, on the title screen and after a game. */
function showBalance() {
  const { balance } = profile.locker, crates = Math.floor(balance / CRATE_PRICE);
  $('balance').textContent = formatMoney(balance);
  $('banked').firstElementChild!.textContent = `You have ${formatMoney(balance)}, ${crates ? `enough for ${crates === 1 ? 'a crate' : `${crates} crates`}.` : `${formatMoney(CRATE_PRICE - balance)} short of a crate.`}`;
  $('spend').textContent = crates ? 'Open a crate' : 'Garage';
  form.restock();
}

/** Tell the title-screen camera which part of the window the options cover. */
function measureMenu() {
  const r = $('menu').getBoundingClientRect(), stacked = r.width > innerWidth * 0.8;
  view.menuInset = stacked ? { left: 0, bottom: innerHeight - r.top } : { left: r.right, bottom: 0 };
}

const snapshot = (): Before => play instanceof GuestPlay ? play.before : ({ cars: structuredClone((shift ?? world).cars), traffic: shift ? structuredClone(shift.traffic) : [], mayhem: structuredClone(shift?.mayhem) });

/** This player as others see them. */
function myProfile(car = form.value.car): Profile {
  const { driver, color } = form.value, person = PEOPLE.find((p) => p.id === driver)!, { gear } = profile.locker.data;
  return { name: profile.name ?? person.name, look: person.look, color: gearColor(gear) ?? color, gear, model: CAR_SPECS.findIndex((c) => c.id === car) };
}

/** Make sure that what a guest sent describes a driver in this game. */
function cleanProfile(p: unknown): Profile {
  const { name, look, color, model, gear } = (p ?? {}) as Partial<Profile>;
  const person = PEOPLE.find((x) => x.look === look) ?? PEOPLE[0];
  return {
    name: String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_LENGTH) || person.name, look: person.look,
    color: [...COLORS.map(([, c]) => c), ...COSMETICS.map((c) => c.value)].find((c) => c !== null && c === color) ?? COLORS[0][1],
    model: clamp(Math.floor(Number(model)) || 0, 0, CAR_SPECS.length - 1), gear: cleanGear(gear),
  };
}

const sharedOptions = (): Shared => {
  const { game, map, laps, clock, difficulty } = form.value;
  return { game, map, laps, clock, difficulty };
};

/** The people playing, each in a colour of their own. In a race and in Mayhem the computer fills the other places. */
function buildDrivers(people: Profile[], game: Shared['game']): Driver[] {
  const taken = new Set<number>(), free = () => COLORS.map(([, c]) => c).find((c) => !taken.has(c) && !people.some((p) => p.color === c))!;
  const humans = people.map(({ name, look, color, model, gear }, i): Driver => {
    // Two called Petr become Petr and Petr 2.
    const same = people.slice(0, i).filter((p) => p.name === name).length;
    if (same) name = `${name} ${same + 1}`;
    const own = taken.has(color) ? free() : color;
    taken.add(own);
    return { kind: 'human', name, look, color: own, model, skill: 0, gear };
  });
  if (game === 'express') return humans;
  const others = PEOPLE.filter((p) => !people.some((h) => h.look === p.look)).map((p) => ({ p, order: Math.random() })).sort((a, b) => a.order - b.order);
  const rivals = Array.from({ length: GRID - humans.length }, (_, i): Driver => {
    const color = taken.has(RIVAL_COLORS[i]) ? free() : RIVAL_COLORS[i];
    taken.add(color);
    return { kind: 'ai', name: others[i].p.name, look: others[i].p.look, skill: i, color, model: (people[0].model + 1 + i) % CAR_SPECS.length };
  });
  return [...rivals, ...humans];
}

/** What to play next, seen by the player at `index` among `people`. */
function plan(people: Profile[], night: boolean, weather: Weather): Start {
  const shared = sharedOptions(), drivers = buildDrivers(people, shared.game);
  return { shared, drivers, you: drivers.length - people.length, seed: Math.floor(Math.random() * 1e6), night, weather };
}

/** Set up whichever mode is chosen. The title screen is always by day, and dry, and shows locked vans too. */
function newGame(start = plan([myProfile(form.shownCar)], false, 'clear')) {
  play = null;
  replays.stop();
  recorder = new Recorder();
  me = start.you;
  sound.weather = start.weather;
  if (start.shared.game === 'race' || start.shared.game === 'drift') newWorld(start);
  else newShift(start);
}

/** The colleagues who are not driving are the customers. */
const customers = () => PEOPLE.filter((p) => p.look !== shift!.drivers[me].look);
function newShift({ shared, drivers, seed, night, weather }: Start) {
  const others = PEOPLE.filter((p) => p.look !== drivers[me].look);
  city = cities.find((c) => c.map.id === shared.map)!;
  const mayhem = shared.game === 'mayhem' ? PACES[Math.max(0, DIFFICULTIES.findIndex((d) => d.id === shared.difficulty))] : undefined;
  shift = createExpress(city, drivers, mayhem === undefined ? shared.clock : MAYHEM.minutes, seed, weather, mayhem);
  crashed.clear();
  shots.length = 0;
  prev = snapshot();
  accumulator = resultsAt = clearTextAt = 0;
  view.load(city, night, weather);
  view.reset(shift, me, others.map((p) => p.look));
  expressHud.begin(shift, me, city, others.map((p) => ({ name: p.name, face: portraits[PEOPLE.indexOf(p)] })));
  $('count').textContent = '';
}

function newWorld({ shared: { game, map, laps, difficulty }, drivers, night, weather }: Start) {
  shift = null;
  track = tracks.find((t) => t.map.id === map)!;
  world = createWorld(track, drivers.map((d, i) => (i === me ? { ...d, name: `${d.name} (you)` } : d)), laps, DIFFICULTIES.findIndex((d) => d.id === difficulty), weather, game === 'drift');
  tier = 0;
  prev = snapshot();
  accumulator = resultsAt = clearTextAt = 0;
  best = room ? null : (game === 'drift' ? bestTime : bestEarnings)(map, laps);
  record = false;
  view.load(track, night, weather);
  view.reset(world, me);
  hud.setTrack(track);
  hud.update(world, me, track);
  $('count').textContent = '';
}

/** Each city has its own tune, in both modes. */
const cityTune = () => form.value.map as TuneId;

/** Half of all races and shifts are at night. The weather is rolled separately. */
function startRace(night = Math.random() < 0.5, weather = weatherFor(Math.random())) {
  if (room instanceof GuestRoom) return; // The host starts for everyone.
  if (!(room instanceof HostRoom)) return begin(plan([myProfile()], night, weather));
  const host = room, { players } = host.state, start = plan(players, night, weather), { you, ...common } = start;
  host.start(common, players.map((_, i) => you + i));
  begin(start);
  crew = host.state.ids;
  play = new HostPlay(running(), me, (snap) => host.broadcast(snap));
  started = start;
  host.audience.begin(running(), start.shared.game);
  host.present();
  host.inform();
}

let started: Start;

const running = (): Game => (shift ? { kind: 'express', world: shift, level: city } : { kind: 'race', world, level: track });

const FORECAST = { rain: 'Rain: the road is slippery, brake earlier', snow: 'Snow: very little grip, brake much earlier' };
function begin(start: Start) {
  garage.close();
  sound.start();
  newGame(start);
  sound.music.setHurry(false);
  void sound.music.play(cityTune(), true);
  input.clear();
  setMode('race');
  if (start.weather !== 'clear') toast(FORECAST[start.weather], true);
  counted = (shift ?? world).raceTick;
  hud.countdown(shift ?? world, sound);
}

/** A guest's clock may skip or repeat a tick, but every step of the countdown shows once. */
let counted = 0;
function countdown(now: number) {
  while (counted < now) hud.countdown({ raceTick: ++counted }, sound);
}

/** Move the game on by a tick, on this computer alone or together with the others. */
function advance(control: CarInput) {
  if (play) {
    play.tick(control);
    if (room instanceof HostRoom) {
      room.audience.tick();
      if ((shift ?? world).tick % 60 === 0) room.inform();
    }
  } else {
    const inputs = (shift ?? world).drivers.map((_, i) => (i === me ? control : undefined));
    if (shift) stepExpress(shift, inputs, city);
    else stepWorld(world, inputs, track);
  }
  if (play instanceof GuestPlay) prev = play.before;
  if (mode === 'race' || mode === 'paused') recorder.note(shift ?? world, play instanceof GuestPlay ? play.shown : undefined);
}

/** Sounds of items and broken things, for this player's own. */
function hearItem(e: ItemEvent) {
  if (e.type === 'item') sound.item();
  else if (e.type === 'use') e.item === NITRO ? sound.nitro() : sound.drop();
  else if (e.type === 'lamp') sound.clang();
  else if (e.type === 'hydrant') sound.splash();
  else if (e.item === BANANA || e.item === OIL) sound.slip();
  // In the open city explosions are heard from afar, see tickShift.
  else if (e.item === BOMB && !shift) sound.explosion(1);
  else sound.hit(12);
}

/** Crashes that have been heard. */
/** Crashes and explosions that have been heard, by thing. */
const crashed = new Set<string>();
/** The last shot heard from each player's tank. */
const shots: number[] = [];
function tickShift(s: ExpressWorld, control: CarInput) {
  prev = snapshot();
  const wasOver = s.over, before = s.clock;
  advance(control);
  countdown(s.raceTick);
  const car = s.cars[me];
  if (car.impact > 3 && mode === 'race') sound.hit(car.impact);
  for (const e of s.events) {
    if (e.type === 'city') sound.news(e.kind);
    else if (e.type === 'finale') { sound.arrest(); sound.music.setHurry(true); }
    if (e.car !== me) continue;
    if (e.type === 'load') sound.pickup(e.order.load.length + 2);
    else if (e.type === 'deliver') sound.sale(true);
    else if (e.type === 'cancel') sound.tone(196, 0.5, 0.3);
    else if (e.type === 'tip') sound.tip(e.combo);
    else if (e.type === 'land') sound.hit(7);
    else if (e.type === 'smash') sound.hit(5);
    else if (e.type === 'pedestrian') sound.oof();
    else if (e.type === 'bell') sound.bell();
    else if (e.type === 'enter' || e.type === 'leave') sound.door();
    else if (e.type === 'hurt') sound.oof();
    else if (e.type === 'arrest') sound.arrest();
    else if (e.type === 'hijack' || e.type === 'along' || e.type === 'wheel') sound.door();
    else if (e.type === 'grab') sound.grab();
    else if (e.type === 'punch') sound.swing(e.hit);
    else if (e.type === 'found') sound.fanfare(true);
    else if (e.type === 'steal') sound.sabotage();
    else if (e.type === 'drop') sound.tumble();
    else if (e.type === 'splash') sound.plunge();
    else if (e.type === 'wrecked') sound.oof();
    else if (e.type === 'release' || e.type === 'goal') sound.fanfare(true);
    else if (e.type === 'escape') sound.fanfare(true);
    else if (e.type === 'sabotage') sound.sabotage();
    else if (e.type === 'stake') sound.grab();
    else if (e.type === 'claim') sound.sale(true);
    else if (e.type === 'ruined') sound.tone(196, 0.5, 0.3);
    else if (e.type === 'item' || e.type === 'use' || e.type === 'trap' || e.type === 'lamp' || e.type === 'hydrant') hearItem(e);
  }
  if (s.mayhem && mode === 'race' && s.tick % 26 === 0) {
    // The siren of the nearest police car
    const at = whereabouts(s, watched(s, me)), near = Math.min(...s.mayhem.police.filter((p) => p.target >= 0).map(({ car: c }) => Math.hypot(c.x - at.x, c.z - at.z)));
    if (near < 150) sound.siren(s.tick % 52 === 0, 1 - near / 150);
  }
  if (s.mayhem && mode === 'race') {
    // A rotor, and the gun of a tank, are heard from far off.
    const at = whereabouts(s, watched(s, me));
    s.mayhem.players.forEach((p, i) => {
      const near = 1 - Math.hypot(s.cars[i].x - at.x, s.cars[i].z - at.z) / 170;
      if (near <= 0) return;
      if (p.ride === RIDE.heli && !p.out && s.tick % 6 === 0) sound.chop(near);
      if (p.ride === RIDE.tank && p.fired !== shots[i] && s.tick - p.fired < 20) sound.cannon(near);
      shots[i] = p.fired;
    });
  }
  if (s.mayhem && mode === 'race') for (const t of s.items.things) {
    const late = s.tick - t.born, noise = t.kind === SUV ? late < BANG ? 'screech' : 'crash' : t.kind === BURNT || t.kind === BOMB && t.hp <= 0 ? 'explosion' : undefined, age = t.kind === SUV ? late : BANG + late;
    if (!noise || noise === 'screech' && late < BANG - 42 || crashed.has(noise + t.id)) continue;
    crashed.add(noise + t.id);
    const at = whereabouts(s, watched(s, me)), near = 1 - Math.hypot(t.x - at.x, t.z - at.z) / 120;
    if (near > 0 && age < BANG + 30) sound[noise](near);
  }
  expressHud.react(s);
  if (!s.mayhem && s.clock < 1200 !== before < 1200) sound.music.setHurry(s.clock < 1200);
  // The last ten seconds tick.
  if (!s.over && s.clock < 600 && Math.ceil(before / 60) !== Math.ceil(s.clock / 60)) sound.tone(s.clock < 240 ? 988 : 740, 0.09, 0.25);
  if (s.over && !wasOver) {
    profile.add({ shifts: 1, deliveries: s.couriers[me].deliveries.length, money: earned(s.couriers[me]) });
    hud.announce('Time!');
    sound.fanfare(together() || s.mayhem ? ranking(s)[0] === me : s.couriers[me].deliveries.length > 2);
    resultsAt = s.tick + 130;
  }
  if (resultsAt && s.tick >= resultsAt) {
    resultsAt = 0;
    $('count').textContent = '';
    if (together() || s.mayhem) {
      const order = ranking(s);
      expressHud.results(s, order.map((i) => ({ name: s.drivers[i].name, color: s.drivers[i].color, money: earned(s.couriers[i]) })), order.indexOf(me));
    } else {
      const { name, color } = s.drivers[me], { top, rank } = saveShift(s.settings.map, s.settings.clock, { name, color, money: earned(s.couriers[me]) });
      expressHud.results(s, top, rank);
    }
    setMode('results');
  }
}

/** Games with friends do not count for the records kept on this computer. */
const together = () => play !== null;

function tick(control: CarInput) {
  if (shift) return tickShift(shift, control);
  prev = snapshot();
  const before = world.cars[me].passed, wasOver = world.over;
  advance(control);
  countdown(world.raceTick);
  const car = world.cars[me];
  if (car.impact > 3 && mode === 'race') sound.hit(car.impact);
  const reached = car.slide ? tierOf(car.charge) : 0;
  if (reached > tier && mode === 'race') sound.tone(440 + reached * 150, 0.14, 0.2);
  tier = reached;
  for (const e of world.events) {
    if (e.car !== me) continue;
    if (e.type === 'pickup') sound.pickup(car.load.length);
    else if (e.type === 'sale') sound.sale(e.value > 0);
    else if (e.type === 'late') sound.tone(196, 0.35, 0.25);
    else if (e.type === 'burst') sound.letGo(e.tier);
    else if (e.type === 'finish') home(e.place);
    else if (e.type !== 'gate') hearItem(e);
  }
  if (world.over && !wasOver) finishRace();
  else if (car.passed > before && car.passed % CHECKPOINTS === 0) startLap(car.passed / CHECKPOINTS + 1);
  if (clearTextAt && world.tick >= clearTextAt) {
    clearTextAt = 0;
    $('count').textContent = '';
  }
  if (resultsAt && world.tick >= resultsAt) {
    resultsAt = 0;
    $('count').textContent = '';
    setMode('results');
  }
}

/** How far the player's drift was charged at the last tick, to hear it go up. */
let tier = 0;

/** This player is at the finish in the Drift mode, where the others may still be driving. */
function home(place: number) {
  hud.announce(ordinal(place));
  sound.fanfare(place === 0);
  clearTextAt = world.tick + 130;
}

function startLap(lap: number) {
  if (lap > world.settings.laps) return;
  hud.announce(lap === world.settings.laps ? 'Final lap' : `Lap ${lap}`);
  if (lap === world.settings.laps) sound.music.setHurry(true);
  clearTextAt = world.tick + 80;
}

/** The last checkpoint has been sold, by anyone, or in the Drift mode everyone is home. */
function finishRace() {
  const { money: earned, sold, finished } = world.cars[me];
  profile.add({ races: 1, wins: standings(world)[0] === me ? 1 : 0, pieces: sold, money: earned });
  resultsAt = world.tick + 130;
  if (world.settings.drift) {
    if (!finished) hud.announce('Time!');
    else if (!together() && finished < (best ?? Infinity)) {
      best = finished;
      record = true;
      saveTime(track.map.id, world.settings.laps, finished);
    }
    return;
  }
  if (!together() && earned > (best ?? 0)) {
    best = earned;
    record = true;
    saveEarnings(track.map.id, world.settings.laps, earned);
  }
  hud.announce('Sold out!');
  sound.fanfare(standings(world)[0] === me);
  clearTextAt = 0;
}

/** Ids in the room of everyone who was there when the game began, in the order of the last places in `drivers`. */
let crew: number[] = [];
/** Who is where, for the voices. Undefined on the menus, where distance does not count. */
function scene(): Scene | undefined {
  if (!play || mode === 'menu' || mode === 'results') return;
  const { drivers, cars } = shift ?? world, spot = (id: number) => {
    if (!shift) return cars[id];
    const seen = watched(shift, id), { x, z } = whereabouts(shift, seen);
    return { x, z, y: shift.cars[seen].y };
  };
  return { ear: spot(me), yaw: view.yaw, mouth: (id) => { const i = crew.indexOf(id); return i < 0 ? undefined : spot(drivers.length - crew.length + i); } };
}

function showHud() {
  if (shift?.mayhem) pockets.update(shift.mayhem.players[me].slots);
  else slot.update((shift ?? world).cars[me]);
  if (shift) {
    bounties.update(shift, me);
    return expressHud.update(shift);
  }
  hud.update(world, me, track);
  if (mode === 'results') hud.results(world, me, best, record);
}

/** Without the sound of an engine, or with one of their own. */
const QUIET = [RIDE.scooter, RIDE.heli];

function frame(elapsed: number, draw = true) {
  if (big) { if (draw) big.frame(elapsed); return; }
  // Nobody can stop the clock for the others.
  const live = mode === 'race' || mode === 'results' || (mode === 'paused' && together());
  const self = shift?.mayhem?.players[me];
  input.walk(self?.out && mode !== 'menu' && mode !== 'results' ? self.heading : null, elapsed);
  const control = input.read();
  voice.update(scene());
  if (live) {
    accumulator += Math.min(elapsed, 0.1);
    while (accumulator >= DT) {
      accumulator -= DT;
      tick(control);
      input.taken();
    }
    showHud();
  }
  if (!draw || view.renderCrate(Math.min(elapsed, 0.1))) return;
  if (mode === 'results' && replays.on) {
    sound.update((shift ?? world).cars[me], 0, false);
    return replays.render(Math.min(elapsed, 0.1), $('results'));
  }
  const shown = play instanceof GuestPlay ? { ...(shift ?? world), ...(shift ? play.shown : { cars: play.shown.cars }) } as World | ExpressWorld : shift ?? world;
  // Whoever sits beside a driver hears the same engine.
  const wheel = self && self.with >= 0 ? self.with : me;
  if (shift) sound.weather = shift.settings.weather;
  sound.update(shown.cars[wheel], control.throttle, live && document.visibilityState === 'visible', inVan(shift?.mayhem ?? null, wheel) && !QUIET.includes(shift?.mayhem?.players[wheel].ride ?? 0));
  view.render(prev, shown, accumulator / DT, live || mode === 'menu' ? Math.min(elapsed, 0.1) : 0, me, mode === 'menu' ? 'orbit' : 'chase', input.look);
  if (shift && mode !== 'menu') expressHud.point(shown as ExpressWorld, view.yaw, elapsed);
}

$<HTMLFormElement>('menu').onsubmit = (e) => { e.preventDefault(); startRace(); };
function toMenu() {
  if (room instanceof HostRoom) room.finish();
  newGame();
  setMode('menu');
}
$('setup').onclick = toMenu;
// From the pause screen, leaving the game means leaving the room: the others play on.
$('quit').onclick = () => { if (room) leaveRoom(); else toMenu(); };
addEventListener('resize', measureMenu);
for (const id of ['again', 'restart']) $(id).onclick = () => startRace();
$('resume').onclick = () => setMode('race');
/** Escape both frees the mouse and is a key, and which comes first depends on the browser. */
let freedAt = -1e9;
input.onRelease = () => { if (mode === 'race') { pause(); freedAt = performance.now(); } };
const pause = () => { if (mode === 'race') { input.clear(); setMode('paused'); } };
$('pause').onclick = pause;
const voice = new VoicePanel(settings), volume = new VolumePanel(sound, (level, muted) => voice.level(level, muted));
const settingsPage = $<HTMLDialogElement>('settings'), clouds = $<HTMLInputElement>('clouds');
$('settingsbutton').onclick = () => { pause(); settingsPage.showModal(); };
$('settingsclose').onclick = () => settingsPage.close();
settingsPage.addEventListener('click', (e) => { if (e.target === settingsPage) settingsPage.close(); });
// The game's shortcut keys must not act behind it.
settingsPage.addEventListener('keydown', (e) => e.stopPropagation());
clouds.checked = settings.clouds;
clouds.onchange = () => {
  settings.clouds = view.clouds = clouds.checked;
  saveSettings(settings);
};
// Browsers allow sound only after a click or key press, and may stop it again later.
for (const type of ['pointerup', 'keydown'] as const) addEventListener(type, () => { sound.start(); voice.start(); }, true);
addEventListener('keyup', (e) => { if (e.code === 'KeyV') voice.hold(false); });
addEventListener('keydown', (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement && !['radio', 'range'].includes(e.target.type)) return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (mode === 'paused') { if (performance.now() - freedAt > 300) setMode('race'); }
    else pause();
  } else if (e.code === 'KeyM') volume.toggleMute();
  else if (e.code === 'KeyN') volume.toggleMusic();
  else if (e.code === 'KeyV') voice.press();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  sound.setHidden(document.hidden);
});
// With friends the game goes on anyway, so looking at another window does not put the pause screen in the way.
addEventListener('blur', () => { if (!together()) pause(); });
document.body.classList.toggle('touch', input.touch);
addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  input.touch = true;
  document.body.classList.add('touch');
}, true);

/** Keeps a shared game running when the browser stops drawing this page, as it does for hidden and covered ones. */
let stopTicker: (() => void) | undefined;
let lastFrame = performance.now(), lastDrawn = 0;
function keepGoing() {
  const now = performance.now();
  if (!play || now - lastDrawn < 100) return;
  frame((now - lastFrame) / 1000, false);
  lastFrame = now;
}

/** `high` keeps it clear of the panels at the bottom, which are in use during a game. */
function toast(message: string, high = false) {
  $('toast').textContent = message;
  $('toast').classList.toggle('high', high);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
}
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const panel = new RoomPanel({ create: () => void create(), join: (code) => void join(code), leave: () => leaveRoom(), screen: (code) => watchOn(code) });

/** Turn this page into a big screen. There is no way back but to load it again. */
function watchOn(code: string) {
  view.menuInset = { left: 0, bottom: 0 };
  big = new BigScreen(code, view, {
    setUp: (start) => { newGame({ ...start, you: 0 }); return { game: running(), looks: shift ? customers().map((p) => p.look) : [] }; },
    idle: (dt) => {
      view.menuInset = { left: 0, bottom: 0 };
      view.render(prev, shift ?? world, 0, Math.min(dt, 0.1), me, 'orbit');
    },
    hear: (e) => {
      if (e.type === 'city') sound.news(e.kind);
      else if (e.type === 'finale') { sound.arrest(); sound.music.setHurry(true); }
      else if (e.type === 'wrecked') sound.explosion(0.7);
      else if (e.type === 'overboard') sound.plunge();
      else if (e.type === 'claim') sound.sale(true);
      else if (e.type === 'arrest') sound.arrest();
      else if (e.type === 'sabotage') sound.sabotage();
    },
    music: (name) => { sound.music.setHurry(false); void sound.music.play(name as TuneId, name !== 'menu'); },
  });
}

async function create() {
  panel.wait('Opening a room…');
  try {
    let opened: HostRoom | undefined;
    const { code, close } = await openRoom((link) => opened?.accept(link));
    const host = opened = new HostRoom(code, myProfile(), sharedOptions(), cleanProfile, close);
    host.onChange = showRoom;
    host.onScreen = (send) => {
      if (!(play instanceof HostPlay)) return undefined;
      send({ t: 'start', ...started, you: -1 });
      return play.show(send);
    };
    host.onInput = (place, keys) => { if (play instanceof HostPlay) play.receive(place, keys); };
    host.onLeave = (name, place) => {
      if (place < 0 || !(play instanceof HostPlay)) return;
      play.leave(place);
      toast(shift && !shift.mayhem ? `${name} left the game` : `${name} left. The computer drives on.`);
    };
    room = host;
    showRoom();
  } catch (error) {
    panel.gone((error as Error).message);
  }
}

async function join(code: string) {
  panel.wait('Looking for the room…');
  try {
    const link = await joinRoom(code), guest = new GuestRoom(code, myProfile(), link);
    guest.onChange = () => {
      room = guest;
      form.follow(guest.state!.shared);
      if (mode === 'menu') newGame();
      showRoom();
    };
    guest.onStart = (start) => {
      begin(start);
      crew = guest.state!.ids;
      play = new GuestPlay(running(), me, (m) => guest.send(m));
      // The page may have been in the background when the host started.
      if (document.hidden) pause();
    };
    guest.onSnap = (snap) => { if (play instanceof GuestPlay) play.receive(snap); };
    guest.onEnd = (reason) => leaveRoom(reason);
  } catch (error) {
    panel.gone((error as Error).message);
  }
  RoomPanel.forgetInvite();
}

function leaveRoom(reason = '') {
  room?.close();
  const wasGuest = room instanceof GuestRoom;
  room = null;
  if (wasGuest) form.restore();
  panel.gone(reason);
  if (reason && mode !== 'menu') toast(reason);
  showRoom();
  toMenu();
}

/** Tell the others about a change of driver, vehicle or, from the host, plans. */
function updateRoom() {
  if (room instanceof HostRoom) room.update(myProfile(), sharedOptions());
  else room?.update(myProfile());
}

/** Bring the menu and the buttons in line with whether there is a room. */
function showRoom() {
  const guest = room instanceof GuestRoom, state = room?.state;
  document.body.dataset.room = room?.role ?? 'none';
  if (room) stopTicker ??= startTicker(keepGoing);
  else {
    stopTicker?.();
    stopTicker = undefined;
  }
  voice.enter(room);
  if (room && state) panel.show(room.code, state, room.playing, room instanceof HostRoom ? room.watching : null);
  const start = $<HTMLButtonElement>('start'), again = $<HTMLButtonElement>('again');
  start.disabled = again.disabled = guest;
  start.textContent = guest ? `Waiting for ${state?.players[0].name ?? 'the host'} to start` : 'Zaplatit dopravu (600 Kč)';
  again.textContent = guest ? 'Waiting for the host' : 'Play again';
  $('setup').textContent = room ? 'Back to room' : 'Change setup';
  $('quit').textContent = room ? 'Leave' : 'Change setup';
  $('restart').hidden = !!room;
  $('goeson').hidden = !room;
  if (mode === 'menu') measureMenu();
}

const icons = view.productIcons(), portraits = view.portraits(PEOPLE.map((p) => p.look));
hud = new Hud(icons);
expressHud = new ExpressHud(icons);
const itemIcons = view.itemIcons();
slot = new ItemSlot(itemIcons);
pockets = new Pockets(itemIcons, MAYHEM.slots);
bounties = new BountyPanel(input);
const form = new OptionsForm($('options'), tracks, cities, portraits, profile.locker, (changed) => {
  if (changed === 'car') showBalance();
  // Picking one of the free colours takes the crate colour off.
  if (changed === 'color' && profile.locker.data.gear.paint) {
    profile.locker.wear('paint', null);
    form.dress(profile.locker.data.gear);
  }
  newGame();
  updateRoom();
  measureMenu();
  sound.music.prepare(cityTune());
});
const garage = new Garage(profile.locker, view, sound, showGear);
/** After a change of cosmetics or player. */
function showGear() {
  form.dress(profile.locker.data.gear);
  showBalance();
  if (mode === 'menu') newGame();
  updateRoom();
}
new ProfileView(profile, showGear);
form.dress(profile.locker.data.gear);
for (const id of ['opengarage', 'spend']) $(id).onclick = () => garage.open();
showBalance();
newGame();
setMode('menu');
$('loading').remove();
const invited = RoomPanel.invited();
if (invited && RoomPanel.onScreen()) watchOn(invited);
else if (invited) void join(invited);
sound.music.prepare(cityTune());

if (import.meta.env.DEV) {
  // Test hook: advance without a draw loop, optionally on autopilot.
  Object.assign(window, {
    game: {
      get world() { return world; }, get shift() { return shift; }, get city() { return city; }, get mode() { return mode; }, get me() { return me; }, get play() { return play; }, get room() { return room; }, profile, garage, voice, frame, startRace, view,
      run(ticks: number, auto = true, extra: Partial<CarInput> = {}) {
        for (let i = 0; i < ticks; i++) tick({ ...(auto ? shift ? driveCourier(shift, city, 0.8, me) : driveAi(world, me, track, { grip: 0.92, speed: 1, reaction: 10, greed: 1 }) : input.read()), ...extra });
        showHud();
      },
    },
  });
}

if (!location.search.includes('manual')) {
  view.renderer.setAnimationLoop(() => {
    const now = performance.now(), elapsed = Math.max(0, now - lastFrame) / 1000;
    lastFrame = lastDrawn = now;
    if (document.visibilityState === 'visible' && elapsed < 0.5) view.adaptQuality(elapsed);
    frame(elapsed);
  });
}
