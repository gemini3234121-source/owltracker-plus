import { describe, expect, it } from "vitest";
import {
  MAX_ACTIVE,
  MAX_KNOWN,
  MAX_VIRTUAL,
  applyUserOp,
  buildUserViews,
  defaultUsers,
  groupTokens,
  parsePlayerUserOp,
  parseUsers,
  validUserIds,
  type UserOp,
  type UserOpContext,
  type UsersConfig,
} from "./users";
import type { TokenView } from "./types";

let n = 0;
const makeId = () => `v-${(++n).toString(16).padStart(8, "0")}`;

const GM = { role: "GM" } as const;
const asPlayer = (id: string) => ({ role: "PLAYER", id }) as const;

const ctx = (over: Partial<UserOpContext> = {}): UserOpContext => ({
  actor: GM,
  makeId,
  validUserIds: new Set(["p1", "p2"]),
  ...over,
});

function run(users: UsersConfig, op: UserOp, over: Partial<UserOpContext> = {}) {
  const result = applyUserOp(users, op, ctx(over));
  if (!result.ok) throw new Error(`expected success for ${op.kind}, got ${result.reason}`);
  return result;
}

const withVirtual = (...names: string[]): UsersConfig => {
  let users = defaultUsers();
  for (const name of names) users = run(users, { kind: "createVirtual", name }).users;
  return users;
};

describe("virtual players", () => {
  it("are created with unique ids and a cleaned name", () => {
    const users = withVirtual("  Alice  ", "Bob");
    expect(users.virtual.map((v) => v.name)).toEqual(["Alice", "Bob"]);
    expect(new Set(users.virtual.map((v) => v.id)).size).toBe(2);
    expect(users.virtual.every((v) => /^v-[0-9a-f]{8}$/.test(v.id))).toBe(true);
  });

  it("need a name, and there is a limit", () => {
    expect(applyUserOp(defaultUsers(), { kind: "createVirtual", name: "   " }, ctx())).toEqual({ ok: false, reason: "invalid" });
    let users = defaultUsers();
    for (let i = 0; i < MAX_VIRTUAL; i++) users = run(users, { kind: "createVirtual", name: `P${i}` }).users;
    expect(applyUserOp(users, { kind: "createVirtual", name: "one more" }, ctx())).toEqual({ ok: false, reason: "limit" });
  });

  it("can be renamed and deleted", () => {
    const users = withVirtual("Alice");
    const id = users.virtual[0]?.id as string;
    expect(run(users, { kind: "renameVirtual", id, name: "Alicia" }).users.virtual[0]?.name).toBe("Alicia");
    expect(applyUserOp(users, { kind: "renameVirtual", id: "v-00000000", name: "x" }, ctx())).toEqual({ ok: false, reason: "unknown-user" });
    expect(applyUserOp(users, { kind: "renameVirtual", id, name: " " }, ctx())).toEqual({ ok: false, reason: "invalid" });

    const deleted = run(users, { kind: "deleteVirtual", id });
    expect(deleted.users.virtual).toEqual([]);
    expect(deleted.effects).toEqual([{ kind: "unbind", userId: id }]); // their tokens lose the link, nothing else
  });

  it("deleting also forgets their active token", () => {
    let users = withVirtual("Alice");
    const id = users.virtual[0]?.id as string;
    users = run(users, { kind: "setActive", userId: id, tokenId: "t1" }, { validUserIds: new Set([id]), tokenUserId: id }).users;
    expect(users.active).toHaveLength(1);
    expect(run(users, { kind: "deleteVirtual", id }).users.active).toEqual([]);
  });

  it("only the DM may create, rename, delete or link them", () => {
    for (const op of [
      { kind: "createVirtual", name: "x" },
      { kind: "renameVirtual", id: "v-00000000", name: "x" },
      { kind: "deleteVirtual", id: "v-00000000" },
      { kind: "linkVirtual", virtualId: "v-00000000", playerId: "p1" },
      { kind: "setAllowClaim", allow: false },
    ] as UserOp[]) {
      expect(applyUserOp(withVirtual("A"), op, ctx({ actor: asPlayer("p1") }))).toEqual({ ok: false, reason: "forbidden" });
    }
  });
});

