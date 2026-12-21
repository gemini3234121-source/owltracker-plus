import { describe, expect, it } from "vitest";
import {
  MAX_RESOURCES,
  MAX_TOKEN_RESOURCES,
  addTemplate,
  applyOp,
  createCustomTemplate,
  defaultConfig,
  normalizeResourceValue,
  parseConfig,
  parseTokenOp,
  parseTokenResources,
  removeTemplate,
  retargetUser,
  unsetGroup,
  roundValue,
  unbindUser,
  updateTemplate,
  type OpContext,
  type TokenOp,
} from "./logic";
import type { TokenResources } from "./types";

let counter = 0;
const makeId = () => `r-${++counter}`;
const templates = defaultConfig().resources;
const validUserIds = new Set(["p1", "p2", "v-aaaaaaaa"]);
const validGroupIds = new Set(["g-aaaaaaaa", "g-bbbbbbbb"]);

const gm: OpContext = { actor: { role: "GM" }, templates, makeId, claimable: true, allowClaim: true, validUserIds, validGroupIds };
const player = (id: string, claimable = true, allowClaim = true): OpContext => ({
  actor: { role: "PLAYER", id },
  templates,
  makeId,
  claimable,
  allowClaim,
  validUserIds,
  validGroupIds,
});

function must(data: TokenResources | null, op: TokenOp, ctx: OpContext): TokenResources {
  const result = applyOp(data, op, ctx);
  if (!result.ok || result.data === null) throw new Error(`expected success for ${op.kind}, got ${JSON.stringify(result)}`);
  return result.data;
}

/** A token a player registered: player-side and linked to p1. */
function owned(): TokenResources {
  return must(null, { kind: "register" }, player("p1"));
}
/** A token the DM registered: DM-controlled. */
function dmToken(): TokenResources {
  return must(null, { kind: "register" }, gm);
}

describe("values by type", () => {
  it("bars never go below 0 but may go above their max (overheal)", () => {
    expect(normalizeResourceValue("bar", { current: 15, max: 10 })).toEqual({ current: 15, max: 10 });
    expect(normalizeResourceValue("bar", { current: 99999, max: 10 })).toEqual({ current: 9999, max: 10 });
    expect(normalizeResourceValue("bar", { current: -3, max: 10 })).toEqual({ current: 0, max: 10 });
    expect(normalizeResourceValue("bar", { current: 4, max: null })).toEqual({ current: 4, max: 4 });
  });

  it("numbers and counters have no max and never go below 0", () => {
    for (const type of ["number", "counter"] as const) {
      expect(normalizeResourceValue(type, { current: -2, max: 9 })).toEqual({ current: 0, max: null });
    }
  });

  it("keep decimals, rounded to 2 places", () => {
    for (const type of ["number", "counter"] as const) {
      expect(normalizeResourceValue(type, { current: 7.6, max: null })).toEqual({ current: 7.6, max: null });
      expect(normalizeResourceValue(type, { current: 7.456, max: null })).toEqual({ current: 7.46, max: null });
    }
    expect(normalizeResourceValue("bar", { current: 7.5, max: 12.25 })).toEqual({ current: 7.5, max: 12.25 });
    expect(roundValue(0.1 + 0.2)).toBe(0.3);
  });

  it("checkboxes ignore decimals", () => {
    expect(normalizeResourceValue("checkbox", { current: 0.4, max: null })).toEqual({ current: 1, max: null });
    expect(normalizeResourceValue("checkbox", { current: 0, max: null })).toEqual({ current: 0, max: null });
  });
});

