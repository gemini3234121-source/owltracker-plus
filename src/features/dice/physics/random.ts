/**
 * A small seeded random generator built only from integer arithmetic and + - * /, so it gives the
 * same numbers on every machine and browser. (Math.sin, Math.cos and friends are allowed to differ
 * in the last digit between engines, so nothing in a replay uses them.)
 */
export type Rng = () => number;

/** mulberry32: a uint32 seed in, floats in [0, 1) out. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random unit vector (rejection sampling in a ball, then normalised). */
export function unitVector(rng: Rng): [number, number, number] {
  for (;;) {
    const x = rng() * 2 - 1;
    const y = rng() * 2 - 1;
    const z = rng() * 2 - 1;
    const length2 = x * x + y * y + z * z;
    if (length2 > 1e-4 && length2 <= 1) {
      const length = Math.sqrt(length2);
      return [x / length, y / length, z / length];
    }
  }
}

/** A random rotation as a unit quaternion [x, y, z, w]. */
export function unitQuaternion(rng: Rng): [number, number, number, number] {
  for (;;) {
    const x = rng() * 2 - 1;
    const y = rng() * 2 - 1;
    const z = rng() * 2 - 1;
    const w = rng() * 2 - 1;
    const length2 = x * x + y * y + z * z + w * w;
    if (length2 > 1e-4 && length2 <= 1) {
      const length = Math.sqrt(length2);
      return [x / length, y / length, z / length, w / length];
    }
  }
}

/** A fresh seed from the browser's cryptographic generator. */
export function secureSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
