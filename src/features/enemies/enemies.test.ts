import { describe, expect, it } from "vitest";
import {
  MAX_GRANTS,
  MAX_GROUPS,
  applyEnemyOp,
  canDamageEnemies,
  canSelectEnemies,
  defaultEnemies,
  groupEnemies,
  parseEnemies,
  selectableEnemies,
  type EnemiesConfig,
  type EnemyOp,
  type EnemyOpContext,
  type EnemyToken,
} from "./enemies";

let n = 0;
const makeId = () => `g-${(++n).toString(16).padStart(8, "0")}`;
const validPlayerIds = new Set(["p1", "p2", "p3"]);
const gm: EnemyOpContext = { actor: { role: "GM" }, makeId, validPlayerIds };
const player: EnemyOpContext = { actor: { role: "PLAYER", id: "p1" }, makeId, validPlayerIds };

function must(config: EnemiesConfig, op: EnemyOp, ctx: EnemyOpContext = gm): EnemiesConfig {
  const result = applyEnemyOp(config, op, ctx);
  if (!result.ok) throw new Error(`expected success for ${op.kind}, got ${result.reason}`);
  return result.config;
}

describe("parseEnemies", () => {
  it("gives an empty config for missing or bad data", () => {
    expect(parseEnemies(undefined)).toEqual(defaultEnemies());
    expect(parseEnemies("x")).toEqual(defaultEnemies());
    expect(parseEnemies({ groups: "no", grants: 3 })).toEqual(defaultEnemies());
  });

  it("repairs groups: bad ids, duplicates, blank names and the cap", () => {
    const groups = [
      { id: "g-aaaaaaaa", name: "  Goblins  " },
      { id: "g-aaaaaaaa", name: "dupe" },
      { id: "nope", name: "bad id" },
      { id: "g-bbbbbbbb", name: "   " },
      null,
      ...Array.from({ length: 20 }, (_, i) => ({ id: `g-${i.toString(16).padStart(8, "1")}`, name: `G${i}` })),
    ];
    const parsed = parseEnemies({ groups });
    expect(parsed.groups[0]).toEqual({ id: "g-aaaaaaaa", name: "Goblins" });
    expect(parsed.groups[1]).toEqual({ id: "g-bbbbbbbb", name: "g-bbbbbbbb" }); // blank name falls back to the id
    expect(parsed.groups).toHaveLength(MAX_GROUPS);
    expect(new Set(parsed.groups.map((g) => g.id)).size).toBe(parsed.groups.length);
  });

  it("repairs grants: no virtual players, no duplicates, damage implies select, empty grants dropped", () => {
    const parsed = parseEnemies({
      grants: [
        { userId: "p1", select: true, damage: false },
        { userId: "p1", select: false, damage: true }, // duplicate
        { userId: "p2", damage: true }, // damage implies select
        { userId: "p3", select: false, damage: false }, // grants nothing
        { userId: "v-00000001", select: true }, // virtual players never get grants
        { userId: 7, select: true },
      ],
    });
    expect(parsed.grants).toEqual([
      { userId: "p1", select: true, damage: false },
      { userId: "p2", select: true, damage: true },
    ]);
  });

  it("is stable: parsing a parsed config changes nothing", () => {
    const config = must(must(defaultEnemies(), { kind: "createGroup", name: "Orcs" }), { kind: "setGrant", userId: "p1", permission: "damage", allowed: true });
    expect(parseEnemies(JSON.parse(JSON.stringify(config)))).toEqual(config);
  });
});

