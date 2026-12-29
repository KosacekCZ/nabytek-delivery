import * as THREE from 'three';
import { COSMETICS, worn, type Cosmetic } from '../game/cosmetics.ts';
import { angleDiff, forwardSpeed, type CarState } from '../sim/car.ts';
import { cityField, trackField } from '../sim/field.ts';
import { tierOf } from '../sim/drift.ts';
import { ITEM } from '../sim/items.ts';
import { BLACKOUT, isOn, STORM } from '../sim/cityEvents.ts';
import { OVERBOARD } from '../sim/overboard.ts';
import { hullOf, inTram, passenger, RIDE, VEHICLES } from '../sim/vehicles.ts';
import { RidesView } from './ridesView.ts';
import type { Track } from '../sim/track.ts';
import { City } from '../sim/city.ts';
import type { ExpressCar, ExpressWorld } from '../sim/express.ts';
import { watched, whereabouts, type Mayhem } from '../sim/mayhem.ts';
import { MayhemView } from './mayhemView.ts';
import type { TrafficCar } from '../sim/traffic.ts';
import type { Weather } from '../sim/weather.ts';
import type { World } from '../sim/world.ts';
import type { CarModel } from './carModel.ts';
import { carFor, onHead } from './driverCar.ts';
import { accessoryModel } from './accessories.ts';
import { Character } from './character.ts';
import { DeliveryView } from './deliveryView.ts';
import { furniture, furnitureMaterial } from './furniture.ts';
import { SkidMarks, Smoke } from './effects.ts';
import { buildEnvironment, CLOUDS, SIGNS } from './environment.ts';
import { ExpressView } from './expressView.ts';
import { itemModels, ItemsView, PUFF } from './itemsView.ts';
import { buildOpenCity } from './openCity.ts';
import { themeFor, type Theme } from './themes.ts';
import { Falling, weatherSurfaces } from './weather.ts';
import { Trail } from './trail.ts';
import { crateModel, Unboxing, wheelModel } from './unboxing.ts';

const SMOKE = 0xeef1f4, HEADLIGHTS = 170;
/** Share of the light left in a blackout, and how near the fog of a snowstorm is. */
const DIM = 0.22, WHITEOUT: [number, number] = [18, 120];
/** Sparks of a drift by how much it is charged. */
const SPARKS = [0x6fd6ff, 0xffa02e, 0xd96bff].map((c) => new THREE.Color(c));
const rear = new THREE.Vector3(), across = new THREE.Vector3();

/** What the last tick started from, for blending between ticks. */
export interface Before { cars: CarState[]; traffic: TrafficCar[]; mayhem?: Mayhem | null }

/** The vehicle that a player drives, as the camera sees it. */
interface Seat { root: THREE.Object3D; height: number; body: CarState; van?: CarModel; /** How far behind it the camera stays, if not as usual. */ near?: number }

