/**
 * Namespace for everything this extension shares with other extensions
 * (broadcast channels now, metadata keys in later phases).
 * Owlbear recommends a reverse-domain style prefix to avoid collisions.
 */
export const EXT_ID = "com.owltracker-plus";

export const CHANNELS = {
  floatingText: `${EXT_ID}/floating-text`,
  /** Players ask the DM's client to change a token (the DM validates and writes). */
  tokenOp: `${EXT_ID}/token-op`,
  /** Players ask the DM's client to change their active token. */
  userOp: `${EXT_ID}/user-op`,
  /** Players ask the DM's client to roll for them (the DM's client picks the numbers). */
  diceRequest: `${EXT_ID}/dice-request`,
  /** Roll results. Only messages sent by a DM are accepted (see features/dice/diceHandler.ts). */
  diceResult: `${EXT_ID}/dice-result`,
  /** Sent to this client's own pages when the corner roll display closes. */
  overlayClosed: `${EXT_ID}/dice-overlay-closed`,
} as const;

/** Keys under which this extension stores data in Owlbear metadata. */
export const METADATA_KEYS = {
  /** Room metadata: the resource template list (DM writes, everyone reads). */
  config: `${EXT_ID}/config`,
  /** Item metadata: the resource values that belong to one token. */
  token: `${EXT_ID}/token`,
  /** Room metadata: virtual players, known real players, active tokens, the claim switch (DM writes, everyone reads). */
  users: `${EXT_ID}/users`,
  /** Room metadata: enemy groups and which players may select or damage enemies (DM writes, everyone reads). */
  enemies: `${EXT_ID}/enemies`,
  /** Room metadata: which players may roll and which visibility modes they may pick (DM writes, everyone reads). */
  dice: `${EXT_ID}/dice`,
} as const;

/** Browser storage key of this client's own roll history (never shared through Owlbear). */
export const HISTORY_STORAGE_KEY = `${EXT_ID}/dice-history`;

/** Id of the popover that replays everyone's rolls in a corner of the screen. */
export const OVERLAY_ID = `${EXT_ID}/dice-overlay`;

/** The dice tab writes the time here while it is open and showing; the corner display stays away then, so a roll is not shown twice. */
export const PANEL_HEARTBEAT_KEY = `${EXT_ID}/dice-panel-heartbeat`;
