import { describe, expect, it } from "vitest";
import { hexToHue, hslToHex, hueToHex } from "./color";
import { PALETTE, isValidColor } from "./logic";

describe("hue slider colors", () => {
  it("always produce valid #rrggbb colors", () => {
    for (let hue = 0; hue <= 360; hue += 15) expect(isValidColor(hueToHex(hue))).toBe(true);
  });

  it("matches known conversions", () => {
    expect(hslToHex(0, 100, 50)).toBe("#ff0000");
    expect(hslToHex(120, 100, 50)).toBe("#00ff00");
    expect(hslToHex(240, 100, 50)).toBe("#0000ff");
    expect(hslToHex(0, 0, 100)).toBe("#ffffff");
  });

  it("reads the hue back from a slider color", () => {
    for (let hue = 0; hue < 360; hue += 10) {
      const back = hexToHue(hueToHex(hue));
      const diff = Math.min(Math.abs(back - hue), 360 - Math.abs(back - hue));
      expect(diff).toBeLessThanOrEqual(2);
    }
  });

  it("treats greys and bad input as hue 0", () => {
    expect(hexToHue("#9aa5b1")).toBeGreaterThan(0); // slightly blue grey
    expect(hexToHue("#808080")).toBe(0);
    expect(hexToHue("nope")).toBe(0);
  });
});

describe("palette", () => {
  it("has 16 distinct valid colors", () => {
    expect(PALETTE).toHaveLength(16);
    expect(new Set(PALETTE).size).toBe(16);
    expect(PALETTE.every(isValidColor)).toBe(true);
  });
});
