/**
 * The physics of a roll: dice are thrown, collide with the floor, the walls and each other, and come
 * to rest. The numbers on the top faces ARE the result.
 *
 * It is a pure function of (seed, dice): the same seed gives the same roll on every machine. The DM's
 * client runs it to get the result and sends only the seed (for public rolls); every other client
 * runs it again to watch the same roll. For hidden and private rolls the seed is never sent, so no
 * client other than the DM's can work out the numbers.
 */
import { Body, ContactMaterial, ConvexPolyhedron, GSSolver, Material, Plane, Quaternion as CQuat, SAPBroadphase, Vec3, World } from "cannon-es";
import { dieModel, type DieModel, type DieShape } from "../tray/dieModel";
import { MAX_TRAY_DICE } from "../tray/trayLimit";
import { seededRng, unitQuaternion, unitVector } from "./random";
import { DIE_RADIUS, FLOOR_DEPTH, FLOOR_WIDTH, holdHeight, restSlot } from "./world";

export const DT = 1 / 60;
/** The most dice that are simulated; the tray draws no more than this either. */
export const MAX_PHYSICAL_DICE = MAX_TRAY_DICE;
const GRAVITY = 40;

const MAX_STEPS = 720;
/** Below this speed a die is rolling out its last bit and is slowed down faster, like friction does. */
const SLOW_SPEED2 = 2.5;
const SLOW_FACTOR = 0.92;
/**
 * Air resistance, applied by hand as a constant factor per step. The engine's own damping uses
 * Math.pow with a fractional exponent, which browsers are allowed to compute slightly differently,
 * and a replay has to match to the last digit; the engine's damping is therefore switched off.
 */
const AIR_FACTOR = 0.99824;
/** A die that is still creeping or rocking after this long is slowed more and more, so no roll drags on. */
const DRAG_FROM_STEP = 150;
const SETTLE_CHECK = 24;
const CALM_SPEED2 = 0.05;
const COCKED_BELOW = 0.965;
const MAX_NUDGES = 6;
/** How long the dice are given to settle again after a knock. */
const NUDGE_STEPS = 70;
const CEILING = 12;
const HALF = Math.SQRT1_2;

export interface SimResult {
  /** Number of steps until everything lay still. */
  steps: number;
  /** Per die: x, y, z, qx, qy, qz, qw for every step (steps + 1 samples). */
  frames: Float32Array[];
  /** Per die: the face value on top (a d10 reads 0..9, a d4 reads the corner that points up). */
  values: number[];
  /** Dice that were still not flat when the simulation gave up (normally 0). */
  cocked: number;
}

interface Built {
  vertices: Vec3[];
  faces: number[][];
}

const shapeCache = new Map<DieShape, Built>();

/** The die's corners and faces for the physics engine, at the real die size. */
function convexData(model: DieModel): Built {
  const cached = shapeCache.get(model.shape);
  if (cached) return cached;
  const vertices: Vec3[] = [];
  const indexOf = (p: { x: number; y: number; z: number }): number => {
    const found = vertices.findIndex((v) => Math.hypot(v.x - p.x * DIE_RADIUS, v.y - p.y * DIE_RADIUS, v.z - p.z * DIE_RADIUS) < 1e-6);
    if (found >= 0) return found;
    vertices.push(new Vec3(p.x * DIE_RADIUS, p.y * DIE_RADIUS, p.z * DIE_RADIUS));
    return vertices.length - 1;
  };
  // the faces list their corners counter-clockwise seen from outside, as the engine expects
  const faces = model.faces.map((face) => face.polygon.map(indexOf));
  const built = { vertices, faces };
  shapeCache.set(model.shape, built);
  return built;
}

export function buildShape(shape: DieShape): ConvexPolyhedron {
  const data = convexData(dieModel(shape));
  return new ConvexPolyhedron({ vertices: data.vertices.map((v) => v.clone()), faces: data.faces.map((f) => [...f]) });
}

/** What a resting die shows: the value, and how flat it lies (1 = perfectly flat). */
export function readTop(model: DieModel, q: { x: number; y: number; z: number; w: number }): { value: number; flat: number } {
  const quat = new CQuat(q.x, q.y, q.z, q.w);
  const up = new Vec3();
  let best = -Infinity;
  let value = 0;
  if (model.shape === 4) {
    // a d4 is read at the corner that points up
    for (const corner of model.vertices) {
      quat.vmult(new Vec3(corner.point.x, corner.point.y, corner.point.z), up);
      const dot = up.y / Math.hypot(up.x, up.y, up.z);
      if (dot > best) {
        best = dot;
        value = corner.number;
      }
    }
    return { value, flat: best };
  }
  for (const face of model.faces) {
    quat.vmult(new Vec3(face.normal.x, face.normal.y, face.normal.z), up);
    if (up.y > best) {
      best = up.y;
      value = face.value;
    }
  }
  return { value, flat: best };
}

