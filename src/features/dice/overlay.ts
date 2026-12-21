/**
 * The corner display: every player's screen replays each roll in a small tray at the bottom right of
 * the map, with "name | total" under it. This module is the background page's half of that: it
 * decides when to open the display and hands it the roll.
 */
import OBR from "@owlbear-rodeo/sdk";
import { OVERLAY_ID } from "../../constants";
import type { RollMessage } from "./dice";
import { encodeRoll, panelIsWatching } from "./overlayLink";

/** Size of the display's popover: a 4:5 tray in a wooden frame with a line of text under it. */
export const OVERLAY_WIDTH = 232;
export const OVERLAY_HEIGHT = 322;
const SCREEN_MARGIN = 14;
/** If the display never reports that it closed, assume it is gone after this long. */
const OPEN_WINDOW_MS = 12_000;

let openUntil = 0;

/** The display reported that it closed. */
export function overlayClosed(): void {
  openUntil = 0;
}

/**
 * Opens the corner display for a roll, unless the dice tab is showing it. A display that is already
 * open listens for rolls itself, so it is only kept open longer.
 */
export async function showOverlay(message: RollMessage): Promise<void> {
  if (panelIsWatching()) return;
  const now = Date.now();
  const alreadyOpen = now < openUntil;
  openUntil = now + OPEN_WINDOW_MS;
  if (alreadyOpen) return;

  const [width, height] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  const page = new URL("dice-overlay.html", window.location.href).pathname;
  await OBR.popover.open({
    id: OVERLAY_ID,
    url: `${page}?roll=${encodeRoll(message)}`,
    width: OVERLAY_WIDTH,
    height: OVERLAY_HEIGHT,
    anchorReference: "POSITION",
    anchorPosition: { left: width - SCREEN_MARGIN, top: height - SCREEN_MARGIN },
    transformOrigin: { horizontal: "RIGHT", vertical: "BOTTOM" },
    hidePaper: true,
    disableClickAway: true,
    marginThreshold: 0,
  });
}