describe("linking a virtual player to a real one", () => {
  it("moves the links, removes the virtual player, and hands over the active token", () => {
    let users = withVirtual("Alice");
    const v = users.virtual[0]?.id as string;
    users = run(users, { kind: "setActive", userId: v, tokenId: "t1" }, { validUserIds: new Set([v]), tokenUserId: v }).users;

    const linked = run(users, { kind: "linkVirtual", virtualId: v, playerId: "p1" });
    expect(linked.users.virtual).toEqual([]);
    expect(linked.users.active).toEqual([{ userId: "p1", tokenId: "t1" }]);
    expect(linked.effects).toEqual([{ kind: "retarget", from: v, to: "p1" }]);
  });

  it("keeps the real player's own active token if they already have one", () => {
    let users = withVirtual("Alice");
    const v = users.virtual[0]?.id as string;
    users = run(users, { kind: "setActive", userId: v, tokenId: "t1" }, { validUserIds: new Set([v]), tokenUserId: v }).users;
    users = run(users, { kind: "setActive", userId: "p1", tokenId: "t2" }, { tokenUserId: "p1" }).users;
    const linked = run(users, { kind: "linkVirtual", virtualId: v, playerId: "p1" });
    expect(linked.users.active).toEqual([{ userId: "p1", tokenId: "t2" }]);
  });

  it("refuses unknown players, another virtual player and unknown virtual ids", () => {
    const users = withVirtual("Alice", "Bob");
    const [a, b] = users.virtual.map((v) => v.id) as [string, string];
    expect(applyUserOp(users, { kind: "linkVirtual", virtualId: a, playerId: "ghost" }, ctx())).toEqual({ ok: false, reason: "unknown-user" });
    expect(applyUserOp(users, { kind: "linkVirtual", virtualId: a, playerId: b }, ctx({ validUserIds: new Set([a, b]) }))).toEqual({ ok: false, reason: "unknown-user" });
    expect(applyUserOp(users, { kind: "linkVirtual", virtualId: "v-00000000", playerId: "p1" }, ctx())).toEqual({ ok: false, reason: "unknown-user" });
  });
});

describe("active token", () => {
  const empty = defaultUsers();

  it("each user has only one: choosing another replaces it", () => {
    let users = run(empty, { kind: "setActive", userId: "p1", tokenId: "t1" }, { tokenUserId: "p1" }).users;
    users = run(users, { kind: "setActive", userId: "p1", tokenId: "t2" }, { tokenUserId: "p1" }).users;
    expect(users.active).toEqual([{ userId: "p1", tokenId: "t2" }]);
  });

  it("can be cleared", () => {
    let users = run(empty, { kind: "setActive", userId: "p1", tokenId: "t1" }, { tokenUserId: "p1" }).users;
    users = run(users, { kind: "setActive", userId: "p1", tokenId: null }).users;
    expect(users.active).toEqual([]);
  });

  it("must be a token linked to that user", () => {
    expect(applyUserOp(empty, { kind: "setActive", userId: "p1", tokenId: "t1" }, ctx({ tokenUserId: "p2" }))).toEqual({ ok: false, reason: "invalid" });
    expect(applyUserOp(empty, { kind: "setActive", userId: "p1", tokenId: "t1" }, ctx({ tokenUserId: null }))).toEqual({ ok: false, reason: "invalid" });
    expect(applyUserOp(empty, { kind: "setActive", userId: "p1", tokenId: "t1" }, ctx({ tokenUserId: undefined }))).toEqual({ ok: false, reason: "unknown-token" });
  });

  it("a player sets only their own; the DM sets anyone's; unknown users are refused", () => {
    const op: UserOp = { kind: "setActive", userId: "p1", tokenId: "t1" };
    expect(applyUserOp(empty, op, ctx({ actor: asPlayer("p1"), tokenUserId: "p1" })).ok).toBe(true);
    expect(applyUserOp(empty, op, ctx({ actor: asPlayer("p2"), tokenUserId: "p1" }))).toEqual({ ok: false, reason: "forbidden" });
    expect(applyUserOp(empty, op, ctx({ tokenUserId: "p1" })).ok).toBe(true);
    expect(applyUserOp(empty, { ...op, userId: "ghost" }, ctx({ tokenUserId: "ghost" }))).toEqual({ ok: false, reason: "unknown-user" });
  });

  it("stops at the limit", () => {
    const many = Array.from({ length: MAX_ACTIVE }, (_, i) => ({ userId: `u${i}`, tokenId: `t${i}` }));
    const full = { ...empty, active: many };
    expect(applyUserOp(full, { kind: "setActive", userId: "p1", tokenId: "t1" }, ctx({ tokenUserId: "p1" }))).toEqual({ ok: false, reason: "limit" });
  });
});

