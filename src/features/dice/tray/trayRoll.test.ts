import { describe, expect, it } from "vitest";
import type { RollMessage } from "../dice";
import { bodyCountOf, diceBeyondTray, MAX_TRAY_DICE } from "./trayLimit";
import { CAPACITY } from "../physics/world";
import { bodiesFor, piecesOf, previewPieces, rollValuesFromBodies, trayRollOf } from "./trayRoll";

const by = { id: "p1", name: "A" };
const full = (terms: { count: number; sides: number; rolls: number[]; keep?: { mode: "h" | "l"; count: number } }[]): RollMessage => ({
  view: "full",
  id: "r",
  at: 1,
  by,
  visibility: "public",
  expression: "x",
  total: 0,
  terms,
});
const first = () => 0;

describe("trayRollOf", () => {
  it("lists every die of every group in order", () => {
    const roll = trayRollOf(full([{ count: 2, sides: 6, rolls: [3, 4] }, { count: 1, sides: 20, rolls: [17] }]));
    expect(roll.dice).toEqual([
      { sides: 6, value: 3, dropped: false },
      { sides: 6, value: 4, dropped: false },
      { sides: 20, value: 17, dropped: false },
    ]);
    expect(roll.masked).toBe(false);
  });

  it("marks the dice a keep rule throws away", () => {
    const roll = trayRollOf(full([{ count: 2, sides: 20, rolls: [7, 15], keep: { mode: "h", count: 1 } }]));
    expect(roll.dice.map((d) => d.dropped)).toEqual([true, false]);
  });

  it("a masked roll carries only dice sizes", () => {
    const roll = trayRollOf({ view: "masked", id: "r", at: 1, by, dice: [6, 20] });
    expect(roll.masked).toBe(true);
    expect(roll.dice.map((d) => d.sides)).toEqual([6, 20]);
  });

  it("counts the dice the tray has no room for", () => {
    const roll = trayRollOf(full([{ count: 50, sides: 6, rolls: Array(50).fill(3) }]));
    expect(roll.dice).toHaveLength(50);
    expect(piecesOf(roll)).toHaveLength(MAX_TRAY_DICE);
    expect(roll.hiddenCount).toBe(50 - MAX_TRAY_DICE);
    expect(diceBeyondTray(full([{ count: 50, sides: 6, rolls: Array(50).fill(3) }]))).toBe(50 - MAX_TRAY_DICE);
    expect(diceBeyondTray(full([{ count: 3, sides: 6, rolls: [1, 2, 3] }]))).toBe(0);
    expect(diceBeyondTray({ view: "masked", id: "r", at: 1, by, dice: Array(MAX_TRAY_DICE + 2).fill(6) })).toBe(2);
    expect(diceBeyondTray({ view: "masked", id: "r", at: 1, by, dice: Array(MAX_TRAY_DICE).fill(100) })).toBe(MAX_TRAY_DICE); // a d100 is two dice
  });
});

describe("piecesOf", () => {
  it("shows the rolled number on each die, and a d10 shows 0 for ten", () => {
    const pieces = piecesOf(trayRollOf(full([{ count: 1, sides: 10, rolls: [10] }, { count: 1, sides: 12, rolls: [9] }])));
    expect(pieces).toEqual([
      { shape: 10, text: "number", faceValue: 0, dropped: false },
      { shape: 12, text: "number", faceValue: 9, dropped: false },
    ]);
  });

  it("draws a d100 as a tens die and a units die", () => {
    const at = (value: number) => piecesOf(trayRollOf(full([{ count: 1, sides: 100, rolls: [value] }])));
    expect(at(47)).toEqual([
      { shape: 10, text: "tens", faceValue: 4, dropped: false },
      { shape: 10, text: "number", faceValue: 7, dropped: false },
    ]);
    expect(at(100).map((p) => p.faceValue)).toEqual([0, 0]);
    expect(at(5).map((p) => p.faceValue)).toEqual([0, 5]);
  });

  it("draws an unusual size as a d20 with the number everywhere", () => {
    const [piece] = piecesOf(trayRollOf(full([{ count: 1, sides: 30, rolls: [27] }])), first);
    expect(piece).toMatchObject({ shape: 20, text: { fixed: "27" } });
  });

  it("hides every number of a masked roll, including a d100", () => {
    const pieces = piecesOf(trayRollOf({ view: "masked", id: "r", at: 1, by, dice: [6, 100, 37] }), first);
    expect(pieces).toHaveLength(4);
    expect(pieces.every((p) => p.text === "masked")).toBe(true);
    expect(JSON.stringify(pieces)).not.toMatch(/"fixed"|"tens"/);
  });

  it("keeps the dropped flag on both halves of a d100", () => {
    const pieces = piecesOf(trayRollOf(full([{ count: 2, sides: 100, rolls: [30, 80], keep: { mode: "h", count: 1 } }])));
    expect(pieces.map((p) => p.dropped)).toEqual([true, true, false, false]);
  });
});

