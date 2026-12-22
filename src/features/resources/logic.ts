import type {
  Controller,
  Faction,
  ResourceConfig,
  ResourceTemplate,
  ResourceType,
  ResourceValue,
  TokenResource,
  TokenResources,
} from "./types";

export const MIN_VALUE = 0;
export const VALUE_LIMIT = 9999;
/** Maximum number of presets in the DM's list. */
export const MAX_RESOURCES = 24;
/** Maximum number of resources on one token. */
export const MAX_TOKEN_RESOURCES = 24;
export const MAX_NAME_LENGTH = 24;

/** The 16-color palette (two rows of eight). */
export const PALETTE = [
  "#e5534b", // red
  "#e8793a", // orange
  "#d9a441", // amber
  "#e6d24a", // yellow
  "#9acd5a", // lime
  "#6fb86f", // green
  "#4fb3a9", // teal
  "#3fa9d9", // sky
  "#5b8def", // blue
  "#7a6fe0", // indigo
  "#9b7bd6", // purple
  "#c55fc9", // magenta
  "#d96fa5", // pink
  "#9a6b4f", // brown
  "#9aa5b1", // grey
  "#e9e6dd", // light
] as const;

const RED = PALETTE[0];
const BLUE = PALETTE[8];
const PURPLE = PALETTE[10];
const GREY = PALETTE[14];

export const RESOURCE_TYPES: readonly ResourceType[] = ["bar", "number", "counter", "checkbox"];

const BUILTIN_IDS: readonly string[] = ["health", "armor", "sanity"];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
const GROUP_ID = /^g-[0-9a-f]{8}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export const isResourceType = (value: unknown): value is ResourceType =>
  typeof value === "string" && (RESOURCE_TYPES as readonly string[]).includes(value);

/** Enemy group ids look like g-1a2b3c4d. */
export const isGroupId = (value: unknown): value is string => typeof value === "string" && GROUP_ID.test(value);

export const isValidColor = (value: unknown): value is string => typeof value === "string" && HEX_COLOR.test(value);

// ---------------------------------------------------------------- numbers

/** Values keep at most this many decimal places (so 0.1 + 0.2 is 0.3, not 0.30000000000000004). */
export const DECIMALS = 2;
const DECIMAL_FACTOR = 10 ** DECIMALS;

export function roundValue(n: number): number {
  return Math.round(n * DECIMAL_FACTOR) / DECIMAL_FACTOR;
}

function toNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? roundValue(value) : fallback;
}

function clampNum(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/**
 * Forces a value into the legal range for its type. Numbers may have up to 2 decimals:
 *  - bar: current >= 0 and it MAY exceed the max (overheal); a missing max becomes max(1, current)
 *  - number and counter: >= 0, no max
 *  - checkbox: 0 or 1, no max
 */
export function normalizeResourceValue(type: ResourceType, value: ResourceValue): ResourceValue {
  const current = toNumber(value.current, 0);
  if (type === "checkbox") return { current: current > 0 ? 1 : 0, max: null };
  if (type === "number" || type === "counter") return { current: clampNum(current, MIN_VALUE, VALUE_LIMIT), max: null };
  const max = clampNum(value.max === null ? Math.max(1, current) : toNumber(value.max, 1), MIN_VALUE, VALUE_LIMIT);
  return { current: clampNum(current, MIN_VALUE, VALUE_LIMIT), max };
}

// -------------------------------------------------------------- templates

function builtin(
  id: string,
  name: string,
  color: string,
  type: ResourceType,
  defaultCurrent: number,
  defaultMax: number | null,
): ResourceTemplate {
  return { id, name, color, type, defaultCurrent, defaultMax, visibleToPlayers: true, builtin: true };
}

export function defaultConfig(): ResourceConfig {
  return {
    version: 1,
    showMapBars: true,
    panelShowsAll: false,
    resources: [
      builtin("health", "Health", RED, "bar", 10, 10),
      builtin("armor", "Armor", GREY, "number", 0, null),
      builtin("sanity", "Sanity", PURPLE, "bar", 10, 10),
    ],
  };
}

export function createCustomTemplate(id: string): ResourceTemplate {
  return {
    id,
    name: "Resource",
    color: BLUE,
    type: "bar",
    defaultCurrent: 10,
    defaultMax: 10,
    visibleToPlayers: true,
    builtin: false,
  };
}

/** Cleans one preset that came from storage or from the editor. Returns null for a bad id. */
export function sanitizeTemplate(raw: unknown): ResourceTemplate | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !ID_PATTERN.test(r.id)) return null;

  const rawMax = r.defaultMax === null || r.defaultMax === undefined ? null : toNumber(r.defaultMax, 0);
  // Presets saved before types existed: a maximum meant a bar, no maximum meant a plain number.
  const type = isResourceType(r.type) ? r.type : rawMax === null ? "number" : "bar";
  const value = normalizeResourceValue(type, { current: toNumber(r.defaultCurrent, 0), max: rawMax });
  const name = typeof r.name === "string" ? r.name.trim().slice(0, MAX_NAME_LENGTH) : "";

  return {
    id: r.id,
    name: name || r.id,
    color: isValidColor(r.color) ? r.color.toLowerCase() : GREY,
    type,
    defaultCurrent: value.current,
    defaultMax: value.max,
    visibleToPlayers: r.visibleToPlayers === true,
    // Decided by id, never trusted from stored data.
    builtin: BUILTIN_IDS.includes(r.id),
  };
}

