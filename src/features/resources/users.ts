import { cleanName, isUserId, type Actor } from "./logic";
import type { TokenView } from "./types";

/**
 * Users are the people a token can be linked to:
 *  - real players: Owlbear players (we remember the names of the ones we have seen, so an
 *    offline player is still shown by name)
 *  - virtual players: made up by the DM, for people at the table who are not on Owlbear
 * This file is pure: it decides what a user operation does; storage.ts applies the result.
 */

export const MAX_VIRTUAL = 20;
export const MAX_KNOWN = 30;
export const MAX_ACTIVE = 60;

const VIRTUAL_ID = /^v-[0-9a-f]{8}$/;
export const isVirtualId = (id: string): boolean => VIRTUAL_ID.test(id);

export interface NamedUser {
  id: string;
  name: string;
}
export interface ActiveEntry {
  userId: string;
  tokenId: string;
}

/** Stored in room metadata. Lists (not objects keyed by id) so odd ids can never clash with built-in property names. */
export interface UsersConfig {
  version: 1;
  /** May players register tokens themselves? */
  allowPlayerClaim: boolean;
  virtual: NamedUser[];
  /** Real players seen so far. */
  known: NamedUser[];
  /** Each user's one active token. */
  active: ActiveEntry[];
}

export function defaultUsers(): UsersConfig {
  return { version: 1, allowPlayerClaim: true, virtual: [], known: [], active: [] };
}

const cleanList = (raw: unknown, accept: (id: string) => boolean, cap: number): NamedUser[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: NamedUser[] = [];
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (!isUserId(e.id) || !accept(e.id) || seen.has(e.id)) continue;
    const name = typeof e.name === "string" ? cleanName(e.name) : null;
    seen.add(e.id);
    out.push({ id: e.id, name: name ?? e.id });
    if (out.length >= cap) break;
  }
  return out;
};

/** Reads the users config from room metadata, dropping anything malformed. */
export function parseUsers(raw: unknown): UsersConfig {
  if (typeof raw !== "object" || raw === null) return defaultUsers();
  const r = raw as Record<string, unknown>;

  const active: ActiveEntry[] = [];
  const seen = new Set<string>();
  if (Array.isArray(r.active)) {
    for (const entry of r.active) {
      if (typeof entry !== "object" || entry === null) continue;
      const e = entry as Record<string, unknown>;
      if (!isUserId(e.userId) || !isUserId(e.tokenId) || seen.has(e.userId)) continue;
      seen.add(e.userId);
      active.push({ userId: e.userId, tokenId: e.tokenId });
      if (active.length >= MAX_ACTIVE) break;
    }
  }

  return {
    version: 1,
    allowPlayerClaim: r.allowPlayerClaim !== false,
    virtual: cleanList(r.virtual, isVirtualId, MAX_VIRTUAL),
    known: cleanList(r.known, (id) => !isVirtualId(id), MAX_KNOWN),
    active,
  };
}

/** Ids a token may be linked to: virtual users, players seen before, and players online now. */
export function validUserIds(users: UsersConfig, liveIds: readonly string[]): Set<string> {
  return new Set([...users.virtual.map((u) => u.id), ...users.known.map((u) => u.id), ...liveIds]);
}

// ----------------------------------------------------------------- operations

export type UserOp =
  | { kind: "createVirtual"; name: string }
  | { kind: "renameVirtual"; id: string; name: string }
  | { kind: "deleteVirtual"; id: string }
  | { kind: "linkVirtual"; virtualId: string; playerId: string }
  | { kind: "setActive"; userId: string; tokenId: string | null }
  | { kind: "setAllowClaim"; allow: boolean }
  /** Internal, run by the DM's client: remember the names of the players that are online. */
  | { kind: "rememberPlayers"; players: NamedUser[] }
  /** Internal, run by the DM's client: forget active tokens that were deleted, unregistered or given to someone else. */
  | { kind: "pruneActive"; removedTokenIds: string[]; bound: { tokenId: string; userId: string | null }[] };