describe("previewPieces", () => {
  it("shows one resting die for each die in the formula, d100 as two", () => {
    const pieces = previewPieces([6, 20, 100, 30], first);
    expect(pieces.map((p) => p.shape)).toEqual([6, 20, 10, 10, 20]);
    expect(pieces.map((p) => p.text)).toEqual(["number", "number", "tens", "number", "number"]);
    expect(pieces.every((p) => !p.dropped)).toBe(true);
  });

  it("only ever lands on faces the die really has", () => {
    for (const shape of [4, 6, 8, 10, 12, 20] as const) {
      for (let i = 0; i < 20; i++) {
        const [piece] = previewPieces([shape], () => Math.random());
        expect(piece!.faceValue).toBeGreaterThanOrEqual(shape === 10 ? 0 : 1);
        expect(piece!.faceValue).toBeLessThanOrEqual(shape === 10 ? 9 : shape);
      }
    }
  });

  it("shows nothing for an empty formula and no more than the tray holds", () => {
    expect(previewPieces([])).toEqual([]);
    expect(previewPieces(Array(60).fill(6))).toHaveLength(CAPACITY);
  });
});

describe("bodiesFor", () => {
  it("lists one physical die per die, a d100 as tens and units, an odd size as a labelled d20", () => {
    expect(bodiesFor([6, 100, 30, 10])).toEqual([
      { shape: 6, role: "single", die: 0 },
      { shape: 10, role: "tens", die: 1 },
      { shape: 10, role: "units", die: 1 },
      { shape: 20, role: "label", die: 2 },
      { shape: 10, role: "single", die: 3 },
    ]);
  });

  it("stops at the limit and agrees with how the tray draws the same roll", () => {
    expect(bodiesFor(Array(40).fill(6))).toHaveLength(MAX_TRAY_DICE);
    const sides = [4, 6, 100, 20, 37, 10, 12, 100, 8];
    const message = full(sides.map((s) => ({ count: 1, sides: s, rolls: [1] })));
    expect(bodiesFor(sides).map((b) => b.shape)).toEqual(piecesOf(trayRollOf(message)).map((p) => p.shape));
    expect(bodyCountOf(sides)).toBe(bodiesFor(sides).length);
  });
});

describe("rollValuesFromBodies", () => {
  const fallback = () => 99;

  it("turns what the physics read into die values", () => {
    const sides = [6, 10, 10, 100, 100, 100, 4];
    const bodies = bodiesFor(sides);
    // d6 shows 5; d10 shows 7; d10 shows 0 (ten); d100: tens 4 units 7; tens 0 units 0 (a hundred); tens 0 units 3; d4 corner 2
    const read = [5, 7, 0, 4, 7, 0, 0, 0, 3, 2];
    expect(rollValuesFromBodies(sides, bodies, read, fallback)).toEqual([5, 7, 10, 47, 100, 3, 2]);
  });

  it("takes dice without a physical body from the fallback", () => {
    const sides = [6, 37, ...Array(30).fill(6)];
    const bodies = bodiesFor(sides);
    const values = rollValuesFromBodies(sides, bodies, bodies.map(() => 4), fallback);
    expect(values.slice(0, 2)).toEqual([4, 99]);
    expect(values[values.length - 1]).toBe(99); // past the limit
    expect(values).toHaveLength(sides.length);
  });
});