function makeWorld(): World {
  const world = new World({ gravity: new Vec3(0, -GRAVITY, 0) });
  world.allowSleep = false; // rest is detected below, the same way on every machine
  world.broadphase = new SAPBroadphase(world);
  const solver = new GSSolver();
  solver.iterations = 14;
  world.solver = solver;

  const dice = new Material("dice");
  const floor = new Material("floor");
  const wall = new Material("wall");
  world.addContactMaterial(new ContactMaterial(dice, dice, { friction: 0.3, restitution: 0.35 }));
  world.addContactMaterial(new ContactMaterial(dice, floor, { friction: 0.42, restitution: 0.36 }));
  world.addContactMaterial(new ContactMaterial(dice, wall, { friction: 0.15, restitution: 0.45 }));

  // the quaternions are written out so no Math.sin or Math.cos is involved
  const plane = (x: number, y: number, z: number, q: [number, number, number, number], material: Material) => {
    const body = new Body({ mass: 0, shape: new Plane(), material });
    body.position.set(x, y, z);
    body.quaternion.set(q[0], q[1], q[2], q[3]);
    world.addBody(body);
  };
  plane(0, 0, 0, [-HALF, 0, 0, HALF], floor); // floor, normal up
  plane(0, CEILING, 0, [HALF, 0, 0, HALF], wall); // lid, normal down
  plane(-FLOOR_WIDTH / 2, 0, 0, [0, HALF, 0, HALF], wall); // left wall, normal +x
  plane(FLOOR_WIDTH / 2, 0, 0, [0, -HALF, 0, HALF], wall); // right wall, normal -x
  plane(0, 0, -FLOOR_DEPTH / 2, [0, 0, 0, 1], wall); // back wall, normal +z
  plane(0, 0, FLOOR_DEPTH / 2, [0, 1, 0, 0], wall); // front wall, normal -z
  return world;
}

/**
 * Throws `shapes.length` dice from their resting places with seeded speed, spin and turn, and runs
 * the physics until they lie still. Dice that rest cocked (leaning on something) are nudged again.
 */
export function simulateRoll(seed: number, shapes: readonly DieShape[]): SimResult {
  if (shapes.length > MAX_PHYSICAL_DICE) throw new RangeError(`at most ${MAX_PHYSICAL_DICE} dice can be simulated`);
  const rng = seededRng(seed);
  const world = makeWorld();
  const diceMaterial = world.contactmaterials[0]!.materials[0];
  const models = shapes.map((shape) => dieModel(shape));

  const bodies = shapes.map((shape, i) => {
    const slot = restSlot(i, shapes.length);
    const body = new Body({ mass: 1, shape: buildShape(shape), material: diceMaterial, linearDamping: 0, angularDamping: 0 });
    body.position.set(slot.x, DIE_RADIUS * 1.5 + holdHeight(i), slot.z);
    const [qx, qy, qz, qw] = unitQuaternion(rng);
    body.quaternion.set(qx, qy, qz, qw);
    const [dx, , dz] = unitVector(rng);
    const horizontal = Math.sqrt(dx * dx + dz * dz) || 1;
    const speed = 7 + rng() * 6;
    body.velocity.set((dx / horizontal) * speed, 7 + rng() * 4, (dz / horizontal) * speed);
    const [ax, ay, az] = unitVector(rng);
    const spin = 14 + rng() * 16;
    body.angularVelocity.set(ax * spin, ay * spin, az * spin);
    world.addBody(body);
    return body;
  });

  const frames = bodies.map(() => new Float32Array((MAX_STEPS + 1) * 7));
  let steps = 0;
  const record = () => {
    bodies.forEach((body, i) => {
      const f = frames[i]!;
      const o = steps * 7;
      f[o] = body.position.x;
      f[o + 1] = body.position.y;
      f[o + 2] = body.position.z;
      f[o + 3] = body.quaternion.x;
      f[o + 4] = body.quaternion.y;
      f[o + 5] = body.quaternion.z;
      f[o + 6] = body.quaternion.w;
    });
  };
  record();

  const stillness = (): number => {
    let worst = 0;
    for (const body of bodies) {
      const v = body.velocity.lengthSquared() + body.angularVelocity.lengthSquared() * DIE_RADIUS * DIE_RADIUS;
      if (v > worst) worst = v;
    }
    return worst;
  };

  const run = (limit: number) => {
    let calm = 0;
    while (steps < limit) {
      world.step(DT);
      steps++;
      const drag = steps > DRAG_FROM_STEP ? 1 - Math.min(0.25, (steps - DRAG_FROM_STEP) * 0.004) : 1;
      for (const body of bodies) {
        const slow = body.velocity.lengthSquared() + body.angularVelocity.lengthSquared() * DIE_RADIUS * DIE_RADIUS < SLOW_SPEED2;
        const factor = (slow ? SLOW_FACTOR : 1) * drag * AIR_FACTOR;
        body.velocity.scale(factor, body.velocity);
        body.angularVelocity.scale(factor, body.angularVelocity);
      }
      record();
      calm = stillness() < CALM_SPEED2 ? calm + 1 : 0;
      if (calm >= SETTLE_CHECK) break;
    }
  };

  run(MAX_STEPS - MAX_NUDGES * NUDGE_STEPS);
  let nudges = 0;
  let cocked = 0;
  for (;;) {
    cocked = 0;
    bodies.forEach((body, i) => {
      if (readTop(models[i]!, body.quaternion).flat < COCKED_BELOW) {
        cocked++;
        // a real die that lands leaning on something gets knocked again
        const [nx, , nz] = unitVector(rng);
        const strength = 1 + nudges * 0.6; // each knock is harder than the last
        body.applyImpulse(new Vec3(nx * 2.4 * strength, 3.6 * strength, nz * 2.4 * strength), body.position);
      }
    });
    if (cocked === 0 || nudges >= MAX_NUDGES || steps >= MAX_STEPS - NUDGE_STEPS) break;
    nudges++;
    run(Math.min(MAX_STEPS, steps + NUDGE_STEPS));
  }

  const values = bodies.map((body, i) => readTop(models[i]!, body.quaternion).value);
  const stillCocked = bodies.filter((body, i) => readTop(models[i]!, body.quaternion).flat < COCKED_BELOW).length;
  return { steps, frames: frames.map((f) => f.slice(0, (steps + 1) * 7)), values, cocked: stillCocked };
}
