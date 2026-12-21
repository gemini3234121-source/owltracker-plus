export type FloatingTextKind = "damage" | "heal" | "blocked";

/** Broadcast payload that asks every client to draw a floating number beside a token. */
export interface FloatingTextMessage {
  tokenId: string;
  kind: FloatingTextKind;
  /** The number to show, e.g. "-17". */
  text: string;
}

const KINDS: readonly string[] = ["damage", "heal", "blocked"];

/**
 * Broadcast data comes from other clients, so it is validated before use.
 * The length caps keep a malformed message from producing an enormous label.
 */
export function isFloatingTextMessage(data: unknown): data is FloatingTextMessage {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    typeof d.tokenId === "string" &&
    d.tokenId.length > 0 &&
    d.tokenId.length <= 64 &&
    typeof d.kind === "string" &&
    KINDS.includes(d.kind) &&
    typeof d.text === "string" &&
    d.text.length > 0 &&
    d.text.length <= 24
  );
}