describe("keeping the active tokens tidy", () => {
  const users: UsersConfig = {
    ...defaultUsers(),
    active: [
      { userId: "p1", tokenId: "t1" },
      { userId: "p2", tokenId: "t2" },
      { userId: "p3", tokenId: "t3" },
    ],
  };

  it("forgets tokens that were deleted or unregistered", () => {
    const result = run(users, { kind: "pruneActive", removedTokenIds: ["t1"], bound: [] });
    expect(result.users.active.map((a) => a.tokenId)).toEqual(["t2", "t3"]);
  });

  it("forgets a token that now belongs to someone else, or to nobody", () => {
    const result = run(users, {
      kind: "pruneActive",
      removedTokenIds: [],
      bound: [
        { tokenId: "t2", userId: "p9" },
        { tokenId: "t3", userId: null },
        { tokenId: "t1", userId: "p1" },
      ],
    });
    expect(result.users.active.map((a) => a.tokenId)).toEqual(["t1"]);
  });

  it("keeps tokens it knows nothing about (they may be in another scene)", () => {
    const result = run(users, { kind: "pruneActive", removedTokenIds: [], bound: [] });
    expect(result.users.active).toHaveLength(3);
  });
});

describe("remembering real players", () => {
  it("adds new players, updates renamed ones, ignores virtual ids and respects the cap", () => {
    let users = run(defaultUsers(), { kind: "rememberPlayers", players: [{ id: "p1", name: "Pony" }, { id: "v-00000001", name: "fake" }] }).users;
    expect(users.known).toEqual([{ id: "p1", name: "Pony" }]);
    users = run(users, { kind: "rememberPlayers", players: [{ id: "p1", name: "Pony the Great" }] }).users;
    expect(users.known).toEqual([{ id: "p1", name: "Pony the Great" }]);

    const many = Array.from({ length: MAX_KNOWN + 10 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    expect(run(defaultUsers(), { kind: "rememberPlayers", players: many }).users.known).toHaveLength(MAX_KNOWN);
  });
});

describe("the claim switch", () => {
  it("is on by default and can be turned off by the DM only", () => {
    expect(defaultUsers().allowPlayerClaim).toBe(true);
    expect(run(defaultUsers(), { kind: "setAllowClaim", allow: false }).users.allowPlayerClaim).toBe(false);
    expect(applyUserOp(defaultUsers(), { kind: "setAllowClaim", allow: false }, ctx({ actor: asPlayer("p1") }))).toEqual({ ok: false, reason: "forbidden" });
  });
});

describe("reading stored users", () => {
  it("falls back to defaults for junk", () => {
    expect(parseUsers(null)).toEqual(defaultUsers());
    expect(parseUsers("x")).toEqual(defaultUsers());
  });

  it("drops malformed, duplicate and wrongly-typed entries", () => {
    const parsed = parseUsers({
      allowPlayerClaim: false,
      virtual: [
        { id: "v-00000001", name: "Alice" },
        { id: "v-00000001", name: "Dup" },
        { id: "p1", name: "not virtual" },
        { id: "v-zzzzzzzz", name: "bad" },
      ],
      known: [
        { id: "p1", name: "Pony" },
        { id: "v-00000002", name: "virtual in known" },
        { id: 5, name: "x" },
      ],
      active: [
        { userId: "p1", tokenId: "t1" },
        { userId: "p1", tokenId: "t2" },
        { userId: "", tokenId: "t3" },
      ],
    });
    expect(parsed.allowPlayerClaim).toBe(false);
    expect(parsed.virtual).toEqual([{ id: "v-00000001", name: "Alice" }]);
    expect(parsed.known).toEqual([{ id: "p1", name: "Pony" }]);
    expect(parsed.active).toEqual([{ userId: "p1", tokenId: "t1" }]);
  });

  it("is safe with ids that look like built-in property names", () => {
    const parsed = parseUsers({ known: [{ id: "__proto__", name: "x" }, { id: "constructor", name: "y" }], active: [{ userId: "__proto__", tokenId: "t" }] });
    expect(parsed.known.map((k) => k.id)).toEqual(["__proto__", "constructor"]);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("knows which ids a token may be linked to", () => {
    const users = { ...defaultUsers(), virtual: [{ id: "v-00000001", name: "A" }], known: [{ id: "p1", name: "Pony" }] };
    const ids = validUserIds(users, ["p2"]);
    expect([...ids].sort()).toEqual(["p1", "p2", "v-00000001"]);
  });
});

describe("what a player may send", () => {
  it("accepts only setActive", () => {
    expect(parsePlayerUserOp({ kind: "setActive", userId: "p1", tokenId: "t1" })).toEqual({ kind: "setActive", userId: "p1", tokenId: "t1" });
    expect(parsePlayerUserOp({ kind: "setActive", userId: "p1", tokenId: null })).toEqual({ kind: "setActive", userId: "p1", tokenId: null });
    expect(parsePlayerUserOp({ kind: "createVirtual", name: "x" })).toBeNull();
    expect(parsePlayerUserOp({ kind: "deleteVirtual", id: "v-00000001" })).toBeNull();
    expect(parsePlayerUserOp({ kind: "setActive", userId: "", tokenId: "t" })).toBeNull();
    expect(parsePlayerUserOp({ kind: "setActive", userId: "p1", tokenId: 7 })).toBeNull();
    expect(parsePlayerUserOp(undefined)).toBeNull();
  });
});

describe("lists for the DM", () => {
  const users: UsersConfig = {
    ...defaultUsers(),
    virtual: [{ id: "v-00000001", name: "Alice" }],
    known: [
      { id: "p1", name: "Pony (old name)" },
      { id: "p2", name: "Offline Olly" },
    ],
  };

  it("lists online players first (with their current name), then offline ones, then virtual players", () => {
    const views = buildUserViews(users, [{ id: "p1", name: "Pony" }]);
    expect(views.map((v) => [v.name, v.kind, v.online])).toEqual([
      ["Pony", "real", true],
      ["Offline Olly", "real", false],
      ["Alice", "virtual", true],
    ]);
  });

  const token = (id: string, data: Partial<NonNullable<TokenView["data"]>> | null): TokenView => ({
    id,
    name: id,
    canClaim: true,
    data: data === null ? null : { version: 3, userId: null, controller: "dm", faction: "neutral", inEncounter: false, groupId: null, sharedWithPlayers: false, resources: [], ...data },
  });

  it("sorts registered tokens into users, DM controlled, unassigned and orphaned", () => {
    const views = buildUserViews(users, [{ id: "p1", name: "Pony" }]);
    const groups = groupTokens(views, [
      token("a", { userId: "p1", controller: "players" }),
      token("b", { userId: "v-00000001", controller: "players" }),
      token("c", { userId: "p1", controller: "players" }),
      token("d", { controller: "dm" }),
      token("e", { controller: "players" }),
      token("f", { userId: "v-deadbeef", controller: "players" }),
      token("g", null),
    ]);
    expect(groups.byUser.map((e) => [e.user.name, e.tokens.map((t) => t.id)])).toEqual([
      ["Pony", ["a", "c"]],
      ["Offline Olly", []],
      ["Alice", ["b"]],
    ]);
    expect(groups.enemies).toEqual([]);
    expect(groups.dm.map((t) => t.id)).toEqual(["d"]);
    expect(groups.unassigned.map((t) => t.id)).toEqual(["e"]);
    expect(groups.orphaned.map((t) => t.id)).toEqual(["f"]);
  });

  it("keeps enemies out of the DM and unassigned lists, but an enemy linked to a user stays with that user", () => {
    const views = buildUserViews(users, [{ id: "p1", name: "Pony" }]);
    const groups = groupTokens(views, [
      token("goblin", { faction: "enemy", controller: "dm", inEncounter: true }),
      token("sleeper", { faction: "enemy", controller: "dm" }),
      token("charmed", { faction: "enemy", controller: "players", userId: "p1" }),
      token("guard", { faction: "neutral", controller: "dm" }),
    ]);
    expect(groups.enemies.map((t) => t.id)).toEqual(["goblin", "sleeper"]);
    expect(groups.dm.map((t) => t.id)).toEqual(["guard"]);
    expect(groups.unassigned).toEqual([]);
    expect(groups.byUser[0]?.tokens.map((t) => t.id)).toEqual(["charmed"]);
  });
});
