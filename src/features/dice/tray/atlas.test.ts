import { describe, expect, it } from "vitest";
import { paintAtlas } from "./atlas";
import { MODELED_SHAPES, dieModel } from "./dieModel";

/** A stand-in for a canvas that only records which texts were drawn. */
function fakeCanvas() {
  const drawn: string[] = [];
  const ctx = new Proxy(
    { fillText: (text: string) => drawn.push(text), measureText: (text: string) => ({ width: text.length * 10 }) } as Record<string, unknown>,
    { get: (target, key: string) => (key in target ? target[key] : () => undefined), set: () => true },
  );
  const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
  return { canvas, drawn };
}

describe("paintAtlas", () => {
  it("prints each number once on a numbered die", () => {
    for (const shape of MODELED_SHAPES.filter((s) => s !== 4 && s !== 10)) {
      const { canvas, drawn } = fakeCanvas();
      paintAtlas(canvas, dieModel(shape), "number");
      expect(drawn.map(Number).sort((a, b) => a - b)).toEqual(Array.from({ length: shape }, (_, i) => i + 1));
    }
  });

  it("a d10 prints 0 to 9 and the tens die prints 00 to 90", () => {
    const units = fakeCanvas();
    paintAtlas(units.canvas, dieModel(10), "number");
    expect([...units.drawn].sort()).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    const tens = fakeCanvas();
    paintAtlas(tens.canvas, dieModel(10), "tens");
    expect([...tens.drawn].sort()).toEqual(["00", "10", "20", "30", "40", "50", "60", "70", "80", "90"]);
  });

  it("a d4 prints three corner numbers on each of its four faces", () => {
    const { canvas, drawn } = fakeCanvas();
    paintAtlas(canvas, dieModel(4), "number");
    expect(drawn).toHaveLength(12);
    for (const n of ["1", "2", "3", "4"]) expect(drawn.filter((d) => d === n)).toHaveLength(3);
  });

  it("a masked die shows only question marks, and a fixed label shows only that label", () => {
    for (const shape of MODELED_SHAPES) {
      const { canvas, drawn } = fakeCanvas();
      paintAtlas(canvas, dieModel(shape), "masked");
      expect(new Set(drawn)).toEqual(new Set(["?"]));
    }
    const fixed = fakeCanvas();
    paintAtlas(fixed.canvas, dieModel(20), { fixed: "37" });
    expect(new Set(fixed.drawn)).toEqual(new Set(["37"]));
    expect(fixed.drawn).toHaveLength(20);
  });

  it("sizes the canvas to fit one cell per face", () => {
    const { canvas } = fakeCanvas();
    paintAtlas(canvas, dieModel(20), "number");
    expect(canvas.width).toBe(5 * 128);
    expect(canvas.height).toBe(4 * 128);
  });
});
