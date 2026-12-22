import { describe, expect, it } from "vitest";
import { defaultConfig, parseConfig, setPanelShowsAll } from "./logic";
import { listAllTokens } from "./panelList";
import type { TokenResources, TokenView } from "./types";

const token = (id: string, patch: Partial<TokenResources> = {}): TokenView => ({
  id,
  name: id,
  canClaim: false,
  data: {
    version: 3,
    userId: null,
    controller: "players",
    faction: "player",
    inEncounter: false,
    groupId: null,
    sharedWithPlayers: false,
    resources: [
      { id: "h", name: "Health", color: "#ff0000", type: "bar", current: 1, max: 2, visibleToPlayers: true, hiddenOnMap: false },
    ],
    ...patch,
  },
});

const ids = (list: TokenView[]) => list.map((t) => t.id);

describe("listAllTokens", () => {
  const all = [token("c"), token("a"), token("secret", { controller: "dm" }), token("empty", { resources: [] })];

  it("puts selected tokens first without repeating them", () => {
    expect(ids(listAllTokens("GM", [token("c")], all))).toEqual(["c", "a", "secret"]);
  });

  it("does not show players a DM token that was not shared", () => {
    expect(ids(listAllTokens("PLAYER", [], all))).toEqual(["a", "c"]);
  });
});

describe("panelShowsAll setting", () => {
  it("is off by default and for rooms saved before it existed", () => {
    expect(defaultConfig().panelShowsAll).toBe(false);
    expect(parseConfig({ version: 1, showMapBars: true, resources: [] }).panelShowsAll).toBe(false);
  });

  it("survives a save and reload", () => {
    expect(parseConfig(setPanelShowsAll(defaultConfig(), true)).panelShowsAll).toBe(true);
  });
});
