/** One drawing step of a path. Coordinates are relative to the shape's top-left corner. */
export type PathStep =
  | ["M", number, number]
  | ["L", number, number]
  | ["C", number, number, number, number, number, number]
  | ["Z"];

/** Control-point distance that makes a cubic Bezier approximate a quarter circle. */
const KAPPA = 0.5522847498;

/**
 * Outline of a rectangle with rounded corners. Owlbear's rectangle shape has no corner
 * radius, so rounded shapes are drawn as paths. The radius is limited to half the shorter side.
 */
export function roundedRectSteps(width: number, height: number, radius: number): PathStep[] {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const k = KAPPA * r;
  return [
    ["M", r, 0],
    ["L", width - r, 0],
    ["C", width - r + k, 0, width, r - k, width, r],
    ["L", width, height - r],
    ["C", width, height - r + k, width - r + k, height, width - r, height],
    ["L", r, height],
    ["C", r - k, height, 0, height - r + k, 0, height - r],
    ["L", 0, r],
    ["C", 0, r - k, r - k, 0, r, 0],
    ["Z"],
  ];
}

/** A pill (capsule): the corner radius is half the shorter side. */
export function pillSteps(width: number, height: number): PathStep[] {
  return roundedRectSteps(width, height, Math.min(width, height) / 2);
}

/** A check mark drawn as a stroked line inside a square of the given size. */
export function checkSteps(size: number): PathStep[] {
  return [
    ["M", size * 0.25, size * 0.53],
    ["L", size * 0.43, size * 0.71],
    ["L", size * 0.76, size * 0.32],
  ];
}
