import { describe, expect, it } from "vitest";
import { LIMITS, evaluate, keptFlags, parseExpression, type ExprError } from "./expression";

/** A "die" that returns the queued values in order, so every total is predictable. */
function queue(...values: number[]) {
  let i = 0;
  return (sides: number) => {
    const v = values[i++];
    if (v === undefined || v < 1 || v > sides) throw new Error(`bad queued die ${v} for d${sides}`);
    return v;
  };
}

function run(text: string, ...rolls: number[]) {
  const parsed = parseExpression(text);
  if (!parsed.ok) throw new Error(`parse failed: ${parsed.error}`);
  const result = evaluate(parsed.value, queue(...rolls));
  if (!result.ok) throw new Error(`evaluate failed: ${result.error}`);
  return result;
}

const failParse = (text: string): ExprError => {
  const parsed = parseExpression(text);
  if (parsed.ok) throw new Error(`expected "${text}" to fail`);
  return parsed.error;
};

describe("parseExpression and evaluate", () => {
  it("handles the examples from the spec", () => {
    expect(run("1d20", 13).total).toBe(13);
    expect(run("1d20 + 5", 13).total).toBe(18);
    expect(run("3d6", 1, 2, 3).total).toBe(6);
    expect(run("2d8 + 4", 5, 6).total).toBe(15);
  });

  it("reads d20, D20 and d% as dice", () => {
    expect(run("d20", 7).terms).toEqual([{ count: 1, sides: 20, rolls: [7] }]);
    expect(run("2D6", 3, 4).total).toBe(7);
    expect(run("d%", 88).terms[0]!.sides).toBe(100);
  });

  it("records every die of every term, in reading order", () => {
    const result = run("2d6 + 1d4 - 1", 5, 6, 3);
    expect(result.terms).toEqual([
      { count: 2, sides: 6, rolls: [5, 6] },
      { count: 1, sides: 4, rolls: [3] },
    ]);
    expect(result.total).toBe(13);
  });

  it("follows arithmetic precedence, parentheses and unary signs", () => {
    expect(run("2 + 3 * 4").total).toBe(14);
    expect(run("(2 + 3) * 4").total).toBe(20);
    expect(run("-(1d6) + 10", 4).total).toBe(6);
    expect(run("+5").total).toBe(5);
    expect(run("2 - -3").total).toBe(5);
    expect(run("(1d6 + 2) * 2", 3).total).toBe(10);
  });

  it("rounds the final total toward zero", () => {
    expect(run("7 / 2").total).toBe(3);
    expect(run("-7 / 2").total).toBe(-3);
    expect(run("1d6 / 2", 1).total).toBe(0);
    expect(Object.is(run("-1d6 / 2", 1).total, 0)).toBe(true); // never -0
    expect(run("1.5 * 3").total).toBe(4);
  });

  it("evaluates left to right", () => {
    expect(run("10 - 3 - 2").total).toBe(5);
    expect(run("100 / 10 / 5").total).toBe(2);
  });

  it("ignores extra spaces and keeps a tidy source", () => {
    const parsed = parseExpression("  2d6   +  3 ");
    expect(parsed.ok && parsed.value.source).toBe("2d6 + 3");
  });
});

describe("keep highest / lowest", () => {
  it("advantage keeps the higher of two d20", () => {
    const high = run("2d20kh1 + 5", 7, 15);
    expect(high.total).toBe(20);
    expect(high.terms[0]).toEqual({ count: 2, sides: 20, rolls: [7, 15], keep: { mode: "h", count: 1 } });
    expect(run("2d20kl1", 7, 15).total).toBe(7);
    expect(run("2d20kh", 7, 15).total).toBe(15); // keep count defaults to 1
  });

  it("keeps several: 4d6kh3 drops the lowest", () => {
    expect(run("4d6kh3", 2, 6, 3, 5).total).toBe(14);
    expect(run("4d6KL2", 2, 6, 3, 5).total).toBe(5);
  });

  it("a tie keeps the earlier die", () => {
    expect(keptFlags({ count: 3, sides: 6, rolls: [4, 4, 2], keep: { mode: "h", count: 1 } })).toEqual([true, false, false]);
    expect(keptFlags({ count: 3, sides: 6, rolls: [4, 1, 1], keep: { mode: "l", count: 1 } })).toEqual([false, true, false]);
    expect(keptFlags({ count: 2, sides: 6, rolls: [1, 2] })).toEqual([true, true]);
  });

  it("works next to other groups and rejects bad rules", () => {
    expect(run("2d20kh1 + 1d6", 3, 9, 4).total).toBe(13);
    expect(failParse("2d20kh3")).toBe("bad-count");
    expect(failParse("2d20kh0")).toBe("bad-count");
    expect(failParse("2d20kx1")).toBe("syntax");
    expect(failParse("2d20k")).toBe("syntax");
    expect(failParse("2d20kh100")).toBe("bad-count");
  });
});

describe("rejections", () => {
  it("rejects empty and over-long text", () => {
    expect(failParse("")).toBe("empty");
    expect(failParse("   ")).toBe("empty");
    expect(failParse("1+".repeat(LIMITS.maxLength))).toBe("too-long");
  });

  it("rejects anything outside the grammar, including code", () => {
    for (const text of ["1d20 +", "+", "1 2", "(1d6", "1d6)", "()", "1d", "d", "2 d6", "1d6;", "abc", "alert(1)", "1d6 % 2", "1e3", "0x10", "1d20.5", "constructor", "__proto__", "1d6 // 2"]) {
      expect(failParse(text), text).toMatch(/^(syntax|bad-sides|bad-count)$/);
    }
  });

  it("limits dice counts and sizes", () => {
    expect(failParse("0d6")).toBe("bad-count");
    expect(failParse("51d6")).toBe("bad-count");
    expect(failParse("1000d6")).toBe("bad-count");
    expect(failParse("1d1")).toBe("bad-sides");
    expect(failParse("1d0")).toBe("bad-sides");
    expect(failParse("1d1001")).toBe("bad-sides");
    expect(failParse("1d99999")).toBe("bad-sides");
    expect(failParse("50d6 + 50d6 + 1d6")).toBe("too-many-dice");
  });

  it("accepts the edges", () => {
    expect(parseExpression("1d2").ok).toBe(true);
    expect(parseExpression("1d1000").ok).toBe(true);
    expect(parseExpression("50d6 + 50d6").ok).toBe(true);
  });

  it("limits nesting and size", () => {
    expect(failParse("(".repeat(30) + "1" + ")".repeat(30))).toBe("too-complex");
    expect(failParse("-".repeat(30) + "1")).toBe("too-complex");
    expect(failParse("1+".repeat(35) + "1")).toBe("too-complex");
  });

  it("refuses division by zero and runaway numbers", () => {
    const zero = parseExpression("5 / 0");
    expect(zero.ok && evaluate(zero.value, queue())).toEqual({ ok: false, error: "div-zero" });
    const dice = parseExpression("1d6 / (1d6 - 1d6)");
    expect(dice.ok && evaluate(dice.value, queue(3, 2, 2))).toEqual({ ok: false, error: "div-zero" });
    const big = parseExpression("999999999 * 999999999");
    expect(big.ok && evaluate(big.value, queue())).toEqual({ ok: false, error: "too-large" });
    expect(failParse("12345678901234")).toBe("too-large");
  });
});
