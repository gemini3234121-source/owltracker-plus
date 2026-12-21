import OBR, { isImage, type Item } from "@owlbear-rodeo/sdk";
import { METADATA_KEYS } from "../../constants";
import { loadEnemies } from "../enemies/storage";
import {
  applyOp,
  parseConfig,
  parseTokenResources,
  retargetUser,
  unbindUser,
  type Actor,
  type OpFailure,
  type TokenOp,
} from "./logic";
import type { ResourceConfig, ResourceTemplate, TokenView } from "./types";
import {
  applyUserOp,
  parseUsers,
  validUserIds,
  type NamedUser,
  type UserEffect,
  type UserFailure,
  type UserOp,
  type UsersConfig,
} from "./users";

/** Only the DM client may write the preset list or the users list. */
async function requireGm(): Promise<void> {
  if ((await OBR.player.getRole()) !== "GM") throw new Error("GM only");
}

// ------------------------------------------------------- preset config

export async function loadConfig(): Promise<ResourceConfig> {
  const metadata = await OBR.room.getMetadata();
  return parseConfig(metadata[METADATA_KEYS.config]);
}

export function subscribeConfig(callback: (config: ResourceConfig) => void): () => void {
  return OBR.room.onMetadataChange((metadata) => callback(parseConfig(metadata[METADATA_KEYS.config])));
}

export async function saveConfig(config: ResourceConfig): Promise<void> {
  await requireGm();
  await OBR.room.setMetadata({ [METADATA_KEYS.config]: config });
}

// ------------------------------------------------------------- users

export async function loadUsers(): Promise<UsersConfig> {
  const metadata = await OBR.room.getMetadata();
  return parseUsers(metadata[METADATA_KEYS.users]);
}

export function subscribeUsers(callback: (users: UsersConfig) => void): () => void {
  return OBR.room.onMetadataChange((metadata) => callback(parseUsers(metadata[METADATA_KEYS.users])));
}

/** The real players in the room right now (the DM is not a user). */
export async function loadLivePlayers(): Promise<NamedUser[]> {
  const party = await OBR.party.getPlayers();
  return party.filter((p) => p.role === "PLAYER").map((p) => ({ id: p.id, name: p.name }));
}

export function subscribeLivePlayers(callback: (players: NamedUser[]) => void): () => void {
  return OBR.party.onChange((party) =>
    callback(party.filter((p) => p.role === "PLAYER").map((p) => ({ id: p.id, name: p.name }))),
  );
}

// ------------------------------------------------------------ token data

/** Players may only register character-layer images. */
const isClaimable = (item: Item): boolean => isImage(item) && item.layer === "CHARACTER";

export function toTokenView(item: Item): TokenView {
  const label = isImage(item) ? item.text.plainText.trim() : "";
  return {
    id: item.id,
    name: label || item.name,
    data: parseTokenResources(item.metadata[METADATA_KEYS.token]),
    canClaim: isClaimable(item),
  };
}

export async function loadTokenViews(ids: string[]): Promise<TokenView[]> {
  const items = await OBR.scene.items.getItems(ids);
  return items.map(toTokenView);
}

/** Every token in the open scene that has data (for the DM's player list). */
export async function loadRegisteredTokenViews(): Promise<TokenView[]> {
  const items = await OBR.scene.items.getItems((item) => Object.hasOwn(item.metadata, METADATA_KEYS.token));
  return items.map(toTokenView).filter((view) => view.data !== null);
}

export function subscribeItems(callback: (items: Item[]) => void): () => void {
  return OBR.scene.items.onChange(callback);
}

const makeResourceId = (): string => `r-${crypto.randomUUID().slice(0, 8)}`;
const makeVirtualId = (): string => `v-${crypto.randomUUID().slice(0, 8)}`;

/** Everything applyOp needs to know about the room besides the token itself. */
export interface OpEnv {
  templates: readonly ResourceTemplate[];
  allowClaim: boolean;
  validUserIds: ReadonlySet<string>;
  validGroupIds: ReadonlySet<string>;
}

