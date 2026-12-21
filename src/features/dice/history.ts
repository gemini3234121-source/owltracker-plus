import { HISTORY_STORAGE_KEY } from "../../constants";
import { MAX_HISTORY, parseRollMessage, type RollMessage } from "./dice";

/** Newest first, no repeated ids, capped. A roll seen twice (by the popover and the background page) is kept once. */
export function addToHistory(history: readonly RollMessage[], entry: RollMessage, cap = MAX_HISTORY): RollMessage[] {
  if (history.some((e) => e.id === entry.id)) return [...history];
  return [entry, ...history].slice(0, cap);
}

/** Repairs what was stored: anything that is not a valid roll is dropped. */
export function parseHistory(raw: unknown, cap = MAX_HISTORY): RollMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: RollMessage[] = [];
  for (const item of raw) {
    const entry = parseRollMessage(item);
    if (entry && !out.some((e) => e.id === entry.id)) out.push(entry);
    if (out.length >= cap) break;
  }
  return out;
}

/*
 * The history lives in this browser only (localStorage), because room metadata is shared by every
 * extension in the room and limited to 16 kB, and anything stored there is readable by every player.
 * The popover and the background page share it (same origin). Storage can be unavailable or full,
 * so every access is guarded and a failure just means no history.
 */

export function loadHistory(): RollMessage[] {
  try {
    const text = localStorage.getItem(HISTORY_STORAGE_KEY);
    return text ? parseHistory(JSON.parse(text)) : [];
  } catch {
    return [];
  }
}

/** Adds one roll to the stored history and returns the result. */
export function recordRoll(entry: RollMessage): RollMessage[] {
  const next = addToHistory(loadHistory(), entry);
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage full or blocked: the roll still shows this session
  }
  return next;
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // nothing to clear
  }
}