describe("presets", () => {
  it("ship Health (bar), Armor (number) and Sanity (bar)", () => {
    expect(defaultConfig().resources.map((r) => [r.id, r.type])).toEqual([
      ["health", "bar"],
      ["armor", "number"],
      ["sanity", "bar"],
    ]);
  });

  it("restore missing built-ins and keep custom ones", () => {
    const custom = { ...createCustomTemplate("mana"), name: "Mana" };
    expect(parseConfig({ resources: [custom] }).resources.map((r) => r.id)).toEqual(["health", "armor", "sanity", "mana"]);
  });

  it("migrate presets saved before types existed", () => {
    const parsed = parseConfig({
      resources: [
        { id: "health", name: "Health", color: "#e5534b", defaultCurrent: 10, defaultMax: 10, visibleToPlayers: true },
        { id: "armor", name: "Armor", color: "#9aa5b1", defaultCurrent: 0, defaultMax: null, visibleToPlayers: true },
      ],
    });
    expect(parsed.resources.find((r) => r.id === "health")?.type).toBe("bar");
    expect(parsed.resources.find((r) => r.id === "armor")?.type).toBe("number");
  });

  it("drop invalid entries, duplicates and bad colors; do not trust a stored builtin flag", () => {
    const parsed = parseConfig({
      resources: [
        { id: "BAD ID", name: "x" },
        { id: "mana", name: "Mana", color: "red", builtin: true },
        { id: "mana", name: "Mana again" },
      ],
    });
    const mana = parsed.resources.filter((r) => r.id === "mana");
    expect(mana).toHaveLength(1);
    expect(mana[0]).toMatchObject({ name: "Mana", color: "#9aa5b1", builtin: false });
  });

  it("cap the list length and refuse to add past it", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, name: `R${i}` }));
    expect(parseConfig({ resources: many }).resources.length).toBeLessThanOrEqual(MAX_RESOURCES);
    let config = defaultConfig();
    for (let i = 0; i < MAX_RESOURCES; i++) config = addTemplate(config, createCustomTemplate(`x${i}`));
    expect(config.resources).toHaveLength(MAX_RESOURCES);
  });

  it("never remove a built-in, but remove custom ones", () => {
    expect(removeTemplate(defaultConfig(), "health").resources).toHaveLength(3);
    const config = addTemplate(defaultConfig(), createCustomTemplate("mana"));
    expect(removeTemplate(config, "mana").resources.map((r) => r.id)).not.toContain("mana");
  });

  it("re-normalize when the type changes", () => {
    const toCounter = updateTemplate(defaultConfig(), "health", { type: "counter" }).resources[0];
    expect(toCounter).toMatchObject({ type: "counter", defaultMax: null, defaultCurrent: 10 });
    const toBar = updateTemplate(defaultConfig(), "armor", { type: "bar" }).resources[1];
    expect(toBar?.defaultMax).not.toBeNull();
  });
});

describe("registering", () => {
  it("the DM registers a token as DM-controlled, linked to nobody, not shared, empty", () => {
    expect(dmToken()).toEqual({
      version: 3,
      userId: null,
      controller: "dm",
      faction: "neutral",
      inEncounter: false,
      groupId: null,
      sharedWithPlayers: false,
      resources: [],
    });
  });

  it("a player registers a token as player-side, linked to themselves, visible, and still empty", () => {
    expect(owned()).toEqual({
      version: 3,
      userId: "p1",
      controller: "players",
      faction: "player",
      inEncounter: false,
      groupId: null,
      sharedWithPlayers: true,
      resources: [],
    });
  });

  it("a player cannot register a token that is not claimable, or when the DM switched claiming off", () => {
    expect(applyOp(null, { kind: "register" }, player("p1", false))).toEqual({ ok: false, reason: "not-claimable" });
    expect(applyOp(null, { kind: "register" }, player("p1", true, false))).toEqual({ ok: false, reason: "not-claimable" });
    expect(applyOp(null, { kind: "register" }, { ...gm, claimable: false, allowClaim: false }).ok).toBe(true); // the DM is never restricted
  });

  it("registering twice is refused", () => {
    expect(applyOp(owned(), { kind: "register" }, player("p2"))).toEqual({ ok: false, reason: "already-registered" });
  });

  it("operating on an unregistered token is refused", () => {
    expect(applyOp(null, { kind: "adjust", resourceId: "x", delta: 1 }, gm)).toEqual({ ok: false, reason: "not-registered" });
    expect(applyOp(null, { kind: "adjust", resourceId: "x", delta: 1 }, player("p1"))).toEqual({ ok: false, reason: "not-registered" });
  });
});

