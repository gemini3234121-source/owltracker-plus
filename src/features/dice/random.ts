/**
 * The one place that produces random numbers for dice. It uses the browser's cryptographic
 * generator, never Math.random, and removes modulo bias by rejection sampling.
 * The dice animation (components/RollDisplay.tsx) never calls this: the result is decided
 * here, before anything is drawn.
 */

export type FillRandom = (buffer: Uint32Array) => Uint32Array;

const defaultFill: FillRandom = (buffer) => crypto.getRandomValues(buffer);
const RANGE = 0x1_0000_0000; // 2^32

/** A fair integer from 0 up to (not including) `maxExclusive`. */
export function randomInt(maxExclusive: number, fill: FillRandom = defaultFill): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > RANGE) {
    throw new RangeError(`randomInt needs an integer from 1 to 2^32, got ${maxExclusive}`);
  }
  // Values at or above `limit` would make some results more likely than others, so they are thrown away.
  const limit = RANGE - (RANGE % maxExclusive);
  const buffer = new Uint32Array(1);
  for (;;) {
    const value = fill(buffer)[0]!;
    if (value < limit) return value % maxExclusive;
  }
}

/** One fair die with the given number of sides: 1..sides. */
export function rollDie(sides: number, fill: FillRandom = defaultFill): number {
  return randomInt(sides, fill) + 1;
}
