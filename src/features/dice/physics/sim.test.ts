import { Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODELED_SHAPES, dieModel, orientationFor, type DieShape } from "../tray/dieModel";
import { MAX_PHYSICAL_DICE, buildShape, readTop, simulateRoll } from "./sim";
import { DIE_RADIUS, FLOOR_DEPTH, FLOOR_WIDTH, restSlot } from "./world";

afterEach(() => vi.restoreAllMocks());

const range = (shape: DieShape): [number, number] => (shape === 10 ? [0, 9] : [1, shape]);

describe("die shapes for the physics engine", () => {
  for (const shape of MODELED_SHAPES) {
    it(`d${shape} has outward faces and the right size`, () => {
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const convex = buildShape(shape);
      expect(errors).not.toHaveBeenCalled(); // the engine complains when faces are wound inward
      expect(convex.faces).toHaveLength(dieModel(shape).faces.length);
      for (const [i, face] of convex.faces.entries()) {
        const normal = convex.faceNormals[i]!;
        expect(normal.dot(convex.vertices[face[0]!]!)).toBeGreaterThan(0.1);
        expect(normal.length()).toBeCloseTo(1, 6);
      }
      const reach = Math.max(...convex.vertices.map((v) => v.length()));
      expect(reach).toBeCloseTo(DIE_RADIUS, 6);
    });
  }
});

describe("reading the top face", () => {
  it("agrees with the pose the tray draws for every value of every die", () => {
    for (const shape of MODELED_SHAPES) {
      const model = dieModel(shape);
      const values = shape === 4 ? [1, 2, 3, 4] : model.faces.map((f) => f.value);
      for (const value of values) {
        const q: Quaternion = orientationFor(model, value, 0.4);
        const top = readTop(model, q);
        expect(top.value).toBe(value);
        expect(top.flat).toBeCloseTo(1, 6);
      }
    }
  });

  it("reports a tipped die as not flat", () => {
    const model = dieModel(20);
    const q = orientationFor(model, 7).premultiply(new Quaternion().setFromAxisAngle({ x: 1, y: 0, z: 0 } as never, 0.35));
    expect(readTop(model, q).flat).toBeLessThan(0.95);
  });
});

describe("a simulated roll", () => {
  const MIXED: DieShape[] = [6, 20, 10, 4, 12, 8];

  it("gives exactly the same roll for the same seed", () => {
    const a = simulateRoll(987654321, MIXED);
    const b = simulateRoll(987654321, MIXED);
    expect(b.values).toEqual(a.values);
    expect(b.steps).toBe(a.steps);
    a.frames.forEach((frame, i) => expect(Array.from(b.frames[i]!)).toEqual(Array.from(frame)));
  });

  it("gives different rolls for different seeds", () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) outcomes.add(simulateRoll(seed * 104729, MIXED).values.join(","));
    expect(outcomes.size).toBeGreaterThan(25);
  });

  it("starts with the dice where they lie and ends with them still, flat and on the floor", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const roll = simulateRoll(seed * 7727, MIXED);
      expect(roll.steps).toBeLessThan(720);
      expect(roll.cocked).toBe(0);
      roll.frames.forEach((frame, i) => {
        const shape = MIXED[i]!;
        const slot = restSlot(i, MIXED.length);
        expect(frame[0]).toBeCloseTo(slot.x, 4);
        expect(frame[2]).toBeCloseTo(slot.z, 4);
        const end = (frame.length / 7 - 1) * 7;
        const [x, y, z] = [frame[end]!, frame[end + 1]!, frame[end + 2]!];
        expect(Number.isFinite(x + y + z)).toBe(true);
        expect(Math.abs(x)).toBeLessThanOrEqual(FLOOR_WIDTH / 2 + 0.05);
        expect(Math.abs(z)).toBeLessThanOrEqual(FLOOR_DEPTH / 2 + 0.05);
        expect(y).toBeGreaterThan(0.1);
        expect(y).toBeLessThan(DIE_RADIUS * 3.2); // a die may come to rest on top of another one
        const [lo, hi] = range(shape);
        expect(roll.values[i]!).toBeGreaterThanOrEqual(lo);
        expect(roll.values[i]!).toBeLessThanOrEqual(hi);
        const top = readTop(dieModel(shape), { x: frame[end + 3]!, y: frame[end + 4]!, z: frame[end + 5]!, w: frame[end + 6]! });
        expect(top.value).toBe(roll.values[i]);
      });
    }
  });

  it("keeps every die above the floor and inside the walls the whole way", () => {
    const roll = simulateRoll(31337, [20, 20, 20, 20, 20, 20]);
    for (const frame of roll.frames) {
      for (let s = 0; s < frame.length; s += 7) {
        expect(Math.abs(frame[s]!)).toBeLessThanOrEqual(FLOOR_WIDTH / 2 + 0.05);
        expect(Math.abs(frame[s + 2]!)).toBeLessThanOrEqual(FLOOR_DEPTH / 2 + 0.05);
        expect(frame[s + 1]!).toBeGreaterThan(0.2);
      }
    }
  });

  it("dice really bump into each other: another die changes how the first one lands", () => {
    let changed = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const alone = simulateRoll(seed * 15485863, [20]).values[0];
      const crowded = simulateRoll(seed * 15485863, [20, 20, 20, 20, 20, 20]).values[0];
      if (alone !== crowded) changed++;
    }
    // with no collisions the first die would land the same in both runs (it starts the same way)
    expect(changed).toBeGreaterThan(40);
  });

  it("refuses more dice than it can simulate", () => {
    expect(() => simulateRoll(1, Array(MAX_PHYSICAL_DICE + 1).fill(6) as DieShape[])).toThrow(RangeError);
    expect(simulateRoll(1, []).values).toEqual([]);
  });
});

describe("fairness", () => {
  /** Chi-square critical values at p = 0.001. */
  const CRITICAL: Record<number, number> = { 4: 16.27, 6: 20.52, 10: 27.88, 20: 43.82 };

  for (const [shape, rolls] of [[4, 240], [6, 360], [10, 400], [20, 700]] as const) {
    it(`d${shape} lands on every face about equally often`, () => {
      const counts = new Array(shape).fill(0);
      for (let i = 1; i <= rolls; i++) {
        const value = simulateRoll(Math.imul(i, 2654435761) >>> 0, [shape]).values[0]!;
        counts[shape === 10 ? value : value - 1]++;
      }
      const expected = rolls / shape;
      const chi2 = counts.reduce((sum: number, c: number) => sum + (c - expected) ** 2 / expected, 0);
      expect(chi2).toBeLessThan(CRITICAL[shape]!);
      expect(Math.min(...counts)).toBeGreaterThan(0);
    });
  }
});