/**
 * Reads the preset list from room metadata. Anything malformed is dropped and
 * missing built-ins are put back, so the UI always has a usable list.
 */
export function parseConfig(raw: unknown): ResourceConfig {
  const defaults = defaultConfig();
  if (typeof raw !== "object" || raw === null) return defaults;
  const list = (raw as { resources?: unknown }).resources;
  if (!Array.isArray(list)) return defaults;

  const seen = new Set<string>();
  const resources: ResourceTemplate[] = [];
  for (const entry of list) {
    const template = sanitizeTemplate(entry);
    if (!template || seen.has(template.id)) continue;
    seen.add(template.id);
    resources.push(template);
  }

  const missing = defaults.resources.filter((d) => !seen.has(d.id));
  return {
    version: 1,
    showMapBars: (raw as { showMapBars?: unknown }).showMapBars !== false,
    panelShowsAll: (raw as { panelShowsAll?: unknown }).panelShowsAll === true,
    resources: [...missing, ...resources].slice(0, MAX_RESOURCES),
  };
}

export function setShowMapBars(config: ResourceConfig, show: boolean): ResourceConfig {
  return { ...config, showMapBars: show };
}

export function setPanelShowsAll(config: ResourceConfig, all: boolean): ResourceConfig {
  return { ...config, panelShowsAll: all };
}

export function canAddTemplate(config: ResourceConfig): boolean {
  return config.resources.length < MAX_RESOURCES;
}

export function addTemplate(config: ResourceConfig, template: ResourceTemplate): ResourceConfig {
  if (!canAddTemplate(config) || config.resources.some((r) => r.id === template.id)) return config;
  return { ...config, resources: [...config.resources, template] };
}

export function updateTemplate(
  config: ResourceConfig,
  id: string,
  patch: Partial<Omit<ResourceTemplate, "id" | "builtin">>,
): ResourceConfig {
  return {
    ...config,
    resources: config.resources.map((r) => (r.id === id ? (sanitizeTemplate({ ...r, ...patch }) ?? r) : r)),
  };
}

/** Built-in presets are never removed. Tokens keep their own copies either way. */
export function removeTemplate(config: ResourceConfig, id: string): ResourceConfig {
  return { ...config, resources: config.resources.filter((r) => r.id !== id || r.builtin) };
}

// ------------------------------------------------------------ token data

export const CONTROLLERS: readonly Controller[] = ["dm", "players"];
export const FACTIONS: readonly Faction[] = ["player", "enemy", "neutral"];
const USER_ID_MAX = 64;

export const isController = (v: unknown): v is Controller => typeof v === "string" && (CONTROLLERS as readonly string[]).includes(v);
export const isFaction = (v: unknown): v is Faction => typeof v === "string" && (FACTIONS as readonly string[]).includes(v);
/** Real Owlbear player ids and our virtual ids are both just non-empty strings of limited length. */
export const isUserId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= USER_ID_MAX;

