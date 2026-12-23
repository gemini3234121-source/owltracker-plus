import { describe, expect, it } from "vitest";
import type { TokenResource } from "../resources/types";
import { badgeFontFactor, layoutBars, type Box } from "./layout";

const DPI = 100;
const box: Box = { min: { x: 0, y: 0 }, max: { x: 100, y: 100 }, width: 100 };

const res = (over: Partial<TokenResource> & Pick<TokenResource, "type">): TokenResource => ({
  id: "r-1",
  name: "x",
  color: "#e5534b",
  current: 0,
  max: null,
  visibleToPlayers: true,
  hiddenOnMap: false,
  ...over,
});

const texts = (prims: ReturnType<typeof layoutBars>) =>
  prims.flatMap((p) => (p.kind === "text" ? [p.text] : []));

describe("layoutBars", () => {
  it("draws nothing without resources", () => {
    expect(layoutBars(box, DPI, [])).toEqual([]);
  });

  it("stacks rounded bars under the token and writes current/max", () => {
    const prims = layoutBars(box, DPI, [
      res({ type: "bar", current: 6, max: 12 }),
      res({ id: "r-2", type: "bar", current: 10, max: 10, color: "#9b7bd6" }),
    ]);
    expect(texts(prims)).toEqual(["6/12", "10/10"]);
    const pills = prims.filter((p) => p.kind === "pill");
    expect(pills.every((p) => p.y > box.max.y)).toBe(true);
    const fill = pills.find((p) => p.kind === "pill" && p.color === "#e5534b");
    expect(fill?.kind === "pill" && fill.width).toBeCloseTo(57); // half of the 114 wide bar
  });

  it("is smaller than one grid cell tall, so it does not cover the map", () => {
    const pill = layoutBars(box, DPI, [res({ type: "bar", current: 1, max: 2 })])[0];
    expect(pill?.kind === "pill" && pill.height).toBeLessThan(DPI * 0.25);
  });

  it("skips the fill for an empty bar but keeps the track and the text", () => {
    const prims = layoutBars(box, DPI, [res({ type: "bar", current: 0, max: 12 })]);
    expect(prims.filter((p) => p.kind === "pill")).toHaveLength(1);
    expect(texts(prims)).toEqual(["0/12"]);
  });

  it("shows counters as badges left to right, centred on the token", () => {
    const prims = layoutBars(box, DPI, [
      res({ type: "counter", current: 3 }),
      res({ id: "r-2", type: "counter", current: 7, color: "#5b8def" }),
    ]);
    const circles = prims.filter((p) => p.kind === "circle");
    expect(circles).toHaveLength(2);
    expect(circles[0]?.x).toBeLessThan(circles[1]?.x ?? 0);
    expect(circles[1]?.kind === "circle" && (circles[0]?.x ?? 0) + circles[1].x + circles[1].diameter).toBeCloseTo(box.min.x + box.max.x);
    expect(texts(prims)).toEqual(["3", "7"]);
  });

  it("draws numbers and counters identically", () => {
    const shape = (type: "number" | "counter") => layoutBars(box, DPI, [res({ type, current: 4 })]);
    expect(shape("number")).toEqual(shape("counter"));
  });

  it("shows a ticked checkbox as a filled square with a check mark, an empty one as an outlined square", () => {
    const prims = layoutBars(box, DPI, [
      res({ type: "checkbox", current: 1, color: "#d9a441" }),
      res({ id: "r-2", type: "checkbox", current: 0, color: "#4fb3a9" }),
    ]);
    const [ticked, empty] = prims.filter((p) => p.kind === "box");
    expect(ticked?.kind === "box" && ticked.color).toBe("#d9a441");
    expect(ticked?.kind === "box" && ticked.ring).toBeUndefined();
    expect(empty?.kind === "box" && empty.color).not.toBe("#4fb3a9");
    expect(empty?.kind === "box" && empty.ring?.color).toBe("#4fb3a9");
    expect(prims.filter((p) => p.kind === "check")).toHaveLength(1); // only the ticked one
    expect(texts(prims)).toEqual([]);
  });

  it("draws an overhealed bar full, with a white outline, and shows the real numbers", () => {
    const prims = layoutBars(box, DPI, [res({ type: "bar", current: 15, max: 10 })]);
    const fill = prims.filter((p) => p.kind === "pill").at(-1);
    expect(fill?.kind === "pill" && fill.width).toBeCloseTo(114);
    expect(fill?.kind === "pill" && fill.ring?.color).toBe("#ffffff");
    expect(texts(prims)).toEqual(["15/10"]);
    const normal = layoutBars(box, DPI, [res({ type: "bar", current: 10, max: 10 })]).filter((p) => p.kind === "pill").at(-1);
    expect(normal?.kind === "pill" && normal.ring).toBeUndefined();
  });

  it("keeps badges and checkboxes above the bars so they never overlap", () => {
    const prims = layoutBars(box, DPI, [
      res({ type: "bar", current: 5, max: 10 }),
      res({ id: "r-2", type: "counter", current: 2 }),
      res({ id: "r-3", type: "checkbox", current: 1 }),
    ]);
    const barTop = Math.min(...prims.flatMap((p) => (p.kind === "pill" ? [p.y] : [])));
    const badgeBottoms = prims.flatMap((p) => (p.kind === "circle" ? [p.y + p.diameter] : p.kind === "box" ? [p.y + p.size] : []));
    expect(badgeBottoms).toHaveLength(2);
    for (const bottom of badgeBottoms) expect(bottom).toBeLessThan(barTop);
  });

  it("writes decimals as they are and shrinks the text of long numbers to fit the badge", () => {
    const prims = layoutBars(box, DPI, [res({ type: "counter", current: 12.75 }), res({ id: "r-2", type: "number", current: 3 })]);
    expect(texts(prims)).toEqual(["12.75", "3"]);
    expect(badgeFontFactor(5)).toBeLessThan(badgeFontFactor(3));
    expect(badgeFontFactor(3)).toBeLessThan(badgeFontFactor(1));
  });

  it("makes badges smaller than a quarter of a grid cell", () => {
    const circle = layoutBars(box, DPI, [res({ type: "counter", current: 1 })]).find((p) => p.kind === "circle");
    expect(circle?.kind === "circle" && circle.diameter).toBeLessThan(DPI * 0.25);
  });

  it("puts text last so it is drawn on top", () => {
    const prims = layoutBars(box, DPI, [res({ type: "bar", current: 5, max: 10 }), res({ id: "r-2", type: "counter", current: 2 })]);
    const firstText = prims.findIndex((p) => p.kind === "text");
    expect(prims.slice(firstText).every((p) => p.kind === "text")).toBe(true);
  });

  it("keeps very narrow and very wide tokens at a sane bar width", () => {
    const entry = [res({ type: "bar", current: 1, max: 2 })];
    const narrow = layoutBars({ ...box, max: { x: 10, y: 10 }, width: 10 }, DPI, entry)[0];
    const wide = layoutBars({ min: { x: 0, y: 0 }, max: { x: 900, y: 900 }, width: 900 }, DPI, entry)[0];
    expect(narrow?.kind === "pill" && narrow.width).toBe(70);
    expect(wide?.kind === "pill" && wide.width).toBeCloseTo(914);
  });
});
