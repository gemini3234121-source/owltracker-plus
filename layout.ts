import type { TokenResource } from "../resources/types";

/** The part of Owlbear's BoundingBox that the layout needs. */
export interface Box {
  min: { x: number; y: number };
  max: { x: number; y: number };
  width: number;
}

/** Shapes to draw, in scene units. x/y is the top-left corner of the shape's bounding box. */
export type Primitive =
  | {
      kind: "pill";
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      opacity: number;
      ring?: { color: string; width: number };
    }
  | {
      kind: "box";
      x: number;
      y: number;
      size: number;
      color: string;
      opacity: number;
      ring?: { color: string; width: number };
    }
  | { kind: "check"; x: number; y: number; size: number; color: string }
  | {
      kind: "circle";
      x: number;
      y: number;
      diameter: number;
      color: string;
      opacity: number;
      ring?: { color: string; width: number };
    }
  | { kind: "text"; x: number; y: number; width: number; height: number; text: string; fontSize: number };

// Sizes as a fraction of one grid cell, so everything scales with the map.
const BAR_HEIGHT = 0.12;
const GAP = 0.03;
const BADGE = 0.18;
/** Space between the bottom of a badge and the token's bottom edge, so badges never touch the bars below. */
const BADGE_LIFT = 0.03;
/** How far a bar sticks out past each side of the token. */
const BAR_OVERHANG = 0.07;
const MIN_BAR_WIDTH = 0.7;

/** Font size of a badge's text as a fraction of the badge, smaller for longer numbers (e.g. 12.75). */
export function badgeFontFactor(length: number): number {
  if (length <= 2) return 0.58;
  if (length === 3) return 0.46;
  if (length === 4) return 0.38;
  return 0.32;
}

const TRACK_COLOR = "#12141c";

/**
 * Lays out the status display for one token:
 *  - bars become rounded bars stacked under the token ("12/12")
 *  - numbers and counters become small round badges centred along the token's lower edge
 *  - checkboxes become small rounded squares in the same row (ticked: filled with a check mark,
 *    not ticked: a dark square with a thin outline)
 * A bar whose value is above its maximum is drawn full with a white outline (overheal).
 * Draw order matters: shapes first, text last (text sits on top).
 */
export function layoutBars(box: Box, dpi: number, resources: readonly TokenResource[]): Primitive[] {
  const barHeight = dpi * BAR_HEIGHT;
  const gap = dpi * GAP;
  const badge = dpi * BADGE;
  const barWidth = Math.max(dpi * MIN_BAR_WIDTH, box.width + 2 * dpi * BAR_OVERHANG);
  const left = (box.min.x + box.max.x) / 2 - barWidth / 2;

  const shapes: Primitive[] = [];
  const texts: Primitive[] = [];

  let y = box.max.y + gap;
  for (const resource of resources.filter((r) => r.type === "bar")) {
    const max = resource.max ?? 0;
    shapes.push({ kind: "pill", x: left, y, width: barWidth, height: barHeight, color: TRACK_COLOR, opacity: 0.7 });
    const ratio = max > 0 ? Math.min(1, resource.current / max) : 0;
    if (ratio > 0) {
      const overheal = max > 0 && resource.current > max;
      shapes.push({
        kind: "pill",
        x: left,
        y,
        width: barWidth * ratio,
        height: barHeight,
        color: resource.color,
        opacity: 0.95,
        ...(overheal ? { ring: { color: "#ffffff", width: barHeight * 0.1 } } : {}),
      });
    }
    texts.push({
      kind: "text",
      x: left,
      y,
      width: barWidth,
      height: barHeight,
      text: `${resource.current}/${max}`,
      fontSize: barHeight * 0.9,
    });
    y += barHeight + gap;
  }

  const badges = resources.filter((r) => r.type !== "bar");
  const rowWidth = badges.length * badge + Math.max(0, badges.length - 1) * gap;
  const startX = (box.min.x + box.max.x - rowWidth) / 2;
  badges.forEach((resource, i) => {
    const x = startX + i * (badge + gap);
    const top = box.max.y - badge - dpi * BADGE_LIFT;

    if (resource.type === "checkbox") {
      const ticked = resource.current > 0;
      shapes.push(
        ticked
          ? { kind: "box", x, y: top, size: badge, color: resource.color, opacity: 0.95 }
          : { kind: "box", x, y: top, size: badge, color: TRACK_COLOR, opacity: 0.6, ring: { color: resource.color, width: badge * 0.07 } },
      );
      if (ticked) shapes.push({ kind: "check", x, y: top, size: badge, color: TRACK_COLOR });
      return;
    }

    shapes.push({ kind: "circle", x, y: top, diameter: badge, color: resource.color, opacity: 0.95 });
    texts.push({
      kind: "text",
      x,
      y: top,
      width: badge,
      height: badge,
      text: String(resource.current),
      fontSize: badge * badgeFontFactor(String(resource.current).length),
    });
  });

  return [...shapes, ...texts];
}