function sanitizeTokenResource(raw: unknown): TokenResource | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !ID_PATTERN.test(r.id) || !isResourceType(r.type)) return null;

  const value = normalizeResourceValue(r.type, {
    current: toNumber(r.current, 0),
    max: r.max === null || r.max === undefined ? null : toNumber(r.max, 0),
  });
  const name = typeof r.name === "string" ? r.name.trim().slice(0, MAX_NAME_LENGTH) : "";

  return {
    id: r.id,
    name: name || "?",
    color: isValidColor(r.color) ? r.color.toLowerCase() : GREY,
    type: r.type,
    current: value.current,
    max: value.max,
    visibleToPlayers: r.visibleToPlayers === true,
    hiddenOnMap: r.hiddenOnMap === true,
    ...(typeof r.templateId === "string" && ID_PATTERN.test(r.templateId) ? { templateId: r.templateId } : {}),
  };
}

/**
 * Reads one token's data from item metadata. null = not registered.
 * Data written by Phase 2 (version 2: an owner id and a share flag) is upgraded on the fly:
 * a token that had an owner becomes a player-side token linked to that user, and a token
 * without one becomes a DM-controlled token. Nothing has to be registered again.
 */
export function parseTokenResources(raw: unknown): TokenResources | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if ((r.version !== 2 && r.version !== 3) || !Array.isArray(r.resources)) return null;

  const resources: TokenResource[] = [];
  const seen = new Set<string>();
  for (const entry of r.resources) {
    const resource = sanitizeTokenResource(entry);
    if (!resource || seen.has(resource.id)) continue;
    seen.add(resource.id);
    resources.push(resource);
    if (resources.length >= MAX_TOKEN_RESOURCES) break;
  }
  const sharedWithPlayers = r.sharedWithPlayers === true;

  if (r.version === 2) {
    const owner = isUserId(r.ownerId) ? r.ownerId : null;
    return {
      version: 3,
      userId: owner,
      controller: owner ? "players" : "dm",
      faction: owner ? "player" : "neutral",
      inEncounter: false,
      groupId: null,
      sharedWithPlayers,
      resources,
    };
  }

  const faction: Faction = isFaction(r.faction) ? r.faction : "neutral";
  // Encounter membership and groups only make sense for enemies; anything else is dropped.
  const isEnemy = faction === "enemy";
  return {
    version: 3,
    userId: isUserId(r.userId) ? r.userId : null,
    // Anything unreadable falls back to the safe side: players cannot touch it.
    controller: r.controller === "players" ? "players" : "dm",
    faction,
    inEncounter: isEnemy && r.inEncounter === true,
    groupId: isEnemy && isGroupId(r.groupId) ? r.groupId : null,
    sharedWithPlayers,
    resources,
  };
}

/** Moves every link from one user to another (used when a virtual user is linked to a real player). */
export function retargetUser(data: TokenResources, from: string, to: string): TokenResources {
  return data.userId === from ? { ...data, userId: to } : data;
}

/** Takes a token out of an enemy group (used when the group is deleted). The token stays an enemy. */
export function unsetGroup(data: TokenResources, groupId: string): TokenResources {
  return data.groupId === groupId ? { ...data, groupId: null } : data;
}

/** Removes the link to a user (used when a virtual user is deleted). The token stays, with its values. */
export function unbindUser(data: TokenResources, userId: string): TokenResources {
  return data.userId === userId ? { ...data, userId: null } : data;
}

// ------------------------------------------------------------ operations

/** Everything anyone can ask to do to a token. The DM applies them directly; players send them to the DM. */
export type TokenOp =
  | { kind: "register" }
  | { kind: "unregister" }
  | { kind: "setShared"; shared: boolean }
  | { kind: "setResourceVisible"; resourceId: string; visible: boolean }
  | { kind: "setHiddenOnMap"; resourceId: string; hidden: boolean }
  | { kind: "assignUser"; userId: string | null }
  | { kind: "setController"; controller: Controller }
  | { kind: "setFaction"; faction: Faction }
  /** DM: make the token an enemy in the current encounter (registers it first if needed). */
  | { kind: "markEnemy" }
  /** DM: add an enemy to, or take it out of, the current encounter. */
  | { kind: "setInEncounter"; inEncounter: boolean }
  /** DM: put an enemy in a group, or in none (null). */
  | { kind: "setGroup"; groupId: string | null }
  | { kind: "addFromTemplate"; templateId: string }
  | { kind: "addCustom"; name: string; type: ResourceType; color: string }
  | { kind: "adjust"; resourceId: string; delta: number }
  | { kind: "setCurrent"; resourceId: string; current: number }
  | { kind: "setMax"; resourceId: string; max: number }
  | { kind: "toggle"; resourceId: string }
  | { kind: "rename"; resourceId: string; name: string }
  | { kind: "recolor"; resourceId: string; color: string }
  | { kind: "remove"; resourceId: string };

