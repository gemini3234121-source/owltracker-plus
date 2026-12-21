import { cleanName, isGroupId, isUserId, type Actor } from "../resources/logic";
import { isVirtualId } from "../resources/users";

/**
 * Enemy management (phase 4). This file is pure: it decides what an enemy operation does and
 * who may do what; storage.ts applies the result to Owlbear.
 *
 * Where things live:
 *  - on each token (item metadata, see TokenResources): faction, inEncounter ("Current Enemies"), groupId
 *  - in room metadata (EnemiesConfig below): the enemy groups, and which players the DM allowed to
 *    select enemies or to damage them
 *
 * Enemy classification is not ownership: an enemy may have no owner and is still a valid target.
 */

export const MAX_GROUPS = 12;
/** One grant per real player, so the cap matches the number of players we remember. */
export const MAX_GRANTS = 30;

export interface EnemyGroup {
  id: string;
  name: string;
}

/** What the DM allowed one real player to do with enemies. damage implies select. */
export interface PlayerGrant {
  userId: string;
  select: boolean;
  /** Stored now; nothing checks it until the Apply Engine (phase 8). */
  damage: boolean;
}

/** Stored in room metadata. Lists, not objects keyed by id, so odd ids can never clash with built-in property names. */
export interface EnemiesConfig {
  version: 1;
  groups: EnemyGroup[];
  grants: PlayerGrant[];
}

export function defaultEnemies(): EnemiesConfig {
  return { version: 1, groups: [], grants: [] };
}

/** Reads the enemies config from room metadata, dropping anything malformed. */
export function parseEnemies(raw: unknown): EnemiesConfig {
  if (typeof raw !== "object" || raw === null) return defaultEnemies();
  const r = raw as Record<string, unknown>;

  const groups: EnemyGroup[] = [];
  const seenGroups = new Set<string>();
  if (Array.isArray(r.groups)) {
    for (const entry of r.groups) {
      if (typeof entry !== "object" || entry === null) continue;
      const e = entry as Record<string, unknown>;
      if (!isGroupId(e.id) || seenGroups.has(e.id)) continue;
      const name = typeof e.name === "string" ? cleanName(e.name) : null;
      seenGroups.add(e.id);
      groups.push({ id: e.id, name: name ?? e.id });
      if (groups.length >= MAX_GROUPS) break;
    }
  }

  const grants: PlayerGrant[] = [];
  const seenUsers = new Set<string>();
  if (Array.isArray(r.grants)) {
    for (const entry of r.grants) {
      if (typeof entry !== "object" || entry === null) continue;
      const e = entry as Record<string, unknown>;
      // Virtual players have no client of their own: the DM acts for them, so they never get grants.
      if (!isUserId(e.userId) || isVirtualId(e.userId) || seenUsers.has(e.userId)) continue;
      const damage = e.damage === true;
      const select = e.select === true || damage;
      if (!select) continue;
      seenUsers.add(e.userId);
      grants.push({ userId: e.userId, select, damage });
      if (grants.length >= MAX_GRANTS) break;
    }
  }

  return { version: 1, groups, grants };
}

// ----------------------------------------------------------------- operations

export type EnemyPermission = "select" | "damage";

export type EnemyOp =
  | { kind: "createGroup"; name: string }
  | { kind: "renameGroup"; id: string; name: string }
  | { kind: "deleteGroup"; id: string }
  | { kind: "setGrant"; userId: string; permission: EnemyPermission; allowed: boolean };

/** Changes that must also be made to tokens (item metadata), which this pure file cannot do. */
export type EnemyEffect = { kind: "clearGroup"; groupId: string };

export type EnemyFailure = "forbidden" | "invalid" | "limit" | "unknown-group" | "unknown-user";

export interface EnemyOpContext {
  actor: Actor;
  makeId: () => string;
  /** Real players the room knows (online now or seen before). Virtual players are not valid here. */
  validPlayerIds: ReadonlySet<string>;
}

export type EnemyOpResult = { ok: true; config: EnemiesConfig; effects: EnemyEffect[] } | { ok: false; reason: EnemyFailure };

const fail = (reason: EnemyFailure): EnemyOpResult => ({ ok: false, reason });
const ok = (config: EnemiesConfig, effects: EnemyEffect[] = []): EnemyOpResult => ({ ok: true, config, effects });

