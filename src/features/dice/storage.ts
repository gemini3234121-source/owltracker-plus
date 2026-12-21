import OBR from "@owlbear-rodeo/sdk";
import { CHANNELS, METADATA_KEYS } from "../../constants";
import {
  applyDiceOp,
  canRoll,
  effectiveVisibility,
  makeRoll,
  parseDice,
  planSends,
  type DiceConfig,
  type DiceFailure,
  type DiceOp,
  type RollRecord,
  type Visibility,
} from "./dice";
import type { ExprError } from "./expression";

export async function loadDice(): Promise<DiceConfig> {
  const metadata = await OBR.room.getMetadata();
  return parseDice(metadata[METADATA_KEYS.dice]);
}

export function subscribeDice(callback: (config: DiceConfig) => void): () => void {
  return OBR.room.onMetadataChange((metadata) => callback(parseDice(metadata[METADATA_KEYS.dice])));
}

/** DM only: changes the dice settings. Re-reads the room first so two edits do not overwrite each other. */
export async function changeDice(op: DiceOp): Promise<DiceFailure | null> {
  const role = await OBR.player.getRole();
  const result = applyDiceOp(await loadDice(), op, { role });
  if (!result.ok) return result.reason;
  await OBR.room.setMetadata({ [METADATA_KEYS.dice]: result.config });
  return null;
}

/** Sends a finished roll to the clients that may see it (see planSends for who gets what). */
export async function publishRoll(roll: RollRecord): Promise<void> {
  for (const { destination, message } of planSends(roll)) {
    await OBR.broadcast.sendMessage(CHANNELS.diceResult, message, { destination });
  }
}

/**
 * Rolls for `roller` in the mode the settings allow and publishes the result.
 * Runs only on a DM's client: that is where every number is chosen.
 */
export async function rollAndPublish(
  expression: string,
  requested: Visibility,
  roller: { id: string; name: string; role: "GM" | "PLAYER" },
  config?: DiceConfig,
): Promise<ExprError | "forbidden" | null> {
  const settings = config ?? (await loadDice());
  if (!canRoll(settings, roller.role)) return "forbidden";
  // the dice are thrown in the physics simulation and read off when they lie still (loaded on first use)
  const { physicalDeps } = await import("./physicsRoll");
  const deps = await physicalDeps(expression, { now: () => Date.now(), makeId: () => crypto.randomUUID() });
  const made = makeRoll(expression, roller, effectiveVisibility(settings, roller.role, requested), deps);
  if (!made.ok) return made.error;
  await publishRoll(made.roll);
  return null;
}

/**
 * What the Roll button calls.
 *  - the DM's client rolls and publishes at once
 *  - a player's client asks the DM's client, which checks the settings, rolls and publishes
 * Returns a refusal known immediately (bad expression, not allowed), otherwise null.
 */
export async function dispatchRoll(expression: string, requested: Visibility): Promise<ExprError | "forbidden" | null> {
  const role = await OBR.player.getRole();
  if (role === "GM") {
    return rollAndPublish(expression, requested, { id: OBR.player.id, name: await OBR.player.getName(), role });
  }
  if (!canRoll(await loadDice(), role)) return "forbidden";
  await OBR.broadcast.sendMessage(CHANNELS.diceRequest, { opId: crypto.randomUUID(), expression, visibility: requested }, { destination: "REMOTE" });
  return null;
}