export type Actor = { role: "GM" } | { role: "PLAYER"; id: string };

export type OpFailure =
  | "forbidden"
  | "already-registered"
  | "not-registered"
  | "not-claimable"
  | "limit"
  | "unknown-resource"
  | "unknown-template"
  | "unknown-user"
  | "unknown-group"
  | "not-enemy"
  | "duplicate"
  | "invalid";

export type OpResult = { ok: true; data: TokenResources | null } | { ok: false; reason: OpFailure };

export interface OpContext {
  actor: Actor;
  templates: readonly ResourceTemplate[];
  /** Makes a new resource id (injected so tests are deterministic). */
  makeId: () => string;
  /** May a player register this item? (character-layer image). The DM is never restricted. */
  claimable: boolean;
  /** The DM's switch: may players register tokens themselves? */
  allowClaim: boolean;
  /** Users a token can be linked to: virtual users and the real players the room has seen. */
  validUserIds: ReadonlySet<string>;
  /** Enemy groups that exist in the room. */
  validGroupIds: ReadonlySet<string>;
}

const fail = (reason: OpFailure): OpResult => ({ ok: false, reason });
const ok = (data: TokenResources | null): OpResult => ({ ok: true, data });

export function cleanName(name: string): string | null {
  const trimmed = name.trim().slice(0, MAX_NAME_LENGTH);
  return trimmed === "" ? null : trimmed;
}

/** A newly registered token: a player's token is player-side, linked to them and visible; the DM's is DM-side. */
function freshToken(actor: Actor): TokenResources {
  return actor.role === "PLAYER"
    ? { version: 3, userId: actor.id, controller: "players", faction: "player", inEncounter: false, groupId: null, sharedWithPlayers: true, resources: [] }
    : { version: 3, userId: null, controller: "dm", faction: "neutral", inEncounter: false, groupId: null, sharedWithPlayers: false, resources: [] };
}

function withResource(data: TokenResources, id: string, change: (r: TokenResource) => TokenResource | null): OpResult {
  const target = data.resources.find((r) => r.id === id);
  if (!target) return fail("unknown-resource");
  const next = change(target);
  if (next === null) return fail("invalid");
  return ok({ ...data, resources: data.resources.map((r) => (r.id === id ? next : r)) });
}

/**
 * The single place where "who may do what to a token" and "what does it do" are decided.
 * Pure: takes the current data and returns the new data (or why it was refused).
 *  - the DM may do anything
 *  - a player may register an unregistered token (when the DM allows it), which makes it a
 *    player-side token linked to them
 *  - a player may edit the values of any player-side token, not only their own
 *  - a player can never touch a DM-controlled token, nor the DM-only settings
 *    (linking to a user, side, faction, sharing, hiding, unregistering)
 */