/** Only the DM changes the enemies config; players never send these. */
export function applyEnemyOp(config: EnemiesConfig, op: EnemyOp, ctx: EnemyOpContext): EnemyOpResult {
  if (ctx.actor.role !== "GM") return fail("forbidden");

  switch (op.kind) {
    case "createGroup": {
      const name = cleanName(op.name);
      const id = ctx.makeId();
      if (!name || !isGroupId(id) || config.groups.some((g) => g.id === id)) return fail("invalid");
      if (config.groups.length >= MAX_GROUPS) return fail("limit");
      return ok({ ...config, groups: [...config.groups, { id, name }] });
    }

    case "renameGroup": {
      const name = cleanName(op.name);
      if (!name) return fail("invalid");
      if (!config.groups.some((g) => g.id === op.id)) return fail("unknown-group");
      return ok({ ...config, groups: config.groups.map((g) => (g.id === op.id ? { ...g, name } : g)) });
    }

    case "deleteGroup": {
      if (!config.groups.some((g) => g.id === op.id)) return fail("unknown-group");
      return ok({ ...config, groups: config.groups.filter((g) => g.id !== op.id) }, [{ kind: "clearGroup", groupId: op.id }]);
    }

    case "setGrant": {
      if (!isUserId(op.userId) || isVirtualId(op.userId) || !ctx.validPlayerIds.has(op.userId)) return fail("unknown-user");
      const before = config.grants.find((g) => g.userId === op.userId);
      const next: PlayerGrant = before ? { ...before } : { userId: op.userId, select: false, damage: false };
      if (op.permission === "select") {
        next.select = op.allowed;
        if (!op.allowed) next.damage = false; // no select, no damage
      } else {
        next.damage = op.allowed;
        if (op.allowed) next.select = true; // damaging needs selecting
      }
      const empty = !next.select && !next.damage;
      if (empty) return ok({ ...config, grants: config.grants.filter((g) => g.userId !== op.userId) });
      if (!before) {
        if (config.grants.length >= MAX_GRANTS) return fail("limit");
        return ok({ ...config, grants: [...config.grants, next] });
      }
      return ok({ ...config, grants: config.grants.map((g) => (g.userId === op.userId ? next : g)) });
    }
  }
}

// ----------------------------------------------------------------- permissions

type Role = "GM" | "PLAYER";

const grantOf = (config: EnemiesConfig, playerId: string | null): PlayerGrant | undefined =>
  playerId === null ? undefined : config.grants.find((g) => g.userId === playerId);

/** The DM always may. A player may only when the DM granted it to them. */
export function canSelectEnemies(config: EnemiesConfig, role: Role | null, playerId: string | null): boolean {
  if (role === "GM") return true;
  return role === "PLAYER" && grantOf(config, playerId)?.select === true;
}

/** Same rule for damage. Nothing enforces this yet: the Apply Engine (phase 8) will. */
export function canDamageEnemies(config: EnemiesConfig, role: Role | null, playerId: string | null): boolean {
  if (role === "GM") return true;
  return role === "PLAYER" && grantOf(config, playerId)?.damage === true;
}

// ----------------------------------------------------------------- views

/** The few things about an enemy token that the enemy lists need (no resource values). */
export interface EnemyToken {
  id: string;
  name: string;
  inEncounter: boolean;
  groupId: string | null;
  /** Linked to a user (an enemy with an owner is allowed: owner and faction are separate). */
  userId: string | null;
}

export interface EnemyBucket {
  /** null = tokens that are in no group. */
  group: EnemyGroup | null;
  tokens: EnemyToken[];
}

export interface EnemyLists {
  /** "Current Enemies": in the running encounter, one bucket per group that has any, then the ungrouped ones. */
  current: EnemyBucket[];
  /** Classified as enemies but not in the running encounter. */
  reserve: EnemyToken[];
}

/**
 * Sorts enemy tokens into the lists the enemies tab shows. A token whose group no longer exists
 * (for example the group was deleted while another scene was open) counts as ungrouped.
 */
export function groupEnemies(config: EnemiesConfig, tokens: readonly EnemyToken[]): EnemyLists {
  const byGroup = new Map<string, EnemyToken[]>(config.groups.map((g) => [g.id, []]));
  const ungrouped: EnemyToken[] = [];
  const reserve: EnemyToken[] = [];

  for (const token of tokens) {
    if (!token.inEncounter) {
      reserve.push(token);
      continue;
    }
    const bucket = token.groupId === null ? undefined : byGroup.get(token.groupId);
    if (bucket) bucket.push(token);
    else ungrouped.push(token);
  }

  const current: EnemyBucket[] = config.groups
    .map((group): EnemyBucket => ({ group, tokens: byGroup.get(group.id) ?? [] }))
    .filter((bucket) => bucket.tokens.length > 0);
  if (ungrouped.length > 0) current.push({ group: null, tokens: ungrouped });
  return { current, reserve };
}

/**
 * The enemies this person may select as targets: the Current Enemies, for the DM and for players
 * the DM allowed. Anyone else gets nothing. (The target resolver of phase 6 builds on this.)
 */
export function selectableEnemies(
  config: EnemiesConfig,
  role: Role | null,
  playerId: string | null,
  tokens: readonly EnemyToken[],
): EnemyToken[] {
  if (!canSelectEnemies(config, role, playerId)) return [];
  return tokens.filter((token) => token.inEncounter);
}
