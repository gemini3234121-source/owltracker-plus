import OBR, { isImage, type Item } from "@owlbear-rodeo/sdk";
import { METADATA_KEYS } from "../../constants";
import { parseTokenResources, unsetGroup, type Actor } from "../resources/logic";
import { isVirtualId, parseUsers, validUserIds } from "../resources/users";
import {
  applyEnemyOp,
  parseEnemies,
  type EnemiesConfig,
  type EnemyEffect,
  type EnemyFailure,
  type EnemyOp,
  type EnemyToken,
} from "./enemies";

// Kept free of imports from ../resources/storage: that file imports this one (to know which groups exist).

const makeGroupId = (): string => `g-${crypto.randomUUID().slice(0, 8)}`;

export async function loadEnemies(): Promise<EnemiesConfig> {
  const metadata = await OBR.room.getMetadata();
  return parseEnemies(metadata[METADATA_KEYS.enemies]);
}

export function subscribeEnemies(callback: (config: EnemiesConfig) => void): () => void {
  return OBR.room.onMetadataChange((metadata) => callback(parseEnemies(metadata[METADATA_KEYS.enemies])));
}

// ------------------------------------------------------------- enemy tokens

/** An enemy token's list entry, or null when the item is not a registered enemy. */
export function toEnemyToken(item: Item): EnemyToken | null {
  const data = parseTokenResources(item.metadata[METADATA_KEYS.token]);
  if (!data || data.faction !== "enemy") return null;
  const label = isImage(item) ? item.text.plainText.trim() : "";
  return { id: item.id, name: label || item.name, inEncounter: data.inEncounter, groupId: data.groupId, userId: data.userId };
}

export function enemyTokensOf(items: readonly Item[]): EnemyToken[] {
  const out: EnemyToken[] = [];
  for (const item of items) {
    if (!Object.hasOwn(item.metadata, METADATA_KEYS.token)) continue;
    const token = toEnemyToken(item);
    if (token) out.push(token);
  }
  return out;
}

export async function loadEnemyTokens(): Promise<EnemyToken[]> {
  const items = await OBR.scene.items.getItems((item) => Object.hasOwn(item.metadata, METADATA_KEYS.token));
  return enemyTokensOf(items);
}

// ------------------------------------------------------------ operations

/** Real players the room knows: online now or seen before. Virtual players never get enemy permissions. */
async function knownRealPlayerIds(): Promise<Set<string>> {
  const [metadata, party] = await Promise.all([OBR.room.getMetadata(), OBR.party.getPlayers()]);
  const users = parseUsers(metadata[METADATA_KEYS.users]);
  const live = party.filter((p) => p.role === "PLAYER").map((p) => p.id);
  return new Set([...validUserIds(users, live)].filter((id) => !isVirtualId(id)));
}

/** Takes the tokens of a deleted group out of it (only tokens in the open scene can be reached). */
async function applyEffects(effects: readonly EnemyEffect[]): Promise<void> {
  for (const effect of effects) {
    const affected = await OBR.scene.items.getItems((item) => parseTokenResources(item.metadata[METADATA_KEYS.token])?.groupId === effect.groupId);
    if (affected.length === 0) continue;
    await OBR.scene.items.updateItems(
      affected.map((item) => item.id),
      (items) => {
        for (const item of items) {
          const data = parseTokenResources(item.metadata[METADATA_KEYS.token]);
          if (data) item.metadata[METADATA_KEYS.token] = unsetGroup(data, effect.groupId);
        }
      },
    );
  }
}

/**
 * Applies one enemies-config operation: decides with applyEnemyOp (enemies.ts), updates the affected
 * tokens, then saves the config. Nothing is written when the operation changes nothing.
 * Returns why it was refused, or null when it was applied. DM only.
 */
export async function applyEnemyOpNow(op: EnemyOp, actor: Actor): Promise<EnemyFailure | null> {
  if (actor.role !== "GM" || (await OBR.player.getRole()) !== "GM") return "forbidden";
  const [config, validPlayerIds] = await Promise.all([loadEnemies(), knownRealPlayerIds()]);
  const result = applyEnemyOp(config, op, { actor, makeId: makeGroupId, validPlayerIds });
  if (!result.ok) return result.reason;

  await applyEffects(result.effects);
  if (JSON.stringify(result.config) !== JSON.stringify(config)) {
    await OBR.room.setMetadata({ [METADATA_KEYS.enemies]: result.config });
  }
  return null;
}
