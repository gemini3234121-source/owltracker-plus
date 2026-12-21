import type { RollMessage } from "../dice";

/**
 * The most dice the tray shows and the physics simulates in one roll (a d100 is two dice). Kept apart
 * from the 3D and physics code so the panel can use it without loading either. Dice past this number
 * are still rolled (with the secure random generator) and counted, but not drawn.
 */
export const MAX_TRAY_DICE = 24;

/** How many physical dice a roll of these dice needs: a d100 is two d10. */
export const bodyCountOf = (sides: readonly number[]): number => sides.reduce((sum, n) => sum + (n === 100 ? 2 : 1), 0);

/** How many dice of this roll are not drawn because the tray is full. */
export function diceBeyondTray(message: RollMessage): number {
  const sides = message.view === "masked" ? message.dice : message.terms.flatMap((term) => Array.from({ length: term.count }, () => term.sides));
  return Math.max(0, bodyCountOf(sides) - MAX_TRAY_DICE);
}
