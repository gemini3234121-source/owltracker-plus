/**
 * Hands out increasing z-index values. Owlbear draws items on the same layer in z-index
 * order; if two items get the same value (items added in one batch) their order is
 * arbitrary, and a dark track could end up drawn over its own colored fill.
 * Every shape gets its own value, so the order inside a bar is always the order we built it.
 * Starting from the clock keeps new bars above items that were auto-numbered earlier.
 */
export function makeZSequence(now: () => number = Date.now): () => number {
  let last = 0;
  return () => {
    last = Math.max(last + 1, now());
    return last;
  };
}
