import { describe, expect, it } from "vitest";
import { makeZSequence } from "./zorder";

describe("makeZSequence", () => {
  it("never repeats a value, even when the clock stands still or goes back", () => {
    const times = [1000, 1000, 1000, 900, 5000, 5000];
    let i = 0;
    const next = makeZSequence(() => times[i++] ?? 0);
    const values = times.map(() => next());
    expect(new Set(values).size).toBe(values.length);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });

  it("starts at the current time so new items sit above older ones", () => {
    const next = makeZSequence(() => 1_700_000_000_000);
    expect(next()).toBe(1_700_000_000_000);
    expect(next()).toBe(1_700_000_000_001);
  });
});
