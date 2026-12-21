/**
 * Pieces of the corner display that need no Owlbear SDK (so they can be tested): turning a roll
 * into text for a page address and back, and the dice tab's "I am showing" heartbeat.
 */
import { PANEL_HEARTBEAT_KEY } from "../../constants";
import { parseRollMessage, type RollMessage } from "./dice";

const HEARTBEAT_FRESH_MS = 2_500;

/** A roll as text that fits in a page address. Names may be Thai, so it goes through UTF-8. */
export function encodeRoll(message: RollMessage): string {
  let binary = "";
  new TextEncoder().encode(JSON.stringify(message)).forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The roll in an address, checked like any other message. */
export function decodeRoll(text: string | null): RollMessage | null {
  if (!text) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return parseRollMessage(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

/** Is this person looking at the dice tab right now? Then the roll plays there and the corner display is not needed. */
export function panelIsWatching(now = Date.now()): boolean {
  try {
    const beat = Number(localStorage.getItem(PANEL_HEARTBEAT_KEY));
    return Number.isFinite(beat) && now - beat < HEARTBEAT_FRESH_MS;
  } catch {
    return false;
  }
}