describe("adding values", () => {
  it("copies a preset only when asked, with the DM's defaults", () => {
    const data = must(owned(), { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    expect(data.resources).toHaveLength(1);
    expect(data.resources[0]).toMatchObject({ name: "Health", type: "bar", current: 10, max: 10, templateId: "health", visibleToPlayers: true });
  });

  it("a preset can only be added once per token", () => {
    const once = must(owned(), { kind: "addFromTemplate", templateId: "armor" }, player("p1"));
    expect(applyOp(once, { kind: "addFromTemplate", templateId: "armor" }, player("p1"))).toEqual({ ok: false, reason: "duplicate" });
  });

  it("later preset edits never change what a token already has", () => {
    const data = must(owned(), { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    const edited = updateTemplate(defaultConfig(), "health", { defaultCurrent: 99, defaultMax: 99, name: "HP", color: "#d96fa5" });
    expect(data.resources[0]).toMatchObject({ name: "Health", current: 10, max: 10 });
    const second = must(owned(), { kind: "addFromTemplate", templateId: "health" }, { ...player("p1"), templates: edited.resources });
    expect(second.resources[0]).toMatchObject({ name: "HP", current: 99 });
  });

  it("players are only offered presets marked visible to players", () => {
    const hidden = updateTemplate(defaultConfig(), "sanity", { visibleToPlayers: false }).resources;
    const ctx = { ...player("p1"), templates: hidden };
    expect(applyOp(owned(), { kind: "addFromTemplate", templateId: "sanity" }, ctx)).toEqual({ ok: false, reason: "unknown-template" });
    expect(applyOp(owned(), { kind: "addFromTemplate", templateId: "sanity" }, { ...gm, templates: hidden }).ok).toBe(true);
  });

  it("creates custom values of each type", () => {
    let data = owned();
    data = must(data, { kind: "addCustom", name: "Rage", type: "bar", color: "#E5534B" }, player("p1"));
    data = must(data, { kind: "addCustom", name: "Gold", type: "number", color: "#d9a441" }, player("p1"));
    data = must(data, { kind: "addCustom", name: "Luck", type: "counter", color: "#5b8def" }, player("p1"));
    data = must(data, { kind: "addCustom", name: "Inspired", type: "checkbox", color: "#d9a441" }, player("p1"));
    expect(data.resources.map((r) => [r.name, r.type, r.current, r.max, r.color])).toEqual([
      ["Rage", "bar", 10, 10, "#e5534b"],
      ["Gold", "number", 0, null, "#d9a441"],
      ["Luck", "counter", 0, null, "#5b8def"],
      ["Inspired", "checkbox", 0, null, "#d9a441"],
    ]);
  });

  it("rejects empty names, bad colors and bad types", () => {
    const data = owned();
    expect(applyOp(data, { kind: "addCustom", name: "  ", type: "bar", color: "#e5534b" }, player("p1")).ok).toBe(false);
    expect(applyOp(data, { kind: "addCustom", name: "x", type: "bar", color: "red" }, player("p1")).ok).toBe(false);
    expect(applyOp(data, { kind: "addCustom", name: "x", type: "nope" as never, color: "#e5534b" }, player("p1")).ok).toBe(false);
  });

  it("stops at the per-token limit", () => {
    let data = owned();
    for (let i = 0; i < MAX_TOKEN_RESOURCES; i++) {
      data = must(data, { kind: "addCustom", name: `v${i}`, type: "counter", color: "#5b8def" }, player("p1"));
    }
    expect(applyOp(data, { kind: "addCustom", name: "one more", type: "counter", color: "#5b8def" }, player("p1"))).toEqual({ ok: false, reason: "limit" });
  });
});

describe("editing values", () => {
  function withThree(): TokenResources {
    let data = owned();
    data = must(data, { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    data = must(data, { kind: "addFromTemplate", templateId: "armor" }, player("p1"));
    return must(data, { kind: "addCustom", name: "Inspired", type: "checkbox", color: "#d9a441" }, player("p1"));
  }
  const ids = (d: TokenResources) => d.resources.map((r) => r.id);

  it("adjusts and sets values within range", () => {
    let data = withThree();
    const [health, armor] = ids(data) as [string, string];
    data = must(data, { kind: "adjust", resourceId: health, delta: -4 }, player("p1"));
    expect(data.resources[0]?.current).toBe(6);
    data = must(data, { kind: "adjust", resourceId: health, delta: 100 }, player("p1"));
    expect(data.resources[0]?.current).toBe(106); // overheal is allowed
    data = must(data, { kind: "adjust", resourceId: health, delta: -200 }, player("p1"));
    expect(data.resources[0]?.current).toBe(0);
    data = must(data, { kind: "setCurrent", resourceId: armor, current: 3 }, player("p1"));
    expect(data.resources[1]?.current).toBe(3);
  });

  it("works with decimals: typing, stepping and bars", () => {
    let data = owned();
    data = must(data, { kind: "addCustom", name: "Gold", type: "number", color: "#d9a441" }, player("p1"));
    data = must(data, { kind: "addCustom", name: "Luck", type: "counter", color: "#5b8def" }, player("p1"));
    data = must(data, { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    const [gold, luck, health] = ids(data) as [string, string, string];

    data = must(data, { kind: "setCurrent", resourceId: gold, current: 2.5 }, player("p1"));
    expect(data.resources[0]?.current).toBe(2.5);

    data = must(data, { kind: "setCurrent", resourceId: health, current: 7.25 }, player("p1"));
    data = must(data, { kind: "setMax", resourceId: health, max: 12.5 }, player("p1"));
    expect(data.resources[2]).toMatchObject({ current: 7.25, max: 12.5 });

    let stepped = must(
      { ...data, resources: data.resources.map((r) => (r.id === luck ? { ...r, current: 2.5 } : r)) },
      { kind: "adjust", resourceId: luck, delta: 1 },
      player("p1"),
    );
    expect(stepped.resources[1]?.current).toBe(3.5);
    for (let i = 0; i < 3; i++) stepped = must(stepped, { kind: "adjust", resourceId: luck, delta: -1 }, player("p1"));
    expect(stepped.resources[1]?.current).toBe(0.5);
    stepped = must(stepped, { kind: "adjust", resourceId: luck, delta: -1 }, player("p1"));
    expect(stepped.resources[1]?.current).toBe(0); // stops at 0, never negative

    let sum = must(data, { kind: "setCurrent", resourceId: gold, current: 0 }, player("p1"));
    for (let i = 0; i < 10; i++) {
      const now = sum.resources[0]?.current ?? 0;
      sum = must(sum, { kind: "setCurrent", resourceId: gold, current: now + 0.1 }, player("p1"));
    }
    expect(sum.resources[0]?.current).toBe(1); // adding 0.1 ten times does not drift
  });

  it("numbers are typed, counters are stepped one at a time", () => {
    let data = owned();
    data = must(data, { kind: "addCustom", name: "Gold", type: "number", color: "#d9a441" }, player("p1"));
    data = must(data, { kind: "addCustom", name: "Luck", type: "counter", color: "#5b8def" }, player("p1"));
    const [gold, luck] = ids(data) as [string, string];

    expect(must(data, { kind: "setCurrent", resourceId: gold, current: 250 }, player("p1")).resources[0]?.current).toBe(250);
    expect(applyOp(data, { kind: "adjust", resourceId: gold, delta: 1 }, player("p1")).ok).toBe(false);

    const up = must(data, { kind: "adjust", resourceId: luck, delta: 1 }, player("p1"));
    expect(up.resources[1]?.current).toBe(1);
    expect(must(up, { kind: "adjust", resourceId: luck, delta: -1 }, player("p1")).resources[1]?.current).toBe(0);
    expect(must(data, { kind: "adjust", resourceId: luck, delta: -1 }, player("p1")).resources[1]?.current).toBe(0);
    expect(applyOp(data, { kind: "adjust", resourceId: luck, delta: 5 }, player("p1")).ok).toBe(false);
    expect(applyOp(data, { kind: "setCurrent", resourceId: luck, current: 5 }, player("p1")).ok).toBe(false);
  });

  it("lowering a bar's max leaves the current value alone (it becomes an overheal)", () => {
    const data = withThree();
    const next = must(data, { kind: "setMax", resourceId: ids(data)[0] as string, max: 4 }, player("p1"));
    expect(next.resources[0]).toMatchObject({ current: 10, max: 4 });
  });

  it("typing a bar value above its max is accepted", () => {
    const data = withThree();
    const next = must(data, { kind: "setCurrent", resourceId: ids(data)[0] as string, current: 15 }, player("p1"));
    expect(next.resources[0]).toMatchObject({ current: 15, max: 10 });
  });

  it("toggles only checkboxes; adjust and setMax only suit their types", () => {
    const data = withThree();
    const [health, armor, box] = ids(data) as [string, string, string];
    expect(must(data, { kind: "toggle", resourceId: box }, player("p1")).resources[2]?.current).toBe(1);
    expect(applyOp(data, { kind: "toggle", resourceId: health }, player("p1")).ok).toBe(false);
    expect(applyOp(data, { kind: "adjust", resourceId: box, delta: 1 }, player("p1")).ok).toBe(false);
    expect(applyOp(data, { kind: "setMax", resourceId: armor, max: 5 }, player("p1")).ok).toBe(false);
  });

  it("renames, recolors and removes", () => {
    const data = withThree();
    const [health] = ids(data) as [string];
    expect(must(data, { kind: "rename", resourceId: health, name: " HP " }, player("p1")).resources[0]?.name).toBe("HP");
    expect(must(data, { kind: "recolor", resourceId: health, color: "#4FB3A9" }, player("p1")).resources[0]?.color).toBe("#4fb3a9");
    expect(applyOp(data, { kind: "recolor", resourceId: health, color: "blue" }, player("p1")).ok).toBe(false);
    expect(ids(must(data, { kind: "remove", resourceId: health }, player("p1")))).not.toContain(health);
    expect(applyOp(data, { kind: "remove", resourceId: "r-nope" }, player("p1"))).toEqual({ ok: false, reason: "unknown-resource" });
  });
});

describe("who may do what", () => {
  it("any player can edit a player-side token, not only the one linked to them", () => {
    const data = must(owned(), { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    const id = data.resources[0]?.id as string;
    expect(must(data, { kind: "adjust", resourceId: id, delta: -3 }, player("p2")).resources[0]?.current).toBe(7);
    expect(must(data, { kind: "addCustom", name: "x", type: "bar", color: "#e5534b" }, player("p2")).resources).toHaveLength(2);
    expect(must(data, { kind: "remove", resourceId: id }, player("p2")).resources).toHaveLength(0);
  });

  it("players can never touch a DM-controlled token", () => {
    const base = must(dmToken(), { kind: "addFromTemplate", templateId: "health" }, gm);
    const id = base.resources[0]?.id as string;
    for (const op of [
      { kind: "adjust", resourceId: id, delta: -1 },
      { kind: "remove", resourceId: id },
      { kind: "addCustom", name: "x", type: "bar", color: "#e5534b" },
      { kind: "addFromTemplate", templateId: "armor" },
    ] as TokenOp[]) {
      expect(applyOp(base, op, player("p1"))).toEqual({ ok: false, reason: "forbidden" });
    }
    // even when the DM linked it to that very player, while it is DM-controlled
    const linkedButDm = { ...base, userId: "p1" };
    expect(applyOp(linkedButDm, { kind: "adjust", resourceId: id, delta: -1 }, player("p1"))).toEqual({ ok: false, reason: "forbidden" });
  });

  it("players cannot use DM-only settings, even on a player-side token", () => {
    const data = must(owned(), { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    const id = data.resources[0]?.id as string;
    for (const op of [
      { kind: "setShared", shared: false },
      { kind: "setResourceVisible", resourceId: id, visible: false },
      { kind: "unregister" },
      { kind: "assignUser", userId: "p2" },
      { kind: "assignUser", userId: null },
      { kind: "setController", controller: "dm" },
      { kind: "setFaction", faction: "enemy" },
    ] as TokenOp[]) {
      expect(applyOp(data, op, player("p1"))).toEqual({ ok: false, reason: "forbidden" });
    }
  });

  it("the DM can edit any token, hide things, switch sides and unregister", () => {
    const data = must(owned(), { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    const id = data.resources[0]?.id as string;
    expect(must(data, { kind: "setResourceVisible", resourceId: id, visible: false }, gm).resources[0]?.visibleToPlayers).toBe(false);
    expect(must(data, { kind: "adjust", resourceId: id, delta: -3 }, gm).resources[0]?.current).toBe(7);
    expect(must(data, { kind: "setController", controller: "dm" }, gm).controller).toBe("dm");
    expect(must(data, { kind: "setFaction", faction: "enemy" }, gm).faction).toBe("enemy");
    expect(applyOp(data, { kind: "unregister" }, gm)).toEqual({ ok: true, data: null });
  });

  it("DM-added values start with the preset's visibility", () => {
    const hidden = updateTemplate(defaultConfig(), "sanity", { visibleToPlayers: false }).resources;
    const next = must(dmToken(), { kind: "addFromTemplate", templateId: "sanity" }, { ...gm, templates: hidden });
    expect(next.resources[0]?.visibleToPlayers).toBe(false);
  });
});

describe("linking a token to a user", () => {
  it("links to one user, and a linked token becomes player-side", () => {
    const linked = must(dmToken(), { kind: "assignUser", userId: "v-aaaaaaaa" }, gm);
    expect(linked).toMatchObject({ userId: "v-aaaaaaaa", controller: "players", faction: "player" });
  });

  it("linking replaces the previous user: a token has only one", () => {
    const first = must(dmToken(), { kind: "assignUser", userId: "p1" }, gm);
    const second = must(first, { kind: "assignUser", userId: "p2" }, gm);
    expect(second.userId).toBe("p2");
  });

  it("unlinking keeps the token's side and its values", () => {
    let data = must(dmToken(), { kind: "assignUser", userId: "p1" }, gm);
    data = must(data, { kind: "addFromTemplate", templateId: "health" }, gm);
    const free = must(data, { kind: "assignUser", userId: null }, gm);
    expect(free).toMatchObject({ userId: null, controller: "players" });
    expect(free.resources).toHaveLength(1);
  });

  it("linking an unregistered token registers it at the same time", () => {
    const linked = must(null, { kind: "assignUser", userId: "p1" }, gm);
    expect(linked).toMatchObject({ userId: "p1", controller: "players", resources: [] });
    expect(applyOp(null, { kind: "assignUser", userId: "p1" }, player("p1"))).toEqual({ ok: false, reason: "not-registered" });
  });

  it("refuses users nobody knows", () => {
    expect(applyOp(dmToken(), { kind: "assignUser", userId: "ghost" }, gm)).toEqual({ ok: false, reason: "unknown-user" });
  });

  it("helpers move or drop links without touching anything else", () => {
    const data = must(dmToken(), { kind: "assignUser", userId: "v-aaaaaaaa" }, gm);
    expect(retargetUser(data, "v-aaaaaaaa", "p1").userId).toBe("p1");
    expect(retargetUser(data, "other", "p1")).toBe(data);
    expect(unbindUser(data, "v-aaaaaaaa")).toMatchObject({ userId: null, controller: "players" });
    expect(unbindUser(data, "other")).toBe(data);
  });
});

describe("reading stored data", () => {
  it("rejects junk", () => {
    expect(parseTokenResources(null)).toBeNull();
    expect(parseTokenResources({ values: { health: { current: 1, max: 2 } } })).toBeNull();
    expect(parseTokenResources({ version: 3, resources: "no" })).toBeNull();
    expect(parseTokenResources({ version: 1, resources: [] })).toBeNull();
  });

  it("upgrades data from phase 2 without losing anything", () => {
    const owner = parseTokenResources({
      version: 2,
      ownerId: "p1",
      sharedWithPlayers: true,
      resources: [{ id: "r-1", name: "HP", color: "#e5534b", type: "bar", current: 5, max: 10, visibleToPlayers: true }],
    });
    expect(owner).toMatchObject({ version: 3, userId: "p1", controller: "players", faction: "player", sharedWithPlayers: true });
    expect(owner?.resources).toHaveLength(1);

    const dm = parseTokenResources({ version: 2, ownerId: null, sharedWithPlayers: false, resources: [] });
    expect(dm).toMatchObject({ userId: null, controller: "dm", faction: "neutral", sharedWithPlayers: false });
  });

  it("repairs bad entries, and falls back to the side players cannot touch", () => {
    const parsed = parseTokenResources({
      version: 3,
      userId: 42,
      controller: "everyone",
      faction: "robot",
      sharedWithPlayers: "yes",
      resources: [
        { id: "r-1", name: "HP", color: "nope", type: "bar", current: -5, max: 10, visibleToPlayers: true },
        { id: "BAD", name: "x", type: "bar", current: 1, max: 1 },
        { id: "r-2", name: "x", type: "weird", current: 1 },
        { id: "r-1", name: "dupe", type: "counter", current: 1 },
      ],
    });
    expect(parsed).toMatchObject({ userId: null, controller: "dm", faction: "neutral", sharedWithPlayers: false });
    expect(parsed?.resources).toEqual([{ id: "r-1", name: "HP", color: "#9aa5b1", type: "bar", current: 0, max: 10, visibleToPlayers: true, hiddenOnMap: false }]);
  });

  it("keeps a valid user link and side", () => {
    const parsed = parseTokenResources({ version: 3, userId: "v-aaaaaaaa", controller: "players", faction: "enemy", sharedWithPlayers: false, resources: [] });
    expect(parsed).toMatchObject({ userId: "v-aaaaaaaa", controller: "players", faction: "enemy" });
  });
});

describe("parseTokenOp", () => {
  it("accepts well-formed ops", () => {
    expect(parseTokenOp({ kind: "register" })).toEqual({ kind: "register" });
    expect(parseTokenOp({ kind: "adjust", resourceId: "r-1", delta: -2 })).toEqual({ kind: "adjust", resourceId: "r-1", delta: -2 });
    expect(parseTokenOp({ kind: "addCustom", name: "Luck", type: "counter", color: "#5b8def" })).toBeTruthy();
    expect(parseTokenOp({ kind: "assignUser", userId: null })).toEqual({ kind: "assignUser", userId: null });
    expect(parseTokenOp({ kind: "assignUser", userId: "p1" })).toEqual({ kind: "assignUser", userId: "p1" });
    expect(parseTokenOp({ kind: "setController", controller: "dm" })).toEqual({ kind: "setController", controller: "dm" });
    expect(parseTokenOp({ kind: "setFaction", faction: "enemy" })).toEqual({ kind: "setFaction", faction: "enemy" });
  });

  it("rejects malformed or oversized ops", () => {
    expect(parseTokenOp(null)).toBeNull();
    expect(parseTokenOp({ kind: "nope" })).toBeNull();
    expect(parseTokenOp({ kind: "adjust", resourceId: "r-1", delta: Number.NaN })).toBeNull();
    expect(parseTokenOp({ kind: "adjust", resourceId: "BAD ID", delta: 1 })).toBeNull();
    expect(parseTokenOp({ kind: "rename", resourceId: "r-1", name: "x".repeat(500) })).toBeNull();
    expect(parseTokenOp({ kind: "addCustom", name: "x", type: "bar", color: "red" })).toBeNull();
    expect(parseTokenOp({ kind: "assignUser", userId: "x".repeat(200) })).toBeNull();
    expect(parseTokenOp({ kind: "assignUser", userId: 5 })).toBeNull();
    expect(parseTokenOp({ kind: "setController", controller: "everyone" })).toBeNull();
    expect(parseTokenOp({ kind: "setFaction", faction: "robot" })).toBeNull();
  });
});

describe("hiding a value from the map (eye button)", () => {
  function withHealth(): { data: TokenResources; id: string } {
    const data = must(owned(), { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    return { data, id: data.resources[0]?.id as string };
  }

  it("new values start shown on the map", () => {
    const { data } = withHealth();
    expect(data.resources[0]?.hiddenOnMap).toBe(false);
  });

  it("a player can hide and show a value on a player-side token", () => {
    const { data, id } = withHealth();
    const hidden = must(data, { kind: "setHiddenOnMap", resourceId: id, hidden: true }, player("p1"));
    expect(hidden.resources[0]?.hiddenOnMap).toBe(true);
    expect(must(hidden, { kind: "setHiddenOnMap", resourceId: id, hidden: false }, player("p1")).resources[0]?.hiddenOnMap).toBe(false);
  });

  it("hiding on the map changes nothing else about the value", () => {
    const { data, id } = withHealth();
    const hidden = must(data, { kind: "setHiddenOnMap", resourceId: id, hidden: true }, player("p1"));
    expect({ ...hidden.resources[0], hiddenOnMap: false }).toEqual(data.resources[0]);
  });

  it("the DM can do it on any token, but a player cannot on a DM-controlled token", () => {
    const dm = must(dmToken(), { kind: "addCustom", name: "Rage", type: "bar", color: "#e5534b" }, gm);
    const id = dm.resources[0]?.id as string;
    expect(must(dm, { kind: "setHiddenOnMap", resourceId: id, hidden: true }, gm).resources[0]?.hiddenOnMap).toBe(true);
    expect(applyOp(dm, { kind: "setHiddenOnMap", resourceId: id, hidden: true }, player("p1"))).toEqual({ ok: false, reason: "forbidden" });
  });

  it("an unknown value is refused", () => {
    const { data } = withHealth();
    expect(applyOp(data, { kind: "setHiddenOnMap", resourceId: "nope", hidden: true }, player("p1"))).toEqual({ ok: false, reason: "unknown-resource" });
  });

  it("the flag survives reading from storage, and older data without it reads as shown", () => {
    const { data, id } = withHealth();
    const hidden = must(data, { kind: "setHiddenOnMap", resourceId: id, hidden: true }, player("p1"));
    expect(parseTokenResources(JSON.parse(JSON.stringify(hidden)))?.resources[0]?.hiddenOnMap).toBe(true);
    const legacy = JSON.parse(JSON.stringify(data));
    delete legacy.resources[0].hiddenOnMap;
    expect(parseTokenResources(legacy)?.resources[0]?.hiddenOnMap).toBe(false);
  });

  it("the request message is validated", () => {
    expect(parseTokenOp({ kind: "setHiddenOnMap", resourceId: "abc", hidden: true })).toEqual({ kind: "setHiddenOnMap", resourceId: "abc", hidden: true });
    expect(parseTokenOp({ kind: "setHiddenOnMap", resourceId: "abc", hidden: "yes" })).toBeNull();
    expect(parseTokenOp({ kind: "setHiddenOnMap", hidden: true })).toBeNull();
  });
});

describe("enemies: current encounter and groups", () => {
  const enemy = (): TokenResources => must(dmToken(), { kind: "markEnemy" }, gm);

  it("markEnemy registers an unregistered token as a current enemy, DM-controlled, no owner", () => {
    const data = must(null, { kind: "markEnemy" }, gm);
    expect(data).toMatchObject({ faction: "enemy", inEncounter: true, groupId: null, userId: null, controller: "dm", sharedWithPlayers: false });
  });

  it("markEnemy on a registered token keeps its values and owner (faction is not ownership)", () => {
    const base = must(owned(), { kind: "addFromTemplate", templateId: "health" }, player("p1"));
    const marked = must(base, { kind: "markEnemy" }, gm);
    expect(marked).toMatchObject({ faction: "enemy", inEncounter: true, userId: "p1" });
    expect(marked.resources).toHaveLength(1);
  });

  it("a player can never classify tokens, join an encounter or pick a group", () => {
    const data = owned();
    for (const op of [
      { kind: "markEnemy" },
      { kind: "setInEncounter", inEncounter: true },
      { kind: "setGroup", groupId: "g-aaaaaaaa" },
      { kind: "setFaction", faction: "enemy" },
    ] as TokenOp[]) {
      expect(applyOp(data, op, player("p1"))).toEqual({ ok: false, reason: "forbidden" });
    }
    // not even on an unregistered token
    expect(applyOp(null, { kind: "markEnemy" }, player("p1"))).toEqual({ ok: false, reason: "not-registered" });
    // nor on a DM token
    expect(applyOp(enemy(), { kind: "setInEncounter", inEncounter: false }, player("p1"))).toEqual({ ok: false, reason: "forbidden" });
  });

  it("removing from and adding back to the encounter keeps the classification and the group", () => {
    const grouped = must(enemy(), { kind: "setGroup", groupId: "g-aaaaaaaa" }, gm);
    const out = must(grouped, { kind: "setInEncounter", inEncounter: false }, gm);
    expect(out).toMatchObject({ faction: "enemy", inEncounter: false, groupId: "g-aaaaaaaa" });
    expect(must(out, { kind: "setInEncounter", inEncounter: true }, gm)).toMatchObject({ inEncounter: true, groupId: "g-aaaaaaaa" });
  });

  it("only enemies can be in the encounter or in a group", () => {
    expect(applyOp(dmToken(), { kind: "setInEncounter", inEncounter: true }, gm)).toEqual({ ok: false, reason: "not-enemy" });
    expect(applyOp(dmToken(), { kind: "setGroup", groupId: "g-aaaaaaaa" }, gm)).toEqual({ ok: false, reason: "not-enemy" });
    expect(applyOp(null, { kind: "setInEncounter", inEncounter: true }, gm)).toEqual({ ok: false, reason: "not-registered" });
  });

  it("a group must exist; null clears it", () => {
    expect(applyOp(enemy(), { kind: "setGroup", groupId: "g-cccccccc" }, gm)).toEqual({ ok: false, reason: "unknown-group" });
    const grouped = must(enemy(), { kind: "setGroup", groupId: "g-bbbbbbbb" }, gm);
    expect(grouped.groupId).toBe("g-bbbbbbbb");
    expect(must(grouped, { kind: "setGroup", groupId: null }, gm).groupId).toBeNull();
  });

  it("leaving the enemy side clears the encounter and the group", () => {
    const grouped = must(enemy(), { kind: "setGroup", groupId: "g-aaaaaaaa" }, gm);
    const neutral = must(grouped, { kind: "setFaction", faction: "neutral" }, gm);
    expect(neutral).toMatchObject({ faction: "neutral", inEncounter: false, groupId: null });
    // setting the enemy faction again does not put it in the encounter by itself
    expect(must(neutral, { kind: "setFaction", faction: "enemy" }, gm)).toMatchObject({ faction: "enemy", inEncounter: false });
  });

  it("linking an enemy to a user makes it a player-side token and takes it out of the encounter", () => {
    const grouped = must(enemy(), { kind: "setGroup", groupId: "g-aaaaaaaa" }, gm);
    expect(must(grouped, { kind: "assignUser", userId: "p1" }, gm)).toMatchObject({ faction: "player", inEncounter: false, groupId: null });
  });

  it("unsetGroup only touches tokens in that group", () => {
    const grouped = must(enemy(), { kind: "setGroup", groupId: "g-aaaaaaaa" }, gm);
    expect(unsetGroup(grouped, "g-aaaaaaaa").groupId).toBeNull();
    expect(unsetGroup(grouped, "g-bbbbbbbb")).toBe(grouped);
  });

  it("reads the encounter and group, repairs bad ones, and drops them for non-enemies", () => {
    const base = { version: 3, userId: null, controller: "dm", sharedWithPlayers: false, resources: [] };
    expect(parseTokenResources({ ...base, faction: "enemy", inEncounter: true, groupId: "g-aaaaaaaa" })).toMatchObject({ inEncounter: true, groupId: "g-aaaaaaaa" });
    expect(parseTokenResources({ ...base, faction: "enemy", inEncounter: "yes", groupId: "nope" })).toMatchObject({ inEncounter: false, groupId: null });
    expect(parseTokenResources({ ...base, faction: "neutral", inEncounter: true, groupId: "g-aaaaaaaa" })).toMatchObject({ inEncounter: false, groupId: null });
    // data from before phase 4 has neither field
    expect(parseTokenResources({ ...base, faction: "enemy" })).toMatchObject({ inEncounter: false, groupId: null });
    expect(parseTokenResources({ version: 2, ownerId: "p1", sharedWithPlayers: true, resources: [] })).toMatchObject({ inEncounter: false, groupId: null });
  });

  it("validates the new messages from other clients", () => {
    expect(parseTokenOp({ kind: "markEnemy" })).toEqual({ kind: "markEnemy" });
    expect(parseTokenOp({ kind: "setInEncounter", inEncounter: false })).toEqual({ kind: "setInEncounter", inEncounter: false });
    expect(parseTokenOp({ kind: "setInEncounter", inEncounter: "no" })).toBeNull();
    expect(parseTokenOp({ kind: "setGroup", groupId: null })).toEqual({ kind: "setGroup", groupId: null });
    expect(parseTokenOp({ kind: "setGroup", groupId: "g-aaaaaaaa" })).toEqual({ kind: "setGroup", groupId: "g-aaaaaaaa" });
    expect(parseTokenOp({ kind: "setGroup", groupId: "../etc" })).toBeNull();
    expect(parseTokenOp({ kind: "setGroup" })).toBeNull();
  });
});
