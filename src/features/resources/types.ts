/**
 * How a resource is edited:
 *  - bar: current / maximum, with - and + buttons and typing
 *  - number: one number you type directly
 *  - counter: one number changed only with - and + buttons (one step at a time)
 *  - checkbox: on / off
 * On the map, number and counter look the same (a round badge with the value).
 */
export type ResourceType = "bar" | "number" | "counter" | "checkbox";

/**
 * A preset ("default") the DM defines. It is COPIED onto a token when someone adds it,
 * so editing or deleting a preset never changes resources that tokens already have.
 */
export interface ResourceTemplate {
  id: string;
  name: string;
  /** "#rrggbb" */
  color: string;
  type: ResourceType;
  defaultCurrent: number;
  /** Only used by bars; null for the other types. */
  defaultMax: number | null;
  /** Whether players may see this resource on DM tokens, and whether it is offered to players as a preset. */
  visibleToPlayers: boolean;
  /** Built-in presets (Health, Armor, Sanity) cannot be deleted. */
  builtin: boolean;
}

export interface ResourceConfig {
  version: 1;
  /** Draw status bars beside registered tokens on the map. */
  showMapBars: boolean;
  /** The Token tab lists every token the viewer may see, not only the selected ones. */
  panelShowsAll: boolean;
  resources: ResourceTemplate[];
}

export interface ResourceValue {
  current: number;
  max: number | null;
}

/** One resource that lives on a token. Has its own name and color, independent of any preset. */
export interface TokenResource {
  id: string;
  name: string;
  color: string;
  type: ResourceType;
  /** bar/counter: the value. checkbox: 1 = ticked, 0 = not ticked. */
  current: number;
  /** bars only. */
  max: number | null;
  /** DM tokens: may players see it? Ignored for the token's owner. */
  visibleToPlayers: boolean;
  /**
   * Hidden from the status display on the map (to reduce clutter). It is still listed and
   * editable in the token's panel, and what players may see there is unchanged.
   */
  hiddenOnMap: boolean;
  /** Set when it was added from a preset, so the add list can hide presets already on the token. */
  templateId?: string;
}

/** Who may edit a token: "players" = every player, "dm" = only the DM. */
export type Controller = "dm" | "players";

/**
 * Which side a token is on. This is a classification only: it is separate from who owns the
 * token (userId) and who may edit it (controller). Enemies are managed in features/enemies.
 */
export type Faction = "player" | "enemy" | "neutral";

/** Everything this extension stores on one token (item metadata). */
export interface TokenResources {
  version: 3;
  /** The one user (real Owlbear player id, or a virtual user id) this token is linked to; null = nobody. */
  userId: string | null;
  /**
   * Players can see and edit a token whose controller is "players".
   * A token controlled by "dm" is off-limits to players, except that the DM can share it for viewing.
   */
  controller: Controller;
  faction: Faction;
  /** Enemies only: is this token one of the "Current Enemies" of the running encounter? false for every other faction. */
  inEncounter: boolean;
  /** Enemies only: id of an enemy group (defined in the room's enemies config); null = no group. */
  groupId: string | null;
  /** Only meaningful for DM-controlled tokens: may players see (not edit) them? */
  sharedWithPlayers: boolean;
  resources: TokenResource[];
}

/** What the UI needs to know about a selected token. */
export interface TokenView {
  id: string;
  /** Empty when the token has neither a label nor a name. */
  name: string;
  /** null = token not registered yet. */
  data: TokenResources | null;
  /** True when a player is allowed to register this token (a character-layer image). */
  canClaim: boolean;
}
