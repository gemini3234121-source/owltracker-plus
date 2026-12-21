import type { TokenResource, TokenResources, TokenView } from "./types";

export type Role = "GM" | "PLAYER";

/**
 * Central place for "who may do what" as far as the UI is concerned. The rules that
 * actually decide whether a change is applied live in applyOp (logic.ts), which the
 * DM's client runs for every player request. Owlbear extensions run in the browser,
 * so none of this is a hard security boundary (see README).
 *
 * The model: a token is either player-side (controller "players": every player can see
 * and edit it) or DM-controlled (players cannot edit it; they can only view it if the DM shares it).
 */
export const canManageTemplates = (role: Role | null): boolean => role === "GM";

export const canManageUsers = (role: Role | null): boolean => role === "GM";

/** The DM sees every registered token; players see player-side tokens and DM tokens the DM shared. */
export function canViewToken(role: Role | null, data: TokenResources | null): boolean {
  if (role === "GM") return true;
  if (role !== "PLAYER" || !data) return false;
  return data.controller === "players" || data.sharedWithPlayers;
}

/** The DM may edit any token; a player only player-side tokens (not just their own). */
export function canEditToken(role: Role | null, data: TokenResources | null): boolean {
  if (!data) return false;
  if (role === "GM") return true;
  return role === "PLAYER" && data.controller === "players";
}

/** Can this person register the token right now? Players need the DM's "players may register" switch on. */
export function canClaimToken(
  role: Role | null,
  token: Pick<TokenView, "data" | "canClaim">,
  allowPlayerClaim: boolean,
): boolean {
  if (token.data !== null) return false;
  if (role === "GM") return true;
  return role === "PLAYER" && token.canClaim && allowPlayerClaim;
}

/** DM sees everything; on player-side tokens everyone sees everything; on shared DM tokens only resources marked visible. */
export function visibleResources(role: Role | null, data: TokenResources | null): TokenResource[] {
  if (!data || !canViewToken(role, data)) return [];
  if (canEditToken(role, data)) return data.resources;
  return data.resources.filter((r) => r.visibleToPlayers);
}

/** Players may set only their own token as "active" (the DM may set anyone's). */
export function canSetActive(role: Role | null, playerId: string | null, data: TokenResources | null): boolean {
  if (!data || data.userId === null) return false;
  if (role === "GM") return true;
  return role === "PLAYER" && playerId !== null && data.userId === playerId;
}
