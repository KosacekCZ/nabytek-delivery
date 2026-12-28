export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const COUNTDOWN_TICKS = 3 * TICK_RATE;

export const TRACK = {
  sampleStep: 2,
  halfWidth: 7,
  /** Lateral distance from the centreline at which cars hit the barrier. */
  wall: 11,
  /** Roundabouts: how much wider the road is there, and the solid island in the middle. */
  round: 15,
  island: 8,
};

/** Checkpoints per lap. The last one is the start line. */
export const CHECKPOINTS = 5;

export const PICKUP = {
  /** Share of the shop price that a piece sells for in a race, so that a race of one lap earns one to two crates. */
  saleShare: 0.6,
  /** Metres between rows of furniture. */
  spacing: 46,
  reachAlong: 2.6,
  reachAcross: 1.75,
  respawnTicks: 14 * TICK_RATE,
  /** Boost given to a car that reaches a checkpoint after someone else has sold there. */
  lateBoost: 0.5,
  /** Time the seller spends unloading, and the speed it is held to. This lets the others catch up. */
  unloadTicks: 1.5 * TICK_RATE,
  unloadSpeed: 22,
};

export const CAR = {
  accel: 21,
  brake: 36,
  reverseAccel: 12,
  reverseMax: 12,
  topSpeed: 52,
  boostTopSpeed: 64,
  boostAccel: 15,
  drag: 0.12,
  grassTopSpeed: 25,
  grassDrag: 20,
  /** Peak lateral acceleration, which sets the cornering radius at speed. */
  latGrip: 26,
  minRadius: 7,
  maxYaw: 2.3,
  /** Rate at which sideways velocity is scrubbed off (1/s). */
  gripRate: 9,
  driftGripRate: 2.6,
  driftYaw: 1.6,
  /** Share of scrubbed sideways energy returned as forward speed in a drift. */
  driftKeep: 0.6,
  steerRate: 9,
  boostDrain: 0.42,
  boostRegen: 0.035,
  driftCharge: 0.4,
  halfWidth: 1.05,
  halfLength: 2.15,
};

/** The rush of a super nitro, which leaves the boost gauge alone. */
export const TURBO = { topSpeed: 80, accel: 42 };
/** Share of grip left on oil. */
export const OIL_GRIP = 0.3;
/** Being thrown into the air by a hydrant: 9.8 m/s against this gravity is about 2 m up. */
export const HOP = { launch: 9.8, gravity: 24 };

/** Handling of a vehicle, as multiples of the CAR values, and how many pieces of furniture it holds. */
export interface CarSpec { id: string; name: string; topSpeed: number; accel: number; grip: number; charge: number; capacity: number }
/** One that players can pick, and what it costs to unlock. */
export interface VanSpec extends CarSpec { price: number }
export const CAR_SPECS: VanSpec[] = [
  { id: 'courier', name: 'Courier', topSpeed: 1, accel: 1, grip: 1, charge: 1, capacity: 5, price: 0 },
  { id: 'hauler', name: 'Hauler', topSpeed: 1.035, accel: 1.06, grip: 0.92, charge: 1.1, capacity: 5, price: 50000 },
  { id: 'camper', name: 'Camper', topSpeed: 0.975, accel: 1.14, grip: 1.03, charge: 1.3, capacity: 6, price: 50000 },
  { id: 'scout', name: 'Scout', topSpeed: 1, accel: 0.96, grip: 1.06, charge: 0.6, capacity: 4, price: 50000 },
];

/**
 * An AI driver: share of the vehicle's grip and top speed it uses, start reaction in ticks,
 * and `greed`, the share of furniture it goes out of its way for.
 */
export interface Skill { grip: number; speed: number; reaction: number; greed: number }

/**
 * Each level lists one skill per rival. `catchUp` and `ease` shift pace by the gap to the nearest human.
 * `share` is how strongly a rival reacts to having won more or fewer checkpoints than the others.
 */
export interface Difficulty { id: string; name: string; skills: Skill[]; catchUp: number; ease: number; share: number }
export const DIFFICULTIES: Difficulty[] = [
  {
    id: 'easy', name: 'Easy', catchUp: 0, ease: 0.14, share: 0.1,
    skills: [
      { grip: 0.49, speed: 0.92, reaction: 25, greed: 0.45 },
      { grip: 0.44, speed: 0.9, reaction: 35, greed: 0.4 },
      { grip: 0.4, speed: 0.88, reaction: 45, greed: 0.35 },
    ],
  },
  {
    id: 'medium', name: 'Medium', catchUp: 0.04, ease: 0.1, share: 0.16,
    skills: [
      { grip: 0.67, speed: 0.96, reaction: 12, greed: 0.65 },
      { grip: 0.61, speed: 0.94, reaction: 20, greed: 0.6 },
      { grip: 0.55, speed: 0.92, reaction: 28, greed: 0.55 },
    ],
  },
  {
    id: 'hard', name: 'Hard', catchUp: 0.05, ease: 0.02, share: 0.1,
    skills: [
      { grip: 0.88, speed: 1, reaction: 6, greed: 0.95 },
      { grip: 0.81, speed: 0.99, reaction: 10, greed: 0.9 },
      { grip: 0.75, speed: 0.98, reaction: 14, greed: 0.85 },
    ],
  },
];

export const LAP_CHOICES = [1, 2, 3];