describe("groups", () => {
  it("creates, renames and deletes groups", () => {
    const created = must(defaultEnemies(), { kind: "createGroup", name: "  Goblins " });
    expect(created.groups).toHaveLength(1);
    expect(created.groups[0]?.name).toBe("Goblins");
    const id = created.groups[0]?.id as string;

    const renamed = must(created, { kind: "renameGroup", id, name: "Orcs" });
    expect(renamed.groups[0]).toEqual({ id, name: "Orcs" });

    const deleted = applyEnemyOp(renamed, { kind: "deleteGroup", id }, gm);
    expect(deleted).toEqual({ ok: true, config: { ...renamed, groups: [] }, effects: [{ kind: "clearGroup", groupId: id }] });
  });

  it("refuses bad names, unknown groups and too many groups", () => {
    expect(applyEnemyOp(defaultEnemies(), { kind: "createGroup", name: "   " }, gm)).toEqual({ ok: false, reason: "invalid" });
    expect(applyEnemyOp(defaultEnemies(), { kind: "renameGroup", id: "g-aaaaaaaa", name: "x" }, gm)).toEqual({ ok: false, reason: "unknown-group" });
    expect(applyEnemyOp(defaultEnemies(), { kind: "deleteGroup", id: "g-aaaaaaaa" }, gm)).toEqual({ ok: false, reason: "unknown-group" });

    let config = defaultEnemies();
    for (let i = 0; i < MAX_GROUPS; i++) config = must(config, { kind: "createGroup", name: `G${i}` });
    expect(applyEnemyOp(config, { kind: "createGroup", name: "one more" }, gm)).toEqual({ ok: false, reason: "limit" });
  });

  it("refuses a generated id that is not a group id or is already taken", () => {
    expect(applyEnemyOp(defaultEnemies(), { kind: "createGroup", name: "x" }, { ...gm, makeId: () => "weird" })).toEqual({ ok: false, reason: "invalid" });
    const config = must(defaultEnemies(), { kind: "createGroup", name: "x" }, { ...gm, makeId: () => "g-aaaaaaaa" });
    expect(applyEnemyOp(config, { kind: "createGroup", name: "y" }, { ...gm, makeId: () => "g-aaaaaaaa" })).toEqual({ ok: false, reason: "invalid" });
  });

  it("only the DM may change anything", () => {
    for (const op of [
      { kind: "createGroup", name: "x" },
      { kind: "renameGroup", id: "g-aaaaaaaa", name: "x" },
      { kind: "deleteGroup", id: "g-aaaaaaaa" },
      { kind: "setGrant", userId: "p1", permission: "select", allowed: true },
    ] as EnemyOp[]) {
      expect(applyEnemyOp(defaultEnemies(), op, player)).toEqual({ ok: false, reason: "forbidden" });
    }
  });
});

describe("player grants", () => {
  const grant = (config: EnemiesConfig, userId: string, permission: "select" | "damage", allowed: boolean) =>
    must(config, { kind: "setGrant", userId, permission, allowed });

  it("grants select, and damage which implies select", () => {
    const selectOnly = grant(defaultEnemies(), "p1", "select", true);
    expect(selectOnly.grants).toEqual([{ userId: "p1", select: true, damage: false }]);
    const damage = grant(defaultEnemies(), "p2", "damage", true);
    expect(damage.grants).toEqual([{ userId: "p2", select: true, damage: true }]);
  });

  it("taking select away also takes damage away; taking away everything removes the grant", () => {
    const both = grant(defaultEnemies(), "p1", "damage", true);
    const noSelect = grant(both, "p1", "select", false);
    expect(noSelect.grants).toEqual([]);

    const noDamage = grant(both, "p1", "damage", false);
    expect(noDamage.grants).toEqual([{ userId: "p1", select: true, damage: false }]);
    expect(grant(noDamage, "p1", "select", false).grants).toEqual([]);
  });

  it("changing one player leaves the others alone", () => {
    let config = grant(defaultEnemies(), "p1", "select", true);
    config = grant(config, "p2", "damage", true);
    config = grant(config, "p1", "damage", true);
    expect(config.grants).toEqual([
      { userId: "p1", select: true, damage: true },
      { userId: "p2", select: true, damage: true },
    ]);
  });

  it("only real players the room knows can be granted anything", () => {
    for (const userId of ["nobody", "v-00000001", ""]) {
      expect(applyEnemyOp(defaultEnemies(), { kind: "setGrant", userId, permission: "select", allowed: true }, gm)).toEqual({ ok: false, reason: "unknown-user" });
    }
    // even when a virtual id sneaks into the valid list
    const sneaky: EnemyOpContext = { ...gm, validPlayerIds: new Set(["v-00000001"]) };
    expect(applyEnemyOp(defaultEnemies(), { kind: "setGrant", userId: "v-00000001", permission: "select", allowed: true }, sneaky)).toEqual({ ok: false, reason: "unknown-user" });
  });

  it("stops at the cap", () => {
    const ids = Array.from({ length: MAX_GRANTS + 1 }, (_, i) => `player-${i}`);
    const ctx: EnemyOpContext = { ...gm, validPlayerIds: new Set(ids) };
    let config = defaultEnemies();
    for (const id of ids.slice(0, MAX_GRANTS)) config = must(config, { kind: "setGrant", userId: id, permission: "select", allowed: true }, ctx);
    expect(applyEnemyOp(config, { kind: "setGrant", userId: ids[MAX_GRANTS] as string, permission: "select", allowed: true }, ctx)).toEqual({ ok: false, reason: "limit" });
    // an existing grant can still be changed
    expect(applyEnemyOp(config, { kind: "setGrant", userId: "player-0", permission: "damage", allowed: true }, ctx).ok).toBe(true);
  });
});

