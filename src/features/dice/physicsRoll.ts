/**
 * Rolls dice with the physics simulation. Runs on the DM's client only (that is where every roll is
 * made). The simulation is loaded on first use so the physics engine stays out of the panel's and
 * the background page's first load.
 */
import type { RollDeps } from "./dice";
import { parseExpression } from "./expression";
import { secureSeed } from "./physics/random";
import { rollDie as secureRollDie } from "./random";
import { bodiesFor, rollValuesFromBodies } from "./tray/trayRoll";

type Basics = Pick<RollDeps, "now" | "makeId">;

/**
 * The dice values of `expression` come from a physics roll (collisions and all), read off the
 * dice once everything lies still. Dice with no physical body (unusual sizes, dice past the limit)
 * and any expression the simulation cannot run fall back to the secure random generator.
 */
export async function physicalDeps(expression: string, basics: Basics): Promise<RollDeps> {
  const plain: RollDeps = { rollDie: (sides) => secureRollDie(sides), ...basics };
  const parsed = parseExpression(expression);
  if (!parsed.ok) return plain; // makeRoll reports the error
  const sides = parsed.value.dice.flatMap((die) => Array.from({ length: die.count }, () => die.sides));
  if (sides.length === 0) return plain;

  try {
    const { simulateRoll } = await import("./physics/sim");
    const seed = secureSeed();
    const bodies = bodiesFor(sides);
    const simulated = simulateRoll(seed, bodies.map((body) => body.shape));
    const values = rollValuesFromBodies(sides, bodies, simulated.values, secureRollDie);
    let next = 0;
    return {
      ...basics,
      seed,
      // evaluate() asks for the dice in reading order, which is the order the values were made in
      rollDie: (asked) => {
        const index = next++;
        return sides[index] === asked ? values[index]! : secureRollDie(asked);
      },
    };
  } catch (error) {
    console.warn("[OwlTracker+] the dice physics failed, rolling without it", error);
    return plain;
  }
}