export function applyOp(data: TokenResources | null, op: TokenOp, ctx: OpContext): OpResult {
  const { actor } = ctx;
  const isGm = actor.role === "GM";

  if (op.kind === "register") {
    if (data) return fail("already-registered");
    if (!isGm && !(ctx.claimable && ctx.allowClaim)) return fail("not-claimable");
    return ok(freshToken(actor));
  }

  // Linking an unregistered token to a user, or marking it as an enemy, registers it at the same time.
  const current = data ?? ((op.kind === "assignUser" || op.kind === "markEnemy") && isGm ? freshToken(actor) : null);
  if (!current) return fail("not-registered");
  if (!isGm && current.controller !== "players") return fail("forbidden");

  // The token's own resources are always visible to everyone on a player-side token; only the DM hides things.
  const visibleByDefault = (template?: ResourceTemplate): boolean => (isGm ? (template?.visibleToPlayers ?? true) : true);
  const hasRoom = current.resources.length < MAX_TOKEN_RESOURCES;

  switch (op.kind) {
    case "unregister":
      return isGm ? ok(null) : fail("forbidden");

    case "setShared":
      return isGm ? ok({ ...current, sharedWithPlayers: op.shared }) : fail("forbidden");

    case "setController":
      return isGm ? ok({ ...current, controller: op.controller }) : fail("forbidden");

    case "setFaction":
      if (!isGm) return fail("forbidden");
      // Leaving the enemy side also leaves the encounter and the group.
      return ok(op.faction === "enemy" ? { ...current, faction: "enemy" } : { ...current, faction: op.faction, inEncounter: false, groupId: null });

    case "markEnemy":
      return isGm ? ok({ ...current, faction: "enemy", inEncounter: true }) : fail("forbidden");

    case "setInEncounter":
      if (!isGm) return fail("forbidden");
      if (current.faction !== "enemy") return fail("not-enemy");
      return ok({ ...current, inEncounter: op.inEncounter });

    case "setGroup":
      if (!isGm) return fail("forbidden");
      if (current.faction !== "enemy") return fail("not-enemy");
      if (op.groupId !== null && !ctx.validGroupIds.has(op.groupId)) return fail("unknown-group");
      return ok({ ...current, groupId: op.groupId });

    case "assignUser": {
      if (!isGm) return fail("forbidden");
      if (op.userId === null) return ok({ ...current, userId: null });
      if (!ctx.validUserIds.has(op.userId)) return fail("unknown-user");
      // A token that belongs to a user is a player-side token (so it is no longer an enemy).
      return ok({ ...current, userId: op.userId, controller: "players", faction: "player", inEncounter: false, groupId: null });
    }

    case "setResourceVisible":
      if (!isGm) return fail("forbidden");
      return withResource(current, op.resourceId, (r) => ({ ...r, visibleToPlayers: op.visible }));

    // Anyone who may edit this token (the DM, or a player on a player-side token) can hide a value from the map.
    case "setHiddenOnMap":
      return withResource(current, op.resourceId, (r) => ({ ...r, hiddenOnMap: op.hidden }));

    case "addFromTemplate": {
      const template = ctx.templates.find((t) => t.id === op.templateId);
      if (!template) return fail("unknown-template");
      if (!isGm && !template.visibleToPlayers) return fail("unknown-template");
      if (current.resources.some((r) => r.templateId === template.id)) return fail("duplicate");
      if (!hasRoom) return fail("limit");
      const value = normalizeResourceValue(template.type, { current: template.defaultCurrent, max: template.defaultMax });
      const resource: TokenResource = {
        id: ctx.makeId(),
        name: template.name,
        color: template.color,
        type: template.type,
        current: value.current,
        max: value.max,
        visibleToPlayers: visibleByDefault(template),
        hiddenOnMap: false,
        templateId: template.id,
      };
      return ok({ ...current, resources: [...current.resources, resource] });
    }

    case "addCustom": {
      const name = cleanName(op.name);
      if (!name || !isResourceType(op.type) || !isValidColor(op.color)) return fail("invalid");
      if (!hasRoom) return fail("limit");
      const value = normalizeResourceValue(op.type, { current: op.type === "bar" ? 10 : 0, max: op.type === "bar" ? 10 : null });
      const resource: TokenResource = {
        id: ctx.makeId(),
        name,
        color: op.color.toLowerCase(),
        type: op.type,
        current: value.current,
        max: value.max,
        visibleToPlayers: visibleByDefault(),
        hiddenOnMap: false,
      };
      return ok({ ...current, resources: [...current.resources, resource] });
    }

    case "adjust":
      if (!Number.isFinite(op.delta)) return fail("invalid");
      return withResource(current, op.resourceId, (r) => {
        // Numbers are typed, never stepped; counters move one step at a time.
        if (r.type === "checkbox" || r.type === "number") return null;
        if (r.type === "counter" && Math.abs(op.delta) !== 1) return null;
        return { ...r, ...normalizeResourceValue(r.type, { current: r.current + op.delta, max: r.max }) };
      });

    case "setCurrent":
      if (!Number.isFinite(op.current)) return fail("invalid");
      return withResource(current, op.resourceId, (r) => {
        // Counters change only by the - and + buttons, not by typing a value.
        if (r.type === "checkbox" || r.type === "counter") return null;
        return { ...r, ...normalizeResourceValue(r.type, { current: op.current, max: r.max }) };
      });

    case "setMax":
      if (!Number.isFinite(op.max)) return fail("invalid");
      return withResource(current, op.resourceId, (r) => {
        if (r.type !== "bar") return null;
        // The current value is left alone, so lowering the maximum below it is simply an overheal.
        return { ...r, ...normalizeResourceValue("bar", { current: r.current, max: op.max }) };
      });

    case "toggle":
      return withResource(current, op.resourceId, (r) => (r.type === "checkbox" ? { ...r, current: r.current > 0 ? 0 : 1 } : null));

    case "rename": {
      const name = cleanName(op.name);
      if (!name) return fail("invalid");
      return withResource(current, op.resourceId, (r) => ({ ...r, name }));
    }

    case "recolor":
      if (!isValidColor(op.color)) return fail("invalid");
      return withResource(current, op.resourceId, (r) => ({ ...r, color: op.color.toLowerCase() }));

    case "remove": {
      if (!current.resources.some((r) => r.id === op.resourceId)) return fail("unknown-resource");
      return ok({ ...current, resources: current.resources.filter((r) => r.id !== op.resourceId) });
    }
  }
}

