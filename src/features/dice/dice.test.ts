import { describe, expect, it } from "vitest";
import {
  MAX_HISTORY,
  addDie,
  applyAdvantage,
  diceCounts,
  diceSidesOf,
  removeDie,
  withModifier,
  allowedVisibilities,
  applyDiceOp,
  canRoll,
  defaultDice,
  effectiveVisibility,
  makeRoll,
  maskRoll,
  parseDice,
  parseRollMessage,
  parseRollRequest,
  planSends,
  type RollDeps,
  type RollRecord,
  type Visibility,
} from "./dice";
import { addToHistory, parseHistory } from "./history";

const deps = (...values: number[]): RollDeps => {
  let i = 0;
  return { rollDie: () => values[i++]!, now: () => 1000, makeId: () => "roll-1" };
};
const alice = { id: "p1", name: "Alice" };

function roll(visibility: Visibility, expression = "2d6 + 3", ...values: number[]): RollRecord {
  const made = makeRoll(expression, alice, visibility, deps(...(values.length ? values : [4, 5])));
  if (!made.ok) throw new Error(made.error);
  return made.roll;
}

describe("config", () => {
  it("repairs bad data", () => {
    expect(parseDice(undefined)).toEqual(defaultDice());
    expect(parseDice({ playersMayRoll: "yes", playerVisibilities: [], defaultVisibility: "x" })).toEqual(defaultDice());
    expect(parseDice({ playerVisibilities: ["hidden", "public", "public", "nope"] }).playerVisibilities).toEqual(["public", "hidden"]);
  });

  it("the DM may always roll with every mode; players only as allowed", () => {
    const config = parseDice({ playersMayRoll: false });
    expect(canRoll(config, "GM")).toBe(true);
    expect(canRoll(config, "PLAYER")).toBe(false);
    expect(canRoll(config, null)).toBe(false);
    expect(allowedVisibilities(config, "GM")).toEqual(["public", "private", "hidden"]);
    expect(allowedVisibilities(defaultDice(), "PLAYER")).toEqual(["public"]);
    expect(allowedVisibilities(defaultDice(), null)).toEqual([]);
  });

  it("a player cannot pick a mode the DM did not allow", () => {
    const config = defaultDice();
    expect(effectiveVisibility(config, "PLAYER", "private")).toBe("public");
    expect(effectiveVisibility(config, "PLAYER", "hidden")).toBe("public");
    expect(effectiveVisibility(config, "GM", "private")).toBe("private");
    expect(effectiveVisibility(config, "GM", "garbage")).toBe("public");
    const strict = parseDice({ playerVisibilities: ["private"], defaultVisibility: "public" });
    expect(effectiveVisibility(strict, "PLAYER", "public")).toBe("private");
  });

  it("only the DM changes settings, and the last mode cannot be removed", () => {
    const config = defaultDice();
    expect(applyDiceOp(config, { kind: "setPlayersMayRoll", value: false }, { role: "PLAYER" })).toEqual({ ok: false, reason: "forbidden" });
    const off = applyDiceOp(config, { kind: "setPlayersMayRoll", value: false }, { role: "GM" });
    expect(off.ok && off.config.playersMayRoll).toBe(false);
    const more = applyDiceOp(config, { kind: "setPlayerVisibility", visibility: "hidden", allowed: true }, { role: "GM" });
    expect(more.ok && more.config.playerVisibilities).toEqual(["public", "hidden"]);
    expect(applyDiceOp(config, { kind: "setPlayerVisibility", visibility: "public", allowed: false }, { role: "GM" })).toEqual({ ok: false, reason: "last-visibility" });
    expect(applyDiceOp(config, { kind: "setDefaultVisibility", visibility: "nope" as Visibility }, { role: "GM" })).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("makeRoll", () => {
  it("rolls once and keeps every number", () => {
    const r = roll("public");
    expect(r).toMatchObject({ id: "roll-1", at: 1000, expression: "2d6 + 3", total: 12, visibility: "public", by: alice });
    expect(r.terms).toEqual([{ count: 2, sides: 6, rolls: [4, 5] }]);
  });

  it("returns the parse error for bad input", () => {
    expect(makeRoll("2d6 +", alice, "public", deps())).toEqual({ ok: false, error: "syntax" });
  });
});

describe("who receives what (secrecy)", () => {
  const numbers = (message: unknown) => JSON.stringify(message);

  it("public goes to everyone, in full", () => {
    const sends = planSends(roll("public"));
    expect(sends).toHaveLength(1);
    expect(sends[0]!.destination).toBe("ALL");
    expect(sends[0]!.message.view).toBe("full");
  });

  it("private stays on the DM's own client", () => {
    const sends = planSends(roll("private"));
    expect(sends.map((s) => s.destination)).toEqual(["LOCAL"]);
  });

  it("hidden tells other players that a roll happened, without any number or the formula", () => {
    const sends = planSends(roll("hidden", "2d6 + 3", 4, 5));
    expect(sends.map((s) => s.destination)).toEqual(["REMOTE", "LOCAL"]);
    const remote = sends[0]!.message;
    expect(remote).toEqual({ view: "masked", id: "roll-1", at: 1000, by: alice, dice: [6, 6] });
    const text = numbers(remote);
    expect(text).not.toContain("total");
    expect(text).not.toContain("rolls");
    expect(text).not.toContain("expression");
    expect(sends[1]!.message.view).toBe("full");
  });

  it("nothing but LOCAL ever carries the numbers of a non-public roll", () => {
    for (const visibility of ["private", "hidden"] as const) {
      for (const send of planSends(roll(visibility))) {
        if (send.destination !== "LOCAL") expect(send.message.view).toBe("masked");
      }
    }
  });

  it("masking keeps only dice sizes", () => {
    expect(maskRoll(roll("hidden", "1d20 + 2d4", 9, 1, 2))).toMatchObject({ dice: [20, 4, 4] });
  });
});

describe("seeds", () => {
  const withSeed = (visibility: Visibility): RollRecord => {
    const made = makeRoll("2d6 + 3", alice, visibility, { ...deps(4, 5), seed: 123456789 });
    if (!made.ok) throw new Error(made.error);
    return made.roll;
  };

  it("a roll made from a physics seed carries it, and a roll without one does not", () => {
    expect(withSeed("public").seed).toBe(123456789);
    expect("seed" in roll("public")).toBe(false);
  });

  it("only a public roll or the DM's own copy carries the seed; other players never get it", () => {
    for (const visibility of ["public", "private", "hidden"] as const) {
      for (const send of planSends(withSeed(visibility))) {
        const text = JSON.stringify(send.message);
        if (send.destination === "LOCAL") expect(text).toContain("123456789");
        if (send.destination === "REMOTE") expect(text).not.toContain("seed");
        if (send.destination === "ALL") expect(visibility).toBe("public");
      }
    }
  });

  it("survives a message round trip and rejects a bad seed", () => {
    const message = JSON.parse(JSON.stringify({ view: "full", ...withSeed("public") }));
    expect(parseRollMessage(message)).toMatchObject({ view: "full", seed: 123456789 });
    for (const bad of [-1, 1.5, 2 ** 32, "5", null]) expect(parseRollMessage({ ...message, seed: bad })).toBeNull();
    const { seed: _seed, ...without } = message;
    expect(parseRollMessage(without)).not.toBeNull();
  });
});

describe("message validation", () => {
  const full = (): Record<string, unknown> => ({ view: "full", ...roll("public") });

  it("accepts what planSends produces", () => {
    for (const visibility of ["public", "private", "hidden"] as const) {
      for (const send of planSends(roll(visibility))) {
        expect(parseRollMessage(JSON.parse(JSON.stringify(send.message)))).toEqual(send.message);
      }
    }
  });

  it("rejects malformed or impossible rolls", () => {
    expect(parseRollMessage(null)).toBeNull();
    expect(parseRollMessage({ ...full(), view: "other" })).toBeNull();
    expect(parseRollMessage({ ...full(), total: "12" })).toBeNull();
    expect(parseRollMessage({ ...full(), total: Infinity })).toBeNull();
    expect(parseRollMessage({ ...full(), id: "" })).toBeNull();
    expect(parseRollMessage({ ...full(), visibility: "everyone" })).toBeNull();
    expect(parseRollMessage({ ...full(), by: { id: 5, name: "x" } })).toBeNull();
    expect(parseRollMessage({ ...full(), expression: "x".repeat(200) })).toBeNull();
    expect(parseRollMessage({ ...full(), terms: [{ count: 2, sides: 6, rolls: [4, 7] }] })).toBeNull(); // a 7 on a d6
    expect(parseRollMessage({ ...full(), terms: [{ count: 2, sides: 6, rolls: [4] }] })).toBeNull(); // wrong number of dice
    expect(parseRollMessage({ ...full(), terms: [{ count: 1, sides: 1, rolls: [1] }] })).toBeNull();
    expect(parseRollMessage({ view: "masked", id: "a", at: 1, by: alice, dice: [6, 5000] })).toBeNull();
    expect(parseRollMessage({ view: "masked", id: "a", at: 1, by: alice, dice: Array(500).fill(6) })).toBeNull();
  });

  it("repairs a blank player name", () => {
    expect(parseRollMessage({ ...full(), by: { id: "p1", name: "   " } })).toMatchObject({ by: { id: "p1", name: "?" } });
  });

  it("validates a player's request", () => {
    expect(parseRollRequest({ opId: "a", expression: "1d20", visibility: "public" })).toEqual({ opId: "a", expression: "1d20", visibility: "public" });
    expect(parseRollRequest({ opId: "a", expression: "1d20", visibility: "x" })).toBeNull();
    expect(parseRollRequest({ opId: "a", expression: 5, visibility: "public" })).toBeNull();
    expect(parseRollRequest({ opId: "a", expression: "1".repeat(100), visibility: "public" })).toBeNull();
    expect(parseRollRequest({ expression: "1d20", visibility: "public" })).toBeNull();
  });
});

describe("history", () => {
  const entry = (id: string) => ({ view: "full" as const, ...roll("public"), id });

  it("puts the newest first, keeps a roll once and caps the length", () => {
    let history = addToHistory([], entry("a"));
    history = addToHistory(history, entry("b"));
    history = addToHistory(history, entry("a"));
    expect(history.map((e) => e.id)).toEqual(["b", "a"]);
    for (let n = 0; n < MAX_HISTORY + 10; n++) history = addToHistory(history, entry(`x${n}`));
    expect(history).toHaveLength(MAX_HISTORY);
    expect(history[0]!.id).toBe(`x${MAX_HISTORY + 9}`);
  });

  it("drops invalid stored entries", () => {
    expect(parseHistory("x")).toEqual([]);
    expect(parseHistory([entry("a"), { junk: true }, entry("a"), entry("b")]).map((e) => e.id)).toEqual(["a", "b"]);
  });
});

describe("expression helpers", () => {
  it("addDie stacks the same die and appends a different one", () => {
    expect(addDie("", 20)).toBe("1d20");
    expect(addDie("1d20", 20)).toBe("2d20");
    expect(addDie("2d6 + 3", 6)).toBe("3d6 + 3");
    expect(addDie("d6", 6)).toBe("2d6");
    expect(addDie("2d6", 8)).toBe("2d6 + 1d8");
    expect(addDie("1d6 + 1d100", 10)).toBe("1d6 + 1d100 + 1d10");
    expect(addDie("1d100", 100)).toBe("2d100");
    expect(addDie("1d12", 100)).toBe("1d12 + 1d100");
    expect(addDie("50d6", 6)).toBe("50d6");
  });

  it("keep rules are not touched by the dice buttons", () => {
    expect(addDie("2d20kh1", 20)).toBe("2d20kh1 + 1d20");
    expect(removeDie("2d20kh1", 20)).toBe("2d20kh1");
  });

  it("removeDie takes one die away", () => {
    expect(removeDie("3d6", 6)).toBe("2d6");
    expect(removeDie("1d6", 6)).toBe("");
    expect(removeDie("2d6 + 1d8", 8)).toBe("2d6");
    expect(removeDie("1d8 + 2d6", 8)).toBe("2d6");
    expect(removeDie("2d6 + 1d8 + 3", 8)).toBe("2d6 + 3");
    expect(removeDie("d6 + d6", 6)).toBe("d6"); // a bare d6 is one die
    expect(removeDie("1d10 + 1d100", 10)).toBe("1d100"); // does not mistake d100 for d10
    expect(removeDie("2d6", 8)).toBe("2d6");
    expect(removeDie("2 * 1d6", 6)).toBe("2 * 1d6"); // cannot be removed cleanly: left alone
  });

  it("diceCounts counts dice per size for the badges", () => {
    expect([...diceCounts("2d6 + 1d20 + d6 + 5")]).toEqual([
      [6, 3],
      [20, 1],
    ]);
    expect(diceCounts("2d20kh1").get(20)).toBe(2);
    expect(diceCounts("nonsense").size).toBe(0);
  });

  it("diceSidesOf lists every die in reading order", () => {
    expect(diceSidesOf("2d6 + 1d20 + 3")).toEqual([6, 6, 20]);
    expect(diceSidesOf("2d20kh1 + 5")).toEqual([20, 20]);
    expect(diceSidesOf("nonsense")).toEqual([]);
    expect(diceSidesOf("")).toEqual([]);
    expect(diceSidesOf("50d6", 30)).toHaveLength(30);
  });

  it("applyAdvantage adds a die and keeps the highest or lowest", () => {
    expect(applyAdvantage("1d20 + 5", "adv")).toBe("2d20kh1 + 5");
    expect(applyAdvantage("1d20 + 5", "dis")).toBe("2d20kl1 + 5");
    expect(applyAdvantage("2d20", "adv")).toBe("3d20kh2");
    expect(applyAdvantage("1d20 + 1d6", "adv")).toBe("2d20kh1 + 1d6");
    expect(applyAdvantage("1d20 + 5", "none")).toBe("1d20 + 5");
    expect(applyAdvantage("2d20kh1", "adv")).toBe("2d20kh1"); // already has a rule
    expect(applyAdvantage("1d200", "adv")).toBe("1d200");
    expect(applyAdvantage("50d20", "adv")).toBe("50d20");
  });

  it("withModifier appends a flat modifier", () => {
    expect(withModifier("2d6", 3)).toBe("2d6 + 3");
    expect(withModifier("2d6", -2)).toBe("2d6 - 2");
    expect(withModifier("2d6", 0)).toBe("2d6");
    expect(withModifier("", 3)).toBe("");
  });

  it("a keep rule survives a message round trip and is checked", () => {
    const made = makeRoll("2d20kh1 + 2", alice, "public", deps(7, 15));
    if (!made.ok) throw new Error(made.error);
    expect(made.roll.total).toBe(17);
    const message = JSON.parse(JSON.stringify({ view: "full", ...made.roll }));
    expect(parseRollMessage(message)).toEqual({ view: "full", ...made.roll });
    const badMode = { ...message, terms: [{ ...message.terms[0], keep: { mode: "x", count: 1 } }] };
    expect(parseRollMessage(badMode)).toBeNull();
    const tooMany = { ...message, terms: [{ ...message.terms[0], keep: { mode: "h", count: 3 } }] };
    expect(parseRollMessage(tooMany)).toBeNull();
  });
});