/** Changes that must also be made to tokens (item metadata), which this pure file cannot do. */
export type UserEffect = { kind: "unbind"; userId: string } | { kind: "retarget"; from: string; to: string };

export type UserFailure = "forbidden" | "invalid" | "limit" | "unknown-user" | "unknown-token";

export interface UserOpContext {
  actor: Actor;
  makeId: () => string;
  validUserIds: ReadonlySet<string>;
  /** For setActive: the user the token is linked to (null = nobody); undefined = no such registered token. */
  tokenUserId?: string | null | undefined;
}

export type UserOpResult = { ok: true; users: UsersConfig; effects: UserEffect[] } | { ok: false; reason: UserFailure };

const fail = (reason: UserFailure): UserOpResult => ({ ok: false, reason });
const ok = (users: UsersConfig, effects: UserEffect[] = []): UserOpResult => ({ ok: true, users, effects });

export function applyUserOp(users: UsersConfig, op: UserOp, ctx: UserOpContext): UserOpResult {
  const isGm = ctx.actor.role === "GM";

  if (op.kind === "setActive") {
    // The DM may set anyone's active token; a player only their own.
    if (!isGm && !(ctx.actor.role === "PLAYER" && ctx.actor.id === op.userId)) return fail("forbidden");
    if (!ctx.validUserIds.has(op.userId)) return fail("unknown-user");
    const others = users.active.filter((a) => a.userId !== op.userId);
    if (op.tokenId === null) return ok({ ...users, active: others });
    if (ctx.tokenUserId === undefined) return fail("unknown-token");
    if (ctx.tokenUserId !== op.userId) return fail("invalid"); // only a token linked to this user
    if (others.length >= MAX_ACTIVE) return fail("limit");
    return ok({ ...users, active: [...others, { userId: op.userId, tokenId: op.tokenId }] });
  }

  if (!isGm) return fail("forbidden");

  switch (op.kind) {
    case "createVirtual": {
      const name = cleanName(op.name);
      const id = ctx.makeId();
      if (!name || !isVirtualId(id) || users.virtual.some((u) => u.id === id)) return fail("invalid");
      if (users.virtual.length >= MAX_VIRTUAL) return fail("limit");
      return ok({ ...users, virtual: [...users.virtual, { id, name }] });
    }

    case "renameVirtual": {
      const name = cleanName(op.name);
      if (!name) return fail("invalid");
      if (!users.virtual.some((u) => u.id === op.id)) return fail("unknown-user");
      return ok({ ...users, virtual: users.virtual.map((u) => (u.id === op.id ? { ...u, name } : u)) });
    }

    case "deleteVirtual": {
      if (!users.virtual.some((u) => u.id === op.id)) return fail("unknown-user");
      return ok(
        { ...users, virtual: users.virtual.filter((u) => u.id !== op.id), active: users.active.filter((a) => a.userId !== op.id) },
        [{ kind: "unbind", userId: op.id }],
      );
    }

    case "linkVirtual": {
      if (!users.virtual.some((u) => u.id === op.virtualId)) return fail("unknown-user");
      if (!isUserId(op.playerId) || isVirtualId(op.playerId) || !ctx.validUserIds.has(op.playerId)) return fail("unknown-user");
      const fromVirtual = users.active.find((a) => a.userId === op.virtualId);
      const playerHasOne = users.active.some((a) => a.userId === op.playerId);
      let active = users.active.filter((a) => a.userId !== op.virtualId);
      // The real player keeps their own active token if they have one; otherwise they inherit the virtual one.
      if (fromVirtual && !playerHasOne) active = [...active, { userId: op.playerId, tokenId: fromVirtual.tokenId }];
      return ok(
        { ...users, virtual: users.virtual.filter((u) => u.id !== op.virtualId), active },
        [{ kind: "retarget", from: op.virtualId, to: op.playerId }],
      );
    }

    case "setAllowClaim":
      return ok({ ...users, allowPlayerClaim: op.allow });

    case "rememberPlayers": {
      const known = [...users.known];
      for (const player of op.players) {
        if (!isUserId(player.id) || isVirtualId(player.id)) continue;
        const name = cleanName(player.name) ?? player.id;
        const at = known.findIndex((k) => k.id === player.id);
        if (at >= 0) known[at] = { id: player.id, name };
        else if (known.length < MAX_KNOWN) known.push({ id: player.id, name });
      }
      return ok({ ...users, known });
    }

    case "pruneActive": {
      const removed = new Set(op.removedTokenIds);
      const boundTo = new Map(op.bound.map((b) => [b.tokenId, b.userId]));
      const active = users.active.filter((a) => {
        if (removed.has(a.tokenId)) return false;
        // The token exists but now belongs to somebody else (or nobody).
        return !boundTo.has(a.tokenId) || boundTo.get(a.tokenId) === a.userId;
      });
      return ok({ ...users, active });
    }
  }
}