/** Draws a World or an ExpressWorld. Reads simulation state and never writes to it. */
export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1800);
  /** Part of the window the title screen's options cover, in pixels. */
  menuInset = { left: 0, bottom: 0 };
  private scene!: THREE.Scene;
  private sun!: THREE.DirectionalLight;
  private dust = new THREE.Color();
  private models: CarModel[] = [];
  /** Coloured trails, for the vehicles that have one. */
  private trails: (Trail | undefined)[] = [];
  /** The player's driver, standing by the car on the title screen. */
  private host?: Character;
  private lastSpeed: Record<string, number> = {};
  /** Stands for the front of a tram that a player drives. */
  private cab = new THREE.Object3D();
  private smoke!: Smoke;
  private skids!: SkidMarks;
  /** The one that belongs to the loaded level is set. */
  private delivery?: DeliveryView;
  private express?: ExpressView;
  private mayhem?: MayhemView;
  private items!: ItemsView;
  /** Set when it rains or snows. */
  private falling?: Falling;
  /** Snow of a passing storm, and how far that and a blackout have come, 0 to 1. */
  private storm?: Falling;
  private stormy = 0;
  private dark = 0;
  private rides?: RidesView;
  private crate?: Unboxing;
  private animateScenery!: (t: number) => void;
  private cloudy = true;
  /** For replays: how far round the vehicle the camera stands, from behind it. Null for the usual view. */
  crane: number | null = null;
  private arm = 9;
  /** Turned further by this much to get clear of houses. Chosen anew for each clip. */
  private bend: number | null = null;
  /** The heading the camera looks along. */
  yaw = 0;
  /** How far behind someone on foot the camera is. */
  private back = 5;
  private shake = 0;
  private time = 0;
  private slowFrames = 0;
  private ratio = Math.min(devicePixelRatio, 2);
  private level!: Track | City;
  private theme!: Theme;
  /** The player's headlights, at night. */
  private beam?: THREE.SpotLight;
  private smokeColor = new THREE.Color();
  private water = new THREE.Color();
  private soot = new THREE.Color(0x1c1a1a);
  private fire = new THREE.Color(0xff8a2b);
  /** Smoothed nose-up angle per vehicle, for jumps. */
  private pitch: Record<string, number> = {};
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Head-and-shoulders pictures of the drivers, as data URLs. */
  portraits(looks: string[], size = 160) {
    return this.pictures(looks.map((look) => new Character(look, false).root), size, [0.55, 0.42, 2.35], [0, 0.3, 0], 0x8fd6ee);
  }

  /** Pictures of each CATALOG product on a transparent ground, as data URLs. */
  productIcons(size = 112) {
    return this.pictures(furniture.map((geo) => new THREE.Mesh(geo, furnitureMaterial)), size, [3.6, 3.1, 5.6], [0, 0.95, 0], null);
  }

  /** Pictures of each of ITEMS, like the products. */
  itemIcons(size = 128) {
    return this.pictures(itemModels(), size, [2.2, 2.6, 6.2], [0, 0.95, 0], null);
  }

  /** Pictures of a closed crate, and by id of everything in it but flames and trails. */
  cosmeticIcons(size = 200) {
    const shown = COSMETICS.filter((c) => c.kind !== 'flame' && c.kind !== 'trail'), subjects = shown.map((c) => {
      if (c.kind === 'rim') return wheelModel(c.model, 1.25, 0.95);
      if (c.kind === 'hat' || c.kind === 'glasses') {
        const thing = accessoryModel(c.kind, c.model, 1.45);
        thing.position.y = 0.95;
        thing.rotation.y = 0.42;
        return thing;
      }
      const car = carFor({ kind: 'human', name: '', look: 'fringe', color: 0, model: 0, skill: 0, gear: { [c.kind]: c.id } });
      car.tag.sprite.visible = car.driver.root.visible = false;
      car.root.scale.setScalar(0.62);
      car.root.position.y = 0.4;
      car.root.rotation.y = -0.25;
      return car.root;
    });
    const [crate, ...urls] = this.pictures([crateModel(1.1).root, ...subjects], size, [3.6, 3.1, 5.6], [0, 0.95, 0], null);
    return { crate, items: new Map(shown.map((c, i) => [c.id, urls[i]])) };
  }

  /** Play the opening of a crate in place of the game. Ends with `closeCrate`. */
  openCrate(item: Cosmetic, on: Pick<Unboxing, 'onCue'>) {
    this.closeCrate();
    this.crate = new Unboxing(item, this.calm);
    this.crate.onCue = on.onCue;
  }
  skipCrate() { this.crate?.skip(); }
  closeCrate() {
    this.crate?.dispose();
    this.crate = undefined;
  }
  /** Draws the crate being opened. Returns false if there is none. */
  renderCrate(dt: number) {
    if (!this.crate) return false;
    this.crate.update(dt);
    this.crate.render(this.renderer, this.camera.aspect);
    return true;
  }

  private pictures(subjects: THREE.Object3D[], size: number, from: [number, number, number], to: [number, number, number], background: number | null) {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 0.1, 20), key = new THREE.DirectionalLight(0xffffff, 2.4);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(size, size, false);
    if (background !== null) scene.background = new THREE.Color(background);
    key.position.set(1, 1.5, 2);
    scene.add(key, new THREE.HemisphereLight(0xffffff, 0xd8c0a8, 2.1));
    camera.position.set(...from);
    camera.lookAt(...to);
    const urls = subjects.map((o) => {
      scene.add(o);
      renderer.render(scene, camera);
      scene.remove(o);
      return renderer.domElement.toDataURL();
    });
    renderer.dispose();
    renderer.forceContextLoss();
    return urls;
  }

  /** Swap in the scenery for a race track or an open city, by day or night. */
  load(level: Track | City, night = false, weather: Weather = 'clear') {
    if (this.level === level && this.theme.night === night && this.theme.weather === weather) return;
    if (this.scene) this.unload();
    this.level = level;
    const theme = this.theme = themeFor(level.map.id, night, weather);
    this.scene = new THREE.Scene();
    // Smoke and dust are drawn unlit, so darken them here.
    this.dust.set(theme.dust).multiplyScalar(night ? 0.3 : 1);
    this.smokeColor.set(SMOKE).multiplyScalar(night ? 0.4 : 1);
    this.water.set(0xd6efff).multiplyScalar(night ? 0.45 : 1);
    // Goods to pick up have to stand out in the dark.
    furnitureMaterial.color.setScalar(night ? 1.7 : 1);
    this.sun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
    this.scene.add(new THREE.HemisphereLight(theme.hemi.sky, theme.hemi.ground, theme.hemi.intensity), this.sun, this.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.05;
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -70;
    cam.right = cam.top = 70;
    cam.near = 1; cam.far = 340;
    this.animateScenery = level instanceof City ? buildOpenCity(this.scene, level, theme) : buildEnvironment(this.scene, level, theme, this.renderer.capabilities.getMaxAnisotropy());
    this.clouds = this.cloudy;
    weatherSurfaces(this.scene, theme);
    this.falling = weather === 'clear' ? undefined : new Falling(this.scene, weather, night, this.calm ? 0.35 : 1);
    this.smoke = new Smoke(this.scene);
    this.skids = new SkidMarks(this.scene, weather === 'snow');
    this.delivery = level instanceof City ? undefined : new DeliveryView(this.scene, level);
    this.express = level instanceof City ? new ExpressView(this.scene, level, night) : undefined;
    this.items = new ItemsView(this.scene, level instanceof City ? cityField(level) : trackField(level), (x, z) => (level instanceof City ? level.ground(x, z) : level.height(x, z)), theme);
    this.beam = undefined;
    // In an open city also by day, for a blackout.
    if (night || level instanceof City) {
      this.beam = new THREE.SpotLight(0xfff0d0, night ? HEADLIGHTS : 0, 90, 0.42, 0.9, 1);
      this.scene.add(this.beam, this.beam.target);
    }
  }

  /** Clouds can be switched off, as some browsers draw them wrongly. */
  set clouds(on: boolean) {
    this.cloudy = on;
    const mesh = this.scene?.getObjectByName(CLOUDS);
    if (mesh) mesh.visible = on;
  }

  private unload() {
    this.storm = undefined;
    this.stormy = this.dark = 0;
    this.rides?.dispose();
    this.rides = undefined;
    this.host?.dispose();
    this.mayhem?.dispose();
    this.mayhem = undefined;
    this.models.forEach((m) => m.dispose());
    this.models = [];
    this.trails.forEach((t) => t?.dispose());
    this.trails = [];
    this.sun.shadow.map?.dispose();
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return;
      if (o instanceof THREE.InstancedMesh) o.dispose();
      o.geometry.dispose();
      for (const material of [o.material].flat()) {
        material.map?.dispose();
        material.emissiveMap?.dispose();
        material.dispose();
      }
    });
  }

  private resize() {
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Call when a new race or shift starts. `customers` are the looks of the people who order. */
  reset(world: World | ExpressWorld, focus: number, customers: string[] = []) {
    for (const m of this.models) m.dispose();
    this.models = world.drivers.map((d) => carFor(d, this.theme.night));
    this.models.forEach((m) => this.scene.add(m.root));
    this.trails.forEach((t) => t?.dispose());
    this.trails = world.drivers.map((d) => {
      const item = worn(d.gear, 'trail');
      if (!item) return undefined;
      const trail = new Trail(item.value);
      this.scene.add(trail.mesh);
      return trail;
    });
    this.host?.dispose();
    this.host = new Character(world.drivers[focus].look, false, onHead(world.drivers[focus]));
    this.scene.add(this.host.root);
    this.lastSpeed = {};
    this.yaw = world.cars[focus].heading;
    this.shake = 0;
    this.bend = null;
    this.smoke.clear();
    this.skids.clear();
    this.pitch = {};
    this.delivery?.reset();
    if (this.delivery) {
      const { drift } = (world as World).settings;
      this.scene.traverse((o) => { if (o.name === SIGNS.race || o.name === SIGNS.drift) o.visible = (o.name === SIGNS.drift) === drift; });
    }
    this.express?.reset(customers, world.drivers.length);
    this.mayhem?.dispose();
    this.rides?.dispose();
    this.rides = 'mayhem' in world && world.mayhem ? new RidesView(this.scene, this.theme.night) : undefined;
    this.mayhem = 'mayhem' in world && world.mayhem ? new MayhemView(this.scene, this.level as City, world as ExpressWorld & { mayhem: Mayhem }, this.theme.night) : undefined;
  }

  /** `look` is where a player on foot turned the camera. `alpha` blends from the previous tick to the current one; `dt` is 0 while paused. */
  render(before: Before, world: World | ExpressWorld, alpha: number, dt: number, focus: number, mode: 'orbit' | 'chase', look: { yaw: number; pitch: number } | null = null) {
    this.time += dt;
    this.animateScenery(this.time);
    this.host!.root.visible = mode === 'orbit';
    const seats = 'mayhem' in world && world.mayhem ? this.placeRides(before, world as ExpressWorld & { mayhem: Mayhem }, alpha, dt) : undefined;
    if (!seats) world.cars.forEach((car, i) => {
      this.placeCar(this.models[i], `${i}`, before.cars[i], car, alpha, dt);
      this.models[i].carry(car.load);
    });
    if (!seats || mode === 'orbit') this.models.forEach((m, i) => { m.root.visible = mode === 'chase' || i === focus; });
    if (!seats || mode === 'orbit') this.models[focus].driver.root.visible = mode === 'chase';
    const mayhem = 'mayhem' in world ? world.mayhem : null, eye = mayhem ? watched(world as ExpressWorld, focus) : focus, onFoot = !!mayhem?.players[eye].out;
    if (mayhem) {
      this.mayhem!.update(before.mayhem, world as ExpressWorld & { mayhem: Mayhem }, alpha, this.time, dt, seats!);
      this.splashes(world as ExpressWorld & { mayhem: Mayhem }, dt);
    }
    const seat = seats?.[eye], target = onFoot ? this.mayhem!.places[eye] : seat?.root.position ?? this.models[eye].root.position;
    if ('traffic' in world) this.express?.update(focus, before.traffic, world, alpha, this.time, target);
    else this.delivery?.update(world, focus, this.time);
    this.items.update(world, alpha, this.time, dt, target, (x, y, z, up, puff) => {
      const [color, thick] = puff === PUFF.soot ? [this.soot, 0.6] as const : puff === PUFF.fire ? [this.fire, 0.75] as const : puff === PUFF.dust ? [this.smokeColor, 0.5] as const : [this.water, 0.5] as const;
      this.smoke.emit(x, y, z, color, thick, up);
    });
    this.smoke.update(dt);

    if (mode === 'orbit') this.showcase(world.cars[focus], target);
    else if (this.crane !== null) this.film(target, this.crane, dt, world.cars[eye].index);
    else if (onFoot && eye === focus && look) this.follow(target, look, whereabouts(world as ExpressWorld, eye), dt);
    else if (onFoot) this.chase({ ...world.cars[eye], ...whereabouts(world as ExpressWorld, eye), hop: 0, turbo: 0, boosting: false }, target, dt, 1.5, 5.2);
    else if (seat) this.chase(seat.body, target, dt, seat.height, seat.near);
    else this.chase(world.cars[eye], target, dt, this.models[eye].height);

    if (mayhem) this.mayhem!.label(world as ExpressWorld & { mayhem: Mayhem }, seats!, eye, this.camera, mode === 'chase');
    this.models.forEach((m, i) => {
      m.tag.sprite.visible = mode === 'chase' && !mayhem && (!this.express || i !== eye);
      m.tag.fit(this.camera);
    });

    this.sun.target.position.copy(target);
    this.sun.position.set(...this.theme.sun.dir).normalize().multiplyScalar(155).add(target);
    if (this.beam) {
      const root = onFoot ? undefined : seat?.root ?? this.models[eye].root;
      if (root) {
        root.updateMatrixWorld();
        root.localToWorld(this.beam.position.set(0, 3.2, 1));
        root.localToWorld(this.beam.target.position.set(0, 0, 26));
      } else {
        // A torch, where the camera looks
        const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
        this.beam.position.set(target.x, target.y + 2.2, target.z);
        this.beam.target.position.set(target.x + fx * 18, target.y, target.z + fz * 18);
      }
    }
    this.mood(mode === 'chase' ? mayhem : null, target, dt);
    this.falling?.update(this.camera, target, dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Fade a blackout and a snowstorm in and out. */
  private mood(mayhem: Mayhem | null, target: THREE.Vector3, dt: number) {
    const towards = (v: number, on: boolean) => Math.max(0, Math.min(1, v + (on ? dt : -dt) / 1.5));
    this.dark = mayhem ? towards(this.dark, isOn(mayhem, BLACKOUT)) : 0;
    this.stormy = mayhem ? towards(this.stormy, isOn(mayhem, STORM)) : 0;
    const light = 1 - this.dark * (1 - DIM * (this.theme.night ? 1.4 : 1)), base = this.theme.night ? 1 : 0;
    this.renderer.toneMappingExposure = 1.05 * light;
    // The headlights make up for it.
    if (this.beam) this.beam.intensity = HEADLIGHTS * Math.max(base, this.dark * 5);
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog && this.level instanceof City) {
      const [near, far] = this.theme.fog;
      fog.near = near + (WHITEOUT[0] - near) * this.stormy;
      fog.far = far + (WHITEOUT[1] - far) * this.stormy;
    }
    if (this.stormy && !this.storm) this.storm = new Falling(this.scene, 'snow', this.theme.night, this.calm ? 0.35 : 1);
    if (this.storm) this.storm.visible = this.stormy > 0.1;
    if (this.stormy) this.storm!.update(this.camera, target, dt);
  }

  /** Drop resolution on machines that can't hold the frame rate. Give it real frame times. */
  adaptQuality(frame: number) {
    this.slowFrames = Math.max(0, this.slowFrames + (frame > 0.024 ? 1 : -1));
    if (this.slowFrames > 60 && this.ratio > 0.75) {
      this.ratio = Math.max(0.75, this.ratio * 0.8);
      this.slowFrames = 0;
      this.falling?.thin();
      this.storm?.thin();
      this.resize();
    }
  }

  /** Put every vehicle of a game of Mayhem where it is, with whoever sits in it. Returns the one that each player drives. */
  private placeRides(before: Before, world: ExpressWorld & { mayhem: Mayhem }, alpha: number, dt: number) {
    const { models } = this, rides = this.rides!, { players, parked, sinking } = world.mayhem, used = new Set<number>(), seats: (Seat | undefined)[] = [];
    rides.begin();
    const put = (key: string, ride: number, paint: number, hull: number, was: CarState | undefined, car: CarState) => {
      // Someone who has just changed vehicles did not fly there.
      const from = was && Math.hypot(was.x - car.x, was.z - car.z) < 5 ? was : car, van = ride < RIDE.car ? models[ride] : undefined, other = van ? undefined : rides.take(key, ride, paint);
      if (van) {
        used.add(ride);
        van.root.visible = true;
        van.carry(car.load);
        this.placeCar(van, `${ride}`, from, car, alpha, dt);
      } else {
        other!.carry(car.load);
        this.placeCar(other!, key, from, car, alpha, dt);
      }
      const root = (van ?? other!).root, on = key[0] === 'd' && !players[Number(key.slice(1))].out;
      if (ride === RIDE.heli) {
        other!.turn(dt, on);
        // Nose down to go forward, and into the turn
        if ((car as ExpressCar).air) root.rotation.set(forwardSpeed(car) * 0.011, root.rotation.y, car.steer * 0.22, 'YXZ');
      }
      const { x, y, z } = root.position, worn = 1 - hull / VEHICLES.smoking;
      if (hull > 0 && hull < hullOf(ride) && worn > 0 && Math.random() < dt * (6 + worn * 26)) this.smoke.emit(x + Math.sin(car.heading) * 1.6, y + 1.2, z + Math.cos(car.heading) * 1.6, worn > 0.5 ? this.soot : this.smokeColor, 0.3 + worn * 0.35, 1.2);
      return { root: (van ?? other!).root, height: (van ?? other!).height, body: car, van, other, near: ride === RIDE.heli ? 12 : ride === RIDE.tank ? 9.5 : undefined };
    };
    // Everyone sits in their own van again, unless they are found elsewhere below.
    models.forEach((m) => { m.driver.root.visible = false; });
    players.forEach((p, i) => {
      if (inTram(p)) {
        const t = world.trams[p.ride - RIDE.tram], at = (this.level as City).tram!.pose(t.s - 4 - t.v * (1 - alpha) / 60);
        this.cab.position.set(at.x, this.level.height(at.x, at.z), at.z);
        this.cab.rotation.set(0, at.heading, 0);
        seats[i] = { root: this.cab, height: 3.4, body: { ...world.cars[i], x: at.x, z: at.z, heading: at.heading, vx: p.vx, vz: p.vz, slip: 0, impact: 0, hop: 0, turbo: 0, boosting: false }, near: 15 };
        return;
      }
      if (p.ride < 0) return;
      const seat = seats[i] = put(`d${i}`, p.ride, p.paint, p.hull, before.cars[i], world.cars[i]), beside = passenger(world.mayhem, i);
      if (!p.out && !p.arrested) seat.other?.board(models[i].driver);
      if (p.ride === RIDE.tank && world.tick - p.fired < 7) {
        const { x, y, z } = seat.root.position, h = world.cars[i].heading;
        for (let k = 0; k < 3; k++) this.smoke.emit(x + Math.sin(h) * (4.2 + k * 0.6), y + 1.75, z + Math.cos(h) * (4.2 + k * 0.6), k ? this.smokeColor : this.fire, 0.8, 0.5);
      }
      seat.van?.board(p.out || p.arrested ? undefined : models[i].driver, beside >= 0 ? models[beside].driver : undefined);
    });
    for (const v of parked) put(`p${v.id}`, v.ride, v.paint, v.hull, before.mayhem?.parked.find((o) => o.id === v.id)?.car, v.car);
    for (const v of sinking) put(`s${v.id}`, v.ride, v.paint, 0, before.mayhem?.sinking.find((o) => o.id === v.id)?.car, v.car);
    models.forEach((m, i) => { if (!used.has(i)) m.root.visible = false; });
    rides.sweep();
    return seats;
  }

  /** Water thrown up round whoever and whatever has just hit it. */
  private splashes({ mayhem }: { mayhem: Mayhem }, dt: number) {
    const { river } = (this.level as City).layout;
    if (!river) return;
    const top = river.level - OVERBOARD.water, wet = [...mayhem.sinking.map((v) => ({ ...v.car, big: 3 })), ...mayhem.players.filter((p) => p.wet).map((p) => ({ ...p, big: 1 }))];
    for (const o of wet) {
      if (o.y > top + 0.1 || o.y < top - 2.5) continue;
      const v = Math.hypot(o.vx, o.vz);
      for (let k = 0; k < o.big * 2; k++) if (Math.random() < dt * (8 + v * 9)) this.smoke.emit(o.x + (Math.random() - 0.5) * (1 + o.big), top + 0.4, o.z + (Math.random() - 0.5) * (1 + o.big), this.water, 0.7, 1 + v * 0.8);
    }
  }

  /** `key` tells the vehicles apart from frame to frame. Only a van has wheels that turn, and a trail. */
  private placeCar(m: CarModel | { root: THREE.Object3D; height: number }, key: string, a: CarState, b: CarState, alpha: number, dt: number) {
    const mix = (p: number, q: number) => p + (q - p) * alpha;
    const ground = (gx: number, gz: number) => this.level.height(gx, gz);
    const x = mix(a.x, b.x), z = mix(a.z, b.z), heading = a.heading + angleDiff(b.heading, a.heading) * alpha;
    const fx = Math.sin(heading), fz = Math.cos(heading), air = 'air' in b, flat = air ? 0.07 : 0.03;
    const y = (air ? mix((a as ExpressCar).y, (b as ExpressCar).y) : ground(x, z) + mix(a.hop, b.hop)) + flat;
    const front = ground(x + fx * 1.3, z + fz * 1.3), back = ground(x - fx * 1.3, z - fz * 1.3);
    const left = ground(x + fz * 0.9, z - fx * 0.9), right = ground(x - fz * 0.9, z + fx * 0.9);
    m.root.position.set(x, y, z);
    let nose = Math.atan2(front - back, 2.6);
    if (air) {
      // In the open city the ground can drop away: follow the climb rate, and ease into it.
      const { vx, vz, vy } = b as ExpressCar, speed = Math.hypot(vx, vz);
      const climb = speed > 4 ? Math.max(-0.3, Math.min(0.3, Math.atan2(vy, speed) * Math.sign(forwardSpeed(b)))) : nose;
      nose = this.pitch[key] = (this.pitch[key] ?? 0) + (climb - (this.pitch[key] ?? 0)) * (1 - Math.exp(-12 * dt));
    }
    if (b.hop > 0) nose += Math.max(-0.25, Math.min(0.25, b.hopV * 0.025));
    // A spin on a banana peel is for show: once round, slowing down, while the van slides on.
    const unspun = Math.max(0, b.spin ? b.spin + 1 - alpha : 0) / ITEM.spin;
    m.root.rotation.set(-nose, heading + unspun * unspun * Math.PI * 2, Math.atan2(left - right, 1.8), 'YXZ');
    // An e-scooter leaves no tracks worth mentioning, and a helicopter none.
    if (dt === 0 || 'ride' in m && ((m as { ride?: number }).ride === RIDE.scooter || (m as { ride?: number }).ride === RIDE.heli)) return;

    const v = forwardSpeed(b), accel = (v - (this.lastSpeed[key] ?? 0)) / dt;
    this.lastSpeed[key] = v;
    const grip = Math.min(1, Math.abs(v) / 20);
    if ('animate' in m) this.trails[Number(key)]?.update(rear.set(x - fx * 1.6, y, z - fz * 1.6), across.set(-fz, 0, fx), Math.hypot(b.vx, b.vz), dt);
    if ('animate' in m) m.animate(dt, v, b.steer, -b.steer * 0.055 * grip, Math.max(-0.035, Math.min(0.035, -accel * 0.0012)), accel < -14, b.boosting || b.burst > 0, b.turbo > 0);

    const flying = b.hop > 0 || air && (b as ExpressCar).air > 0, sliding = !flying && (Math.abs(b.slip) > 5 || b.spin > 0) && Math.abs(v) > 8, dusty = b.offroad && Math.abs(v) > 6, { weather } = this.theme, tier = b.slide ? tierOf(b.charge) : 0;
    for (const side of [0.9, -0.9]) {
      const wx = x - fx * 1.3 + fz * side, wz = z - fz * 1.3 - fx * side, wy = ground(wx, wz);
      // Every wheel leaves a rut in snow.
      if ((sliding || weather === 'snow' && !flying && Math.abs(v) > 1) && !b.offroad) this.skids.mark(`${key}${side}`, new THREE.Vector3(wx, wy, wz), fz, -fx);
      else this.skids.lift(`${key}${side}`);
      if (tier && Math.random() < dt * 40) this.smoke.emit(wx, wy + 0.2, wz, SPARKS[tier - 1], 0.9, 1);
      if ((sliding || dusty) && Math.random() < dt * 28) this.smoke.emit(wx, wy + 0.25, wz, dusty ? this.dust : this.smokeColor, dusty ? 0.5 : 0.35);
      else if (weather !== 'clear' && !flying && v > 14 && Math.random() < dt * v * 0.3) this.smoke.emit(wx, wy + 0.15, wz, weather === 'rain' ? this.water : this.dust, weather === 'rain' ? 0.2 : 0.26);
    }
  }

  private chase(car: CarState, target: THREE.Vector3, dt: number, roof: number, near = 6.8) {
    if (this.camera.view?.enabled) this.camera.clearViewOffset();
    const speed = Math.hypot(car.vx, car.vz), v = forwardSpeed(car);
    // Trail between nose and travel direction, so a drift shows the side of the car.
    const travel = v > 6 ? Math.atan2(car.vx, car.vz) : car.heading;
    const aim = car.heading + angleDiff(travel, car.heading) * (car.slide ? 0.75 : 0.55);
    this.yaw += angleDiff(aim, this.yaw) * (1 - Math.exp(-7 * dt));
    const portrait = this.camera.aspect < 1;
    const back = (portrait ? near + 2.2 : near) + speed * 0.018, up = (portrait ? 3 : 1.9) + roof;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const x = target.x - fx * back, z = target.z - fz * back;
    // Stay lower than a van that a hydrant throws up, so that the jump shows.
    this.camera.position.set(x, Math.max(target.y - car.hop * 0.6 + up, this.level.height(x, z) + 1.4), z);
    this.shake = Math.max(this.shake * Math.exp(-7 * dt), this.calm ? 0 : Math.min(0.5, car.impact * 0.03));
    if (dt > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
    }
    this.camera.lookAt(target.x + fx * 7, target.y + 0.35 + roof * 0.6, target.z + fz * 7);
    const fov = (portrait ? 68 : 60) + (this.calm ? 0 : Math.min(speed, 64) * 0.2 + (car.turbo ? 12 : car.boosting ? 5 : car.burst ? 7 : 0));
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-5 * dt));
      this.camera.updateProjectionMatrix();
    }
  }

  /** Behind someone on foot, wherever they look, and no further back than the houses allow. */
  private follow(target: THREE.Vector3, { yaw, pitch }: { yaw: number; pitch: number }, { vx, vz, wet }: { vx: number; vz: number; wet?: number }, dt: number) {
    if (this.camera.view?.enabled) this.camera.clearViewOffset();
    this.yaw = yaw;
    const fx = Math.sin(yaw) * Math.cos(pitch), fz = Math.cos(yaw) * Math.cos(pitch), top = target.y + (wet ? 1 : 2.1), field = cityField(this.level as City), free = (d: number) => {
      const at = { x: target.x - fx * d, z: target.z - fz * d, heading: 0, vx: 0, vz: 0, impact: 0 }, { x, z } = at;
      field.confine(at as never, 0.3);
      return Math.hypot(at.x - x, at.z - z) < 0.01;
    };
    // Out on the river there is nothing in the way.
    let back = wet ? 7 : 0.8;
    while (!wet && back < 5.4 && free(back + 0.4)) back += 0.4;
    this.back += (back - this.back) * (back < this.back ? 1 : 1 - Math.exp(-6 * dt));
    const x = target.x - fx * this.back, z = target.z - fz * this.back;
    const surface = wet ? (this.level as City).layout.river!.level - OVERBOARD.water + 1 : this.level.height(x, z) + 0.4;
    this.camera.position.set(x, Math.max(top + Math.sin(pitch) * this.back, surface) + (wet ? 1.2 : 0), z);
    this.camera.lookAt(target.x + fx * (wet ? 0 : 4), top - Math.sin(pitch) * 4 * (wet ? 0 : 1), target.z + fz * (wet ? 0 : 4));
    const fov = (this.camera.aspect < 1 ? 70 : 62) + (this.calm ? 0 : Math.min(8, Math.hypot(vx, vz) * 0.4));
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-5 * dt));
    this.camera.updateProjectionMatrix();
  }

  /** From the side, for a replay, as far off as the houses allow and in the part of the window that is free. `index` is where on a track that is. */
  private film(target: THREE.Vector3, turn: number, dt: number, index: number) {
    const field = this.level instanceof City ? cityField(this.level) : trackField(this.level), free = (way: number, d: number) => {
      const at = { x: target.x + Math.sin(way) * d, z: target.z + Math.cos(way) * d, heading: 0, vx: 0, vz: 0, impact: 0, at: index }, { x, z } = at;
      field.confine(at as never, 0.5);
      return Math.hypot(at.x - x, at.z - z) < 0.01;
    };
    const reach = (way: number) => { let d = 5.5; while (d < 11 && free(way, d + 0.5)) d += 0.5; return d; };
    if (this.bend === null) {
      const ways = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI], room = ways.map((w) => reach(turn + w));
      this.bend = ways[room.indexOf(Math.max(...room))];
      this.arm = Math.max(...room);
    }
    turn += this.bend;
    const arm = reach(turn), sx = Math.sin(turn), sz = Math.cos(turn);
    this.arm += (arm - this.arm) * (dt > 0 ? 1 - Math.exp(-4 * dt) : 1);
    this.yaw = turn + Math.PI;
    const x = target.x + sx * this.arm, z = target.z + sz * this.arm, w = innerWidth, h = innerHeight, { left, bottom } = this.menuInset;
    this.camera.position.set(x, Math.max(target.y, this.level.height(x, z)) + 3 + (11 - this.arm) * 0.35, z);
    this.camera.lookAt(target.x, target.y + 1, target.z);
    this.camera.fov = 52;
    this.camera.setViewOffset(w, h, -left / 2, bottom / 2, w, h);
    this.camera.updateProjectionMatrix();
  }

  /** Title-screen shot: circle the player's car, centred in the space the options leave free. */
  private showcase(car: CarState, target: THREE.Vector3) {
    const host = this.host!, hx = Math.sin(car.heading), hz = Math.cos(car.heading), side = 1.2, ahead = 2.9;
    const x = target.x + hx * ahead + hz * side, z = target.z + hz * ahead - hx * side;
    const bounce = this.calm ? 0 : Math.abs(Math.sin(this.time * 2.4)) * 0.035;
    host.root.position.set(x, this.level.height(x, z) + 0.03 + Character.NECK_HEIGHT + bounce, z);
    host.root.rotation.y = car.heading + 0.8;
    host.head.rotation.z = this.calm ? 0 : Math.sin(this.time * 1.2) * 0.07;

    const w = innerWidth, h = innerHeight, { left, bottom } = this.menuInset;
    const free = Math.min((w - left) / Math.max(h - bottom, 1), 1.5), fill = (h - bottom) / h;
    const angle = car.heading + (this.calm ? 0.95 : 0.95 + Math.sin(this.time * 0.22) * 0.55);
    // Widen the lens rather than back away, or the camera ends up inside the trackside scenery.
    const r = 9.4, zoom = Math.min(1, free / 1.25) * fill;
    this.camera.position.set(target.x + Math.sin(angle) * r, target.y + 1 + r * 0.2, target.z + Math.cos(angle) * r);
    this.camera.lookAt(target.x, target.y + 1.05, target.z);
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(21)) / zoom));
    this.camera.setViewOffset(w, h, -left / 2, bottom / 2, w, h);
  }
}
