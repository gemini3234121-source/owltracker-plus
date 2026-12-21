import { describe, expect, it } from "vitest";
import { randomInt, rollDie } from "./random";

const fixed = (...values: number[]) => {
  let i = 0;
  return (buffer: Uint32Array) => {
    buffer[0] = values[i++ % values.length]!;
    return buffer;
  };
};

describe("randomInt", () => {
  it("maps values into range", () => {
    expect(randomInt(20, fixed(0))).toBe(0);
    expect(randomInt(20, fixed(19))).toBe(19);
    expect(randomInt(20, fixed(20))).toBe(0);
  });

  it("throws away values that would bias the result", () => {
    // 2^32 % 6 = 4, so the top 4 values are rejected and the next draw is used.
    const limit = 0x1_0000_0000 - 4;
    expect(randomInt(6, fixed(limit, 0xffffffff, 3))).toBe(3);
    expect(randomInt(6, fixed(limit - 1))).toBe((limit - 1) % 6);
  });

  it("rejects an impossible range", () => {
    expect(() => randomInt(0)).toThrow(RangeError);
    expect(() => randomInt(1.5)).toThrow(RangeError);
  });

  it("rollDie gives 1..sides with the real generator", () => {
    const seen = new Set<number>();
    for (let n = 0; n < 2000; n++) seen.add(rollDie(6));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
