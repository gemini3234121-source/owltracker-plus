import { describe, expect, it } from "vitest";
import { checkSteps, pillSteps, roundedRectSteps, type PathStep } from "./pill";

function pointsOf(steps: PathStep[]): number[][] {
  return steps.map((step) => step.slice(1) as number[]);
}

describe("rounded shapes", () => {
  it("start with a move and end with a close", () => {
    const steps = pillSteps(100, 20);
    expect(steps[0]?.[0]).toBe("M");
    expect(steps.at(-1)).toEqual(["Z"]);
  });

  it("keep every point inside the rectangle", () => {
    for (const [w, h] of [
      [100, 20],
      [20, 20],
      [8, 20],
    ] as const) {
      for (const numbers of pointsOf(pillSteps(w, h))) {
        numbers.forEach((n, i) => {
          const limit = i % 2 === 0 ? w : h;
          expect(n).toBeGreaterThanOrEqual(-1e-9);
          expect(n).toBeLessThanOrEqual(limit + 1e-9);
        });
      }
    }
  });

  it("rounds a pill by half its height", () => {
    const [move, line] = pillSteps(100, 20);
    expect(move).toEqual(["M", 10, 0]);
    expect(line).toEqual(["L", 90, 0]);
  });

  it("uses the requested radius for a rounded square, never more than half a side", () => {
    expect(roundedRectSteps(20, 20, 5)[0]).toEqual(["M", 5, 0]);
    expect(roundedRectSteps(20, 20, 500)[0]).toEqual(["M", 10, 0]);
    expect(roundedRectSteps(20, 20, -3)[0]).toEqual(["M", 0, 0]);
  });
});

describe("checkSteps", () => {
  it("draws a three-point check mark inside the square", () => {
    const steps = checkSteps(20);
    expect(steps.map((s) => s[0])).toEqual(["M", "L", "L"]);
    for (const numbers of pointsOf(steps)) {
      for (const n of numbers) {
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThan(20);
      }
    }
  });
});