/** Ops arrive from other clients as plain data: check the shape and size before using them. */
export function parseTokenOp(raw: unknown): TokenOp | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = (v: unknown): v is string => typeof v === "string" && ID_PATTERN.test(v);
  const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

  switch (r.kind) {
    case "register":
    case "unregister":
      return { kind: r.kind };
    case "setShared":
      return typeof r.shared === "boolean" ? { kind: "setShared", shared: r.shared } : null;
    case "setController":
      return isController(r.controller) ? { kind: "setController", controller: r.controller } : null;
    case "setFaction":
      return isFaction(r.faction) ? { kind: "setFaction", faction: r.faction } : null;
    case "markEnemy":
      return { kind: "markEnemy" };
    case "setInEncounter":
      return typeof r.inEncounter === "boolean" ? { kind: "setInEncounter", inEncounter: r.inEncounter } : null;
    case "setGroup":
      if (r.groupId === null) return { kind: "setGroup", groupId: null };
      return isGroupId(r.groupId) ? { kind: "setGroup", groupId: r.groupId } : null;
    case "assignUser":
      if (r.userId === null) return { kind: "assignUser", userId: null };
      return isUserId(r.userId) ? { kind: "assignUser", userId: r.userId } : null;
    case "setResourceVisible":
      return id(r.resourceId) && typeof r.visible === "boolean"
        ? { kind: "setResourceVisible", resourceId: r.resourceId, visible: r.visible }
        : null;
    case "setHiddenOnMap":
      return id(r.resourceId) && typeof r.hidden === "boolean"
        ? { kind: "setHiddenOnMap", resourceId: r.resourceId, hidden: r.hidden }
        : null;
    case "addFromTemplate":
      return id(r.templateId) ? { kind: "addFromTemplate", templateId: r.templateId } : null;
    case "addCustom":
      return str(r.name, 64) && isResourceType(r.type) && isValidColor(r.color)
        ? { kind: "addCustom", name: r.name, type: r.type, color: r.color }
        : null;
    case "adjust":
      return id(r.resourceId) && num(r.delta) ? { kind: "adjust", resourceId: r.resourceId, delta: r.delta } : null;
    case "setCurrent":
      return id(r.resourceId) && num(r.current)
        ? { kind: "setCurrent", resourceId: r.resourceId, current: r.current }
        : null;
    case "setMax":
      return id(r.resourceId) && num(r.max) ? { kind: "setMax", resourceId: r.resourceId, max: r.max } : null;
    case "toggle":
      return id(r.resourceId) ? { kind: "toggle", resourceId: r.resourceId } : null;
    case "rename":
      return id(r.resourceId) && str(r.name, 64) ? { kind: "rename", resourceId: r.resourceId, name: r.name } : null;
    case "recolor":
      return id(r.resourceId) && isValidColor(r.color)
        ? { kind: "recolor", resourceId: r.resourceId, color: r.color }
        : null;
    case "remove":
      return id(r.resourceId) ? { kind: "remove", resourceId: r.resourceId } : null;
    default:
      return null;
  }
}