/** Only `setActive` may come from a player's client; everything else is DM-only or internal. */
export function parsePlayerUserOp(raw: unknown): Extract<UserOp, { kind: "setActive" }> | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== "setActive" || !isUserId(r.userId)) return null;
  if (r.tokenId === null) return { kind: "setActive", userId: r.userId, tokenId: null };
  return isUserId(r.tokenId) ? { kind: "setActive", userId: r.userId, tokenId: r.tokenId } : null;
}

// ----------------------------------------------------------------- views

export interface UserView {
  id: string;
  name: string;
  kind: "real" | "virtual";
  /** Real players: is the player in the room right now? Virtual users are always "online". */
  online: boolean;
}

/** Everyone a token can be linked to, for lists: online players, then offline players, then virtual users. */
export function buildUserViews(users: UsersConfig, live: readonly NamedUser[]): UserView[] {
  const liveIds = new Set(live.map((p) => p.id));
  return [
    ...live.map((p): UserView => ({ id: p.id, name: p.name, kind: "real", online: true })),
    ...users.known.filter((k) => !liveIds.has(k.id)).map((k): UserView => ({ id: k.id, name: k.name, kind: "real", online: false })),
    ...users.virtual.map((v): UserView => ({ id: v.id, name: v.name, kind: "virtual", online: true })),
  ];
}

export interface TokenGroups {
  /** Every user, with the tokens linked to them (possibly none). */
  byUser: { user: UserView; tokens: TokenView[] }[];
  /** Controlled by the DM and linked to nobody (enemies are not here: they have their own list). */
  dm: TokenView[];
  /** Player-side but linked to nobody (and not an enemy). */
  unassigned: TokenView[];
  /** Enemies linked to nobody. Shown in the enemies tab, kept out of the other lists so no token is listed twice. */
  enemies: TokenView[];
  /** Linked to a user that is no longer known (for example a deleted virtual user in another scene). */
  orphaned: TokenView[];
}

/** Sorts registered tokens into the groups the DM's player list shows. */
export function groupTokens(users: readonly UserView[], tokens: readonly TokenView[]): TokenGroups {
  const byUser = users.map((user) => ({ user, tokens: [] as TokenView[] }));
  const index = new Map(byUser.map((entry) => [entry.user.id, entry]));
  const groups: TokenGroups = { byUser, dm: [], unassigned: [], enemies: [], orphaned: [] };

  for (const token of tokens) {
    const data = token.data;
    if (!data) continue;
    if (data.userId !== null) {
      const entry = index.get(data.userId);
      if (entry) entry.tokens.push(token);
      else groups.orphaned.push(token);
    } else if (data.faction === "enemy") groups.enemies.push(token);
    else if (data.controller === "dm") groups.dm.push(token);
    else groups.unassigned.push(token);
  }
  return groups;
}
