import { describe, expect, it } from "vitest";
import { canClaimToken, canEditToken, canManageTemplates, canManageUsers, canSetActive, canViewToken, visibleResources } from "./permissions";
import type { TokenResources } from "./types";

const base = (over: Partial<TokenResources> = {}): TokenResources => ({
  version: 3,
  userId: null,
  controller: "dm",
  faction: "neutral",
  inEncounter: false,
  groupId: null,
  sharedWithPlayers: false,
  resources: [
    { id: "r-1", name: "Health", color: "#e5534b", type: "bar", current: 5, max: 10, visibleToPlayers: true, hiddenOnMap: false },
    { id: "r-2", name: "Secret", color: "#9b7bd6", type: "number", current: 2, max: null, visibleToPlayers: false, hiddenOnMap: false },
  ],
  ...over,
});

describe("viewing", () => {
  it("the DM sees everything", () => {
    expect(canViewToken("GM", base())).toBe(true);
    expect(visibleResources("GM", base())).toHaveLength(2);
  });

  it("players see player-side tokens completely", () => {
    const token = base({ controller: "players" });
    expect(canViewToken("PLAYER", token)).toBe(true);
    expect(visibleResources("PLAYER", token).map((r) => r.id)).toEqual(["r-1", "r-2"]);
  });

  it("players see a DM token only when it is shared, and then only the visible values", () => {
    expect(canViewToken("PLAYER", base())).toBe(false);
    expect(visibleResources("PLAYER", base())).toEqual([]);
    const shared = base({ sharedWithPlayers: true });
    expect(canViewToken("PLAYER", shared)).toBe(true);
    expect(visibleResources("PLAYER", shared).map((r) => r.id)).toEqual(["r-1"]);
  });

  it("nobody sees a token that is not registered, except the DM's own list", () => {
    expect(canViewToken("PLAYER", null)).toBe(false);
    expect(canViewToken(null, base({ controller: "players" }))).toBe(false);
  });
});

describe("editing", () => {
  it("the DM edits any token; players edit every player-side token and never a DM one", () => {
    expect(canEditToken("GM", base())).toBe(true);
    expect(canEditToken("PLAYER", base({ controller: "players", userId: "p1" }))).toBe(true);
    expect(canEditToken("PLAYER", base({ controller: "players", userId: "p2" }))).toBe(true);
    expect(canEditToken("PLAYER", base({ controller: "players" }))).toBe(true);
    expect(canEditToken("PLAYER", base({ controller: "dm", userId: "p1" }))).toBe(false);
    expect(canEditToken("PLAYER", base({ controller: "dm", sharedWithPlayers: true }))).toBe(false);
    expect(canEditToken("PLAYER", null)).toBe(false);
    expect(canEditToken(null, base({ controller: "players" }))).toBe(false);
  });
});

describe("claiming, active token and management", () => {
  it("players may register an unregistered claimable token only when the DM allows it", () => {
    expect(canClaimToken("PLAYER", { data: null, canClaim: true }, true)).toBe(true);
    expect(canClaimToken("PLAYER", { data: null, canClaim: true }, false)).toBe(false);
    expect(canClaimToken("PLAYER", { data: null, canClaim: false }, true)).toBe(false);
    expect(canClaimToken("PLAYER", { data: base(), canClaim: true }, true)).toBe(false);
    expect(canClaimToken("GM", { data: null, canClaim: false }, false)).toBe(true);
    expect(canClaimToken(null, { data: null, canClaim: true }, true)).toBe(false);
  });

  it("a player can make only a token linked to themselves their active one", () => {
    const mine = base({ userId: "p1", controller: "players" });
    expect(canSetActive("PLAYER", "p1", mine)).toBe(true);
    expect(canSetActive("PLAYER", "p2", mine)).toBe(false);
    expect(canSetActive("PLAYER", "p1", base({ controller: "players" }))).toBe(false);
    expect(canSetActive("PLAYER", "p1", null)).toBe(false);
    expect(canSetActive("GM", null, mine)).toBe(true);
    expect(canSetActive("GM", null, base())).toBe(false);
  });

  it("only the DM manages presets and users", () => {
    for (const fn of [canManageTemplates, canManageUsers]) {
      expect(fn("GM")).toBe(true);
      expect(fn("PLAYER")).toBe(false);
      expect(fn(null)).toBe(false);
    }
  });
});
