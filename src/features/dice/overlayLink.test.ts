import { afterEach, describe, expect, it } from "vitest";
import { PANEL_HEARTBEAT_KEY } from "../../constants";
import { decodeRoll, encodeRoll, panelIsWatching } from "./overlayLink";
import type { RollMessage } from "./dice";

const full: RollMessage = {
  view: "full",
  id: "r1",
  at: 5,
  by: { id: "p1", name: "ดีเอ็ม Red" },
  visibility: "public",
  expression: "2d6 + 3",
  total: 12,
  terms: [{ count: 2, sides: 6, rolls: [4, 5] }],
  seed: 4000000000,
};
const masked: RollMessage = { view: "masked", id: "r2", at: 6, by: { id: "p2", name: "B" }, dice: [20, 6] };

describe("rolls in a page address", () => {
  it("survive the trip, Thai names included, and contain only URL-safe characters", () => {
    for (const message of [full, masked]) {
      const text = encodeRoll(message);
      expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(decodeRoll(text)).toEqual(message);
    }
  });

  it("refuse anything that is not a valid roll", () => {
    expect(decodeRoll(null)).toBeNull();
    expect(decodeRoll("")).toBeNull();
    expect(decodeRoll("%%%")).toBeNull();
    expect(decodeRoll(btoa("not json"))).toBeNull();
    expect(decodeRoll(btoa(JSON.stringify({ view: "full", id: "x" })))).toBeNull();
  });

  it("a big roll stays a reasonable length", () => {
    const big: RollMessage = { ...full, expression: "24d6", total: 80, terms: [{ count: 24, sides: 6, rolls: Array(24).fill(3) }] };
    expect(encodeRoll(big).length).toBeLessThan(1500);
  });
});

describe("the dice tab's heartbeat", () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  afterEach(() => store.clear());

  it("is fresh only for a couple of seconds", () => {
    expect(panelIsWatching(10_000)).toBe(false);
    store.set(PANEL_HEARTBEAT_KEY, "9000");
    expect(panelIsWatching(10_000)).toBe(true);
    store.set(PANEL_HEARTBEAT_KEY, "6000");
    expect(panelIsWatching(10_000)).toBe(false);
    store.set(PANEL_HEARTBEAT_KEY, "garbage");
    expect(panelIsWatching(10_000)).toBe(false);
  });
});
