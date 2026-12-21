import { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { MODELED_SHAPES, dieModel, inradiusOf, orientationFor, supportOf } from "./dieModel";
import { hopSchedule, planDrop, poseOf } from "./trayMath";

/** A small deterministic random source, so every run plans the same drops. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x1_0000_0000;
};

const angleBetween = (a: Quaternion, b: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))));

describe("hopSchedule", () => {
  it("covers 0..1 in order with peaks that shrink", () => {
    for (const startHigh of [true, false]) {
      const hops = hopSchedule(2.5, startHigh);
      expect(hops[0]!.from).toBe(0);
      expect(hops[hops.length - 1]!.to).toBe(1);
      hops.forEach((hop, i) => {
        expect(hop.to).toBeGreaterThan(hop.from);
        if (i > 0) {
          expect(hop.from).toBeCloseTo(hops[i - 1]!.to, 9);
          expect(hop.height).toBeLessThan(hops[i - 1]!.height);
        }
      });
      expect(hops[0]!.fall).toBe(startHigh);
    }
  });
});

describe("dropping a die onto its place", () => {
  for (const shape of MODELED_SHAPES) {
    describe(`d${shape}`, () => {
      const model = dieModel(shape);
      const support = supportOf(model);
      const scale = 0.62;
      const restY = scale * inradiusOf(model);
      const plan = (seed: number) => {
        const rand = seeded(seed);
        const value = shape === 4 ? 1 + Math.floor(rand() * 4) : model.faces[Math.floor(rand() * model.faces.length)]!.value;
        return planDrop({
          at: { x: rand() * 3 - 1.5, z: rand() * 4 - 2 },
          scale,
          restY,
          q0: orientationFor(model, shape === 4 ? 2 : model.faces[0]!.value, 0.3),
          target: orientationFor(model, value, rand() * 6),
          support,
          rand,
        });
      };

      it("starts above its place and ends exactly lying on the target", () => {
        for (let seed = 1; seed <= 20; seed++) {
          const p = plan(seed);
          const start = poseOf(p, 0);
          expect(start.y).toBeGreaterThan(restY + 1);
          expect(angleBetween(start.q, p.q0)).toBeLessThan(1e-6);
          const end = poseOf(p, 1);
          expect(end.x).toBeCloseTo(p.at.x, 9);
          expect(end.z).toBeCloseTo(p.at.z, 9);
          expect(end.y).toBeCloseTo(restY, 6);
          expect(angleBetween(end.q, p.target)).toBeLessThan(1e-6);
        }
      });

      it("stays in place, above the floor, turning and bouncing", () => {
        for (let seed = 1; seed <= 20; seed++) {
          const p = plan(seed);
          let travelled = 0;
          let previous = poseOf(p, 0).q;
          for (let i = 0; i <= 100; i++) {
            const pose = poseOf(p, i / 100);
            expect(pose.x).toBeCloseTo(p.at.x, 9);
            expect(pose.z).toBeCloseTo(p.at.z, 9);
            expect(pose.y).toBeGreaterThanOrEqual(support(pose.q) * scale - 1e-9);
            expect(pose.q.length()).toBeCloseTo(1, 6);
            travelled += angleBetween(previous, pose.q);
            previous = pose.q;
          }
          expect(travelled).toBeGreaterThan(Math.PI);
          expect(p.duration).toBeLessThan(1);
        }
      });
    });
  }
});
