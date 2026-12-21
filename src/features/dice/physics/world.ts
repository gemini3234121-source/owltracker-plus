/**
 * The fixed world every tray uses: the same floor, the same die size and the same places where
 * dice lie before a roll, on every screen. That is what lets each client replay a roll from just
 * a seed and see the same thing. Pure numbers, no physics engine and no drawing.
 */

/** Floor of the tray in world units (the tray is 4:5 on every screen). */
export const FLOOR_WIDTH = 6;
export const FLOOR_DEPTH = 7.5;
/** Circumradius of every die. Dice are never scaled: with many dice they crowd each other. */
export const DIE_RADIUS = 0.62;
/** Space kept clear at the top of the tray for the close button and the total, and across the middle for the roll button. */
export const TOP_PAD = 1.5;
export const BAND = 1.2;
const SPACING = 1.4;

export interface Slot {
  x: number;
  z: number;
}

const COLUMNS = Math.floor(FLOOR_WIDTH / SPACING);

/** Centres (z) of the rows dice can lie in: first the rows above the middle band, then those below it. */
function rowCentres(): number[] {
  const zone = (from: number, to: number): number[] => {
    const rows = Math.floor((to - from) / SPACING);
    const slack = (to - from - rows * SPACING) / 2;
    return Array.from({ length: rows }, (_, k) => from + slack + (k + 0.5) * SPACING);
  };
  return [...zone(-FLOOR_DEPTH / 2 + TOP_PAD, -BAND / 2), ...zone(BAND / 2, FLOOR_DEPTH / 2)];
}

const ROWS = rowCentres();

/** How many dice fit lying on the floor without touching. */
export const CAPACITY = ROWS.length * COLUMNS;

/**
 * Where die `index` of `count` lies before it is rolled. Only the first CAPACITY dice have a place
 * on the floor; later dice are held above the first ones when a roll starts (see `holdHeight`).
 */
export function restSlot(index: number, count: number): Slot {
  const place = index % CAPACITY;
  const layerCount = Math.min(CAPACITY, Math.max(0, count - Math.floor(index / CAPACITY) * CAPACITY));
  const row = Math.floor(place / COLUMNS);
  const inRow = Math.min(COLUMNS, layerCount - row * COLUMNS);
  const column = place % COLUMNS;
  return { x: (column - (Math.max(1, inRow) - 1) / 2) * SPACING, z: ROWS[row]! };
}

/** Dice past the first CAPACITY start a roll stacked above the others. */
export const holdHeight = (index: number): number => Math.floor(index / CAPACITY) * (SPACING + 0.3);

/** The dice that are drawn lying on the floor before a roll. */
export const shownBeforeRoll = (count: number): number => Math.min(count, CAPACITY);

/** The part of the floor dice are kept out of by the overlay buttons: handy for tests. */
export const BAND_RANGE = { from: -BAND / 2, to: BAND / 2 } as const;
