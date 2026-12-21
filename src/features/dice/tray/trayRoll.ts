/**
 * Turns a roll message into the physical dice the tray draws. Pure, so it is unit tested.
 *  - d4 d6 d8 d10 d12 d20 are drawn as themselves
 *  - d100 is two d10 (tens and units)
 *  - any other size is drawn as a d20 with the number printed on every face
 *  - a masked roll shows "?" on every face and lands on an arbitrary face (nobody knows the numbers)
 *  - dice dropped by a keep rule (advantage) are marked so they can be dimmed
 */
import { keptFlags } from "../expression";
import type { RollMessage } from "../dice";
import { CAPACITY } from "../physics/world";
import { MAX_TRAY_DICE, bodyCountOf } from "./trayLimit";
import { dieModel, faceValueOf, isModeled, splitPercentile, type DieShape, type FaceText } from "./dieModel";


export interface TrayDie {
  sides: number;
  value: number;
  dropped: boolean;
}

export interface TrayRoll {
  masked: boolean;
  dice: TrayDie[];
  /** Dice that were rolled but are not drawn because the tray is full. */
  hiddenCount: number;
}

export interface Piece {
  shape: DieShape;
  text: FaceText;
  /** The face value that must end up on top. */
  faceValue: number;
  dropped: boolean;
}

export function trayRollOf(message: RollMessage): TrayRoll {
  const all: TrayDie[] =
    message.view === "masked"
      ? message.dice.map((sides) => ({ sides, value: 1, dropped: false }))
      : message.terms.flatMap((term) => {
          const kept = keptFlags(term);
          return term.rolls.map((value, i) => ({ sides: term.sides, value, dropped: !kept[i] }));
        });
  return { masked: message.view === "masked", dice: all, hiddenCount: Math.max(0, bodyCountOf(all.map((d) => d.sides)) - MAX_TRAY_DICE) };
}

/** What one physical die in a roll stands for. */
export interface BodySpec {
  shape: DieShape;
  /** A d100 is two d10: the tens die and the units die. An unusual size is a d20 body with a label. */
  role: "single" | "tens" | "units" | "label";
  /** Index of the die of the roll this body belongs to. */
  die: number;
}

/** The physical dice of a roll in order, at most MAX_TRAY_DICE of them. This order is what the physics and the tray agree on. */
export function bodiesFor(sides: readonly number[]): BodySpec[] {
  return sides
    .flatMap((n, die): BodySpec[] => {
      if (n === 100) {
        return [
          { shape: 10, role: "tens", die },
          { shape: 10, role: "units", die },
        ];
      }
      return isModeled(n) ? [{ shape: n, role: "single", die }] : [{ shape: 20, role: "label", die }];
    })
    .slice(0, MAX_TRAY_DICE);
}

/**
 * Turns what the physics read off the dice into the value of each die of the roll. A d10 shows 0
 * for ten, a d100 is its tens and units dice (00 and 0 together make 100). Dice with no physical
 * body (unusual sizes, or dice past the limit) take their value from `fallback`.
 */
export function rollValuesFromBodies(sides: readonly number[], bodies: readonly BodySpec[], read: readonly number[], fallback: (sides: number) => number): number[] {
  const tens = new Map<number, number>();
  const units = new Map<number, number>();
  const single = new Map<number, number>();
  bodies.forEach((body, i) => {
    if (body.role === "tens") tens.set(body.die, read[i]!);
    else if (body.role === "units") units.set(body.die, read[i]!);
    else if (body.role === "single") single.set(body.die, read[i]!);
  });
  return sides.map((n, die) => {
    if (n === 100) {
      return tens.has(die) && units.has(die) ? tens.get(die)! * 10 + units.get(die)! || 100 : fallback(n);
    }
    const face = single.get(die);
    if (face === undefined) return fallback(n);
    return n === 10 && face === 0 ? 10 : face;
  });
}

const arbitraryFace = (shape: DieShape, random: () => number): number => {
  const faces = shape === 4 ? [1, 2, 3, 4] : dieModel(shape).faces.map((f) => f.value);
  return faces[Math.floor(random() * faces.length)]!;
};

/** `random` only picks the arbitrary face of a masked die; it never affects a real result. */
export function piecesOf(roll: TrayRoll, random: () => number = Math.random): Piece[] {
  return roll.dice.flatMap((die): Piece[] => {
    if (die.sides === 100) {
      if (roll.masked) {
        return [
          { shape: 10, text: "masked", faceValue: arbitraryFace(10, random), dropped: false },
          { shape: 10, text: "masked", faceValue: arbitraryFace(10, random), dropped: false },
        ];
      }
      const { tens, units } = splitPercentile(die.value);
      return [
        { shape: 10, text: "tens", faceValue: tens, dropped: die.dropped },
        { shape: 10, text: "number", faceValue: units, dropped: die.dropped },
      ];
    }
    if (isModeled(die.sides)) {
      return roll.masked
        ? [{ shape: die.sides, text: "masked", faceValue: arbitraryFace(die.sides, random), dropped: false }]
        : [{ shape: die.sides, text: "number", faceValue: faceValueOf(die.sides, die.value), dropped: die.dropped }];
    }
    // an unusual size: a d20 body with the number on every face, so whichever face is up shows it
    return [
      roll.masked
        ? { shape: 20, text: "masked", faceValue: arbitraryFace(20, random), dropped: false }
        : { shape: 20, text: { fixed: String(die.value) }, faceValue: arbitraryFace(20, random), dropped: die.dropped },
    ];
  }).slice(0, MAX_TRAY_DICE);
}

/**
 * The dice shown lying on the tray before a roll, one per die in the chosen formula. They land on
 * any face: nothing has been rolled yet, so the numbers showing mean nothing.
 */
export function previewPieces(sides: readonly number[], random: () => number = Math.random): Piece[] {
  return sides
    .flatMap((n): Piece[] => {
      if (n === 100) {
        return [
          { shape: 10, text: "tens", faceValue: arbitraryFace(10, random), dropped: false },
          { shape: 10, text: "number", faceValue: arbitraryFace(10, random), dropped: false },
        ];
      }
      const shape: DieShape = isModeled(n) ? n : 20;
      return [{ shape, text: "number", faceValue: arbitraryFace(shape, random), dropped: false }];
    })
    .slice(0, CAPACITY);
}
