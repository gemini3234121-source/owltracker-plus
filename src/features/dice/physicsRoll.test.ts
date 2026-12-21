import { describe, expect, it } from "vitest";
import { makeRoll, parseRollMessage, type Roller } from "./dice";
import { physicalDeps } from "./physicsRoll";
import { simulateRoll } from "./physics/sim";
import { bodiesFor, rollValuesFromBodies } from "./tray/trayRoll";

const by: Roller = { id: "p1", name: "DM" };
const basics = { now: () => 1, makeId: () => "r1" };

async function roll(expression: string) {
  const made = makeRoll(expression, by, "public", await physicalDeps(expression, basics));
  if (!made.ok) throw new Error(made.error);
  return made.roll;
}

/** What any other client does with a public roll: simulate again from the seed and read the dice. */
function replay(message: Awaited<ReturnType<typeof roll>>) {
  const sides = message.terms.flatMap((term) => Array.from({ length: term.count }, () => term.sides));
  const bodies = bodiesFor(sides);
  const simulated = simulateRoll(message.seed!, bodies.map((b) => b.shape));
  return rollValuesFromBodies(sides, bodies, simulated.values, () => -1);
}

describe("physical rolls", () => {
  it("the numbers of a roll are what the physics showed: a client replaying the seed reads the same dice", async () => {
    for (const expression of ["1d20", "2d6 + 3", "4d6kh3", "1d100", "3d10 + 1d4 + 1d8 + 1d12", "2d20kl1 + 5"]) {
      for (let i = 0; i < 4; i++) {
        const made = await roll(expression);
        expect(made.seed).toBeTypeOf("number");
        const sides = made.terms.flatMap((term) => Array.from({ length: term.count }, () => term.sides));
        expect(replay(made)).toEqual(made.terms.flatMap((term) => term.rolls));
        expect(sides.length).toBeGreaterThan(0);
        // and the message passes the same checks every client applies
        expect(parseRollMessage(JSON.parse(JSON.stringify({ view: "full", ...made })))).not.toBeNull();
      }
    }
  });

  it("totals follow from the dice, including keep rules", async () => {
    for (let i = 0; i < 8; i++) {
      const made = await roll("2d20kh1 + 4");
      const [a, b] = made.terms[0]!.rolls;
      expect(made.total).toBe(Math.max(a!, b!) + 4);
    }
    for (let i = 0; i < 8; i++) {
      const made = await roll("4d6kh3");
      const rolls = [...made.terms[0]!.rolls].sort((x, y) => y - x);
      expect(made.total).toBe(rolls[0]! + rolls[1]! + rolls[2]!);
    }
  });

  it("a d100 comes from a tens die and a units die", async () => {
    const seen = new Set<number>();
    for (let i = 0; i < 25; i++) {
      const made = await roll("1d100");
      const value = made.terms[0]!.rolls[0]!;
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(100);
      seen.add(value);
    }
    expect(seen.size).toBeGreaterThan(15);
  });

  it("unusual sizes and dice past the limit still roll, from the secure generator, in range", async () => {
    const made = await roll("1d37 + 30d6");
    expect(made.seed).toBeTypeOf("number");
    expect(made.terms[0]!.rolls[0]!).toBeGreaterThanOrEqual(1);
    expect(made.terms[0]!.rolls[0]!).toBeLessThanOrEqual(37);
    for (const value of made.terms[1]!.rolls) {
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(6);
    }
    expect(made.terms[1]!.rolls).toHaveLength(30);
  });

  it("an expression with no dice, or a bad one, has no seed and reports errors as before", async () => {
    expect((await roll("5 + 3")).seed).toBeUndefined();
    const bad = makeRoll("2d6 +", by, "public", await physicalDeps("2d6 +", basics));
    expect(bad).toEqual({ ok: false, error: "syntax" });
  });

  it("different rolls get different seeds", async () => {
    const seeds = new Set<number>();
    for (let i = 0; i < 10; i++) seeds.add((await roll("1d20")).seed!);
    expect(seeds.size).toBe(10);
  });
});