export async function loadOpEnv(): Promise<OpEnv> {
  const [config, users, live, enemies] = await Promise.all([loadConfig(), loadUsers(), loadLivePlayers(), loadEnemies()]);
  return {
    templates: config.resources,
    allowClaim: users.allowPlayerClaim,
    validUserIds: validUserIds(users, live.map((p) => p.id)),
    validGroupIds: new Set(enemies.groups.map((g) => g.id)),
  };
}

/**
 * Applies one operation to a token, deciding everything with applyOp (logic.ts).
 * The decision runs inside the update callback, on the token's CURRENT metadata, so a
 * "+1" is applied to the latest stored value rather than to a copy the UI read earlier.
 * Returns why it was refused, or null when it was applied.
 */
export async function applyTokenOp(tokenId: string, op: TokenOp, actor: Actor, env: OpEnv): Promise<OpFailure | null> {
  let failure: OpFailure | null = null;
  await OBR.scene.items.updateItems([tokenId], (items) => {
    for (const item of items) {
      const current = parseTokenResources(item.metadata[METADATA_KEYS.token]);
      const claimable = isClaimable(item) && item.visible;
      const result = applyOp(current, op, {
        actor,
        templates: env.templates,
        makeId: makeResourceId,
        claimable,
        allowClaim: env.allowClaim,
        validUserIds: env.validUserIds,
        validGroupIds: env.validGroupIds,
      });
      if (!result.ok) {
        failure = result.reason;
        continue;
      }
      if (result.data === null) delete item.metadata[METADATA_KEYS.token];
      else item.metadata[METADATA_KEYS.token] = result.data;
    }
  });
  return failure;
}

// ------------------------------------------------------- user operations

/** Changes to tokens that a user operation asks for (unlink a deleted user, move links to another user). */
async function applyEffects(effects: readonly UserEffect[]): Promise<void> {
  for (const effect of effects) {
    const from = effect.kind === "unbind" ? effect.userId : effect.from;
    const affected = await OBR.scene.items.getItems((item) => parseTokenResources(item.metadata[METADATA_KEYS.token])?.userId === from);
    if (affected.length === 0) continue;
    await OBR.scene.items.updateItems(
      affected.map((item) => item.id),
      (items) => {
        for (const item of items) {
          const data = parseTokenResources(item.metadata[METADATA_KEYS.token]);
          if (!data) continue;
          item.metadata[METADATA_KEYS.token] = effect.kind === "unbind" ? unbindUser(data, effect.userId) : retargetUser(data, effect.from, effect.to);
        }
      },
    );
  }
}

/**
 * Applies one user operation: decides with applyUserOp (users.ts), updates the affected
 * tokens, then saves the users list. Nothing is written when the operation changes nothing.
 * Returns why it was refused, or null when it was applied.
 */
export async function applyUserOpNow(op: UserOp, actor: Actor): Promise<UserFailure | null> {
  const [users, live] = await Promise.all([loadUsers(), loadLivePlayers()]);

  let tokenUserId: string | null | undefined;
  if (op.kind === "setActive" && op.tokenId !== null) {
    const [item] = await OBR.scene.items.getItems([op.tokenId]);
    const data = item ? parseTokenResources(item.metadata[METADATA_KEYS.token]) : null;
    tokenUserId = data ? data.userId : undefined;
  }

  const result = applyUserOp(users, op, {
    actor,
    makeId: makeVirtualId,
    validUserIds: validUserIds(users, live.map((p) => p.id)),
    tokenUserId,
  });
  if (!result.ok) return result.reason;

  await applyEffects(result.effects);
  if (JSON.stringify(result.users) !== JSON.stringify(users)) {
    await OBR.room.setMetadata({ [METADATA_KEYS.users]: result.users });
  }
  return null;
}