describe("who may select and damage enemies", () => {
  const config: EnemiesConfig = {
    version: 1,
    groups: [],
    grants: [
      { userId: "p1", select: true, damage: false },
      { userId: "p2", select: true, damage: true },
    ],
  };

  it("the DM always may", () => {
    expect(canSelectEnemies(defaultEnemies(), "GM", null)).toBe(true);
    expect(canDamageEnemies(defaultEnemies(), "GM", null)).toBe(true);
  });

  it("players only get what was granted to them", () => {
    expect(canSelectEnemies(config, "PLAYER", "p1")).toBe(true);
    expect(canDamageEnemies(config, "PLAYER", "p1")).toBe(false);
    expect(canSelectEnemies(config, "PLAYER", "p2")).toBe(true);
    expect(canDamageEnemies(config, "PLAYER", "p2")).toBe(true);
    expect(canSelectEnemies(config, "PLAYER", "p3")).toBe(false);
    expect(canDamageEnemies(config, "PLAYER", "p3")).toBe(false);
  });

  it("nobody without a role or identity may", () => {
    expect(canSelectEnemies(config, null, null)).toBe(false);
    expect(canSelectEnemies(config, "PLAYER", null)).toBe(false);
    expect(canDamageEnemies(config, null, "p2")).toBe(false);
  });
});

describe("enemy lists", () => {
  const config: EnemiesConfig = {
    version: 1,
    groups: [
      { id: "g-aaaaaaaa", name: "Goblins" },
      { id: "g-bbbbbbbb", name: "Orcs" },
      { id: "g-cccccccc", name: "Empty" },
    ],
    grants: [{ userId: "p1", select: true, damage: false }],
  };
  const e = (id: string, over: Partial<EnemyToken> = {}): EnemyToken => ({ id, name: id, inEncounter: true, groupId: null, userId: null, ...over });
  const tokens = [
    e("gob1", { groupId: "g-aaaaaaaa" }),
    e("orc1", { groupId: "g-bbbbbbbb" }),
    e("gob2", { groupId: "g-aaaaaaaa" }),
    e("boss"),
    e("ghost", { groupId: "g-deleted0" }), // its group no longer exists
    e("sleeper", { inEncounter: false, groupId: "g-aaaaaaaa" }),
  ];

  it("current enemies are listed by group, empty groups left out, ungrouped last", () => {
    const lists = groupEnemies(config, tokens);
    expect(lists.current.map((b) => [b.group?.name ?? null, b.tokens.map((t) => t.id)])).toEqual([
      ["Goblins", ["gob1", "gob2"]],
      ["Orcs", ["orc1"]],
      [null, ["boss", "ghost"]],
    ]);
  });

  it("enemies outside the encounter are kept apart, and each token is listed once", () => {
    const lists = groupEnemies(config, tokens);
    expect(lists.reserve.map((t) => t.id)).toEqual(["sleeper"]);
    const all = [...lists.current.flatMap((b) => b.tokens), ...lists.reserve].map((t) => t.id);
    expect(all.sort()).toEqual(tokens.map((t) => t.id).sort());
  });

  it("no enemies gives empty lists", () => {
    expect(groupEnemies(config, [])).toEqual({ current: [], reserve: [] });
  });

  it("selectable enemies: the current enemies for the DM and allowed players, nothing for others", () => {
    const current = ["gob1", "orc1", "gob2", "boss", "ghost"];
    expect(selectableEnemies(config, "GM", null, tokens).map((t) => t.id)).toEqual(current);
    expect(selectableEnemies(config, "PLAYER", "p1", tokens).map((t) => t.id)).toEqual(current);
    expect(selectableEnemies(config, "PLAYER", "p2", tokens)).toEqual([]);
    expect(selectableEnemies(config, null, null, tokens)).toEqual([]);
  });
});
