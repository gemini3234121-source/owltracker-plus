import { describe, expect, it } from "vitest";
import { BAND_RANGE, CAPACITY, DIE_RADIUS, FLOOR_DEPTH, FLOOR_WIDTH, TOP_PAD, holdHeight, restSlot, shownBeforeRoll } from "./world";
import { secureSeed, seededRng, unitQuaternion, unitVector } from "./random";

describe("resting places", () => {
  it("has room for a useful number of dice", () => {
    expect(CAPACITY).toBeGreaterThanOrEqual(8);
  });

  it("keeps every resting die on the floor, out of the top strip and the middle band, and apart from the others", () => {
    for (let count = 1; count <= CAPACITY; count++) {
      const slots = Array.from({ length: count }, (_, i) => restSlot(i, count));
      for (const slot of slots) {
        expect(Math.abs(slot.x) + DIE_RADIUS).toBeLessThanOrEqual(FLOOR_WIDTH / 2);
        expect(slot.z - DIE_RADIUS).toBeGreaterThanOrEqual(-FLOOR_DEPTH / 2 + TOP_PAD - 1e-9);
        expect(slot.z + DIE_RADIUS).toBeLessThanOrEqual(FLOOR_DEPTH / 2);
        expect(slot.z + DIE_RADIUS <= BAND_RANGE.from + 1e-9 || slot.z - DIE_RADIUS >= BAND_RANGE.to - 1e-9).toBe(true);
      }
      for (let a = 0; a < count; a++) {
        for (let b = a + 1; b < count; b++) {
          expect(Math.hypot(slots[a]!.x - slots[b]!.x, slots[a]!.z - slots[b]!.z)).toBeGreaterThanOrEqual(2 * DIE_RADIUS);
        }
      }
    }
  });

  it("centres a short last row and is stable for a given count", () => {
    expect(restSlot(0, 1).x).toBeCloseTo(0, 9);
    expect(restSlot(0, 3)).toEqual(restSlot(0, 3));
    const three = [0, 1, 2].map((i) => restSlot(i, 3).x);
    expect(three[0]! + three[2]!).toBeCloseTo(0, 9);
  });

  it("holds dice past the floor's capacity above the others", () => {
    expect(holdHeight(0)).toBe(0);
    expect(holdHeight(CAPACITY - 1)).toBe(0);
    expect(holdHeight(CAPACITY)).toBeGreaterThan(1);
    expect(holdHeight(2 * CAPACITY)).toBeGreaterThan(holdHeight(CAPACITY));
    expect(shownBeforeRoll(5)).toBe(5);
    expect(shownBeforeRoll(100)).toBe(CAPACITY);
  });
});

describe("seeded random", () => {
  it("gives the same numbers for the same seed and different numbers for another", () => {
    const a = seededRng(42);
    const b = seededRng(42);
    const c = seededRng(43);
    const first = Array.from({ length: 20 }, () => a());
    expect(Array.from({ length: 20 }, () => b())).toEqual(first);
    expect(Array.from({ length: 20 }, () => c())).not.toEqual(first);
    for (const v of first) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("is spread evenly", () => {
    const rng = seededRng(2026);
    const buckets = new Array(10).fill(0);
    for (let i = 0; i < 20000; i++) buckets[Math.floor(rng() * 10)]++;
    for (const count of buckets) expect(Math.abs(count - 2000)).toBeLessThan(250);
  });

  it("makes unit vectors and rotations", () => {
    const rng = seededRng(7);
    for (let i = 0; i < 200; i++) {
      const [x, y, z] = unitVector(rng);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 9);
      const [qx, qy, qz, qw] = unitQuaternion(rng);
      expect(Math.hypot(qx, qy, qz, qw)).toBeCloseTo(1, 9);
    }
  });

  it("a secure seed is an unsigned 32-bit integer", () => {
    for (let i = 0; i < 20; i++) {
      const seed = secureSeed();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(2 ** 32);
    }
  });
});
