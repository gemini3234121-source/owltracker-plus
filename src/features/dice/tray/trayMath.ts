/**
 * The only hand-made motion left in the tray: a die that has just been chosen falls onto its place
 * and tumbles to a stop. (Rolls themselves are physics: see physics/sim.ts.) Pure and tested.
 * The fall always ends exactly on the position and rotation it is given.
 */
import { Quaternion, Vector3 } from "three";

export interface Slot {
  x: number;
  z: number;
}

const TWO_PI = Math.PI * 2;
const SETTLE_FROM = 0.45;

export interface PlanInput {
  at: Slot;
  /** Radius of the die (its centre rests at restY). */
  scale: number;
  /** Height of the centre when lying still. */
  restY: number;
  q0: Quaternion;
  target: Quaternion;
  /** The lowest point of the die for an orientation, at circumradius 1. */
  support: (q: Quaternion) => number;
  rand: () => number;
}

export interface Hop {
  from: number;
  to: number;
  /** Peak height above the floor of the centre. */
  height: number;
  /** A fall starts at its peak (a die dropped from above); a hop starts and ends on the floor. */
  fall: boolean;
}

export interface DropPlan {
  at: Slot;
  scale: number;
  restY: number;
  q0: Quaternion;
  target: Quaternion;
  support: (q: Quaternion) => number;
  extraAxis: Vector3;
  extraTurns: number;
  hops: Hop[];
  /** Seconds. */
  duration: number;
}

const easeOut = (t: number) => 1 - (1 - t) ** 2.4;
const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Peaks decay the way a bouncing object's do, and time between touches follows the peaks (about the square root of the height). */
export function hopSchedule(lift: number, startHigh: boolean, ratio = 0.32, count = 4): Hop[] {
  const heights = Array.from({ length: count + 1 }, (_, k) => lift * ratio ** k);
  const spans = heights.map((h, k) => (k === 0 && startHigh ? Math.sqrt(h) : 2 * Math.sqrt(h)));
  const total = spans.reduce((a, b) => a + b, 0);
  let at = 0;
  return heights.map((height, k) => {
    const from = at;
    at += spans[k]! / total;
    return { from, to: k === heights.length - 1 ? 1 : at, height, fall: k === 0 && startHigh };
  });
}

export function planDrop(input: PlanInput): DropPlan {
  const { at, scale, restY, q0, target, support, rand } = input;
  return {
    at,
    scale,
    restY,
    q0: q0.clone(),
    target: target.clone(),
    support,
    extraAxis: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
    extraTurns: 1.2 + rand() * 0.9,
    hops: hopSchedule(1.8 + rand() * 0.6, true),
    duration: 0.75,
  };
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  q: Quaternion;
}

function bounceHeight(plan: DropPlan, t: number): number {
  const hop = plan.hops.find((h) => t <= h.to) ?? plan.hops[plan.hops.length - 1]!;
  const u = hop.to > hop.from ? Math.min(1, Math.max(0, (t - hop.from) / (hop.to - hop.from))) : 1;
  return hop.fall ? hop.height * (1 - u * u) : 4 * hop.height * u * (1 - u);
}

/** The pose of a dropped die at progress t (0 = released above its place, 1 = lying still on the target). */
export function poseOf(plan: DropPlan, progress: number): Pose {
  const t = Math.min(1, Math.max(0, progress));
  const spin = (angle: number) => new Quaternion().setFromAxisAngle(plan.extraAxis, angle);
  const rolled = spin(plan.extraTurns * TWO_PI * easeOut(t)).multiply(plan.q0);
  const end = spin(plan.extraTurns * TWO_PI).multiply(plan.q0);
  // onto the target face: nothing at first, then growing to the exact correction at the end
  const correction = plan.target.clone().multiply(end.invert());
  const q = new Quaternion().slerpQuaternions(new Quaternion(), correction, smooth((t - SETTLE_FROM) / (1 - SETTLE_FROM))).multiply(rolled).normalize();
  const y = Math.max(plan.restY + bounceHeight(plan, t), plan.support(q) * plan.scale);
  return { x: plan.at.x, y, z: plan.at.z, q };
}
