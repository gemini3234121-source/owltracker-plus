import { create } from "zustand";
import { EXT_ID } from "../constants";

/*
 * Favorites are personal: they live in this browser only (localStorage), so every player has
 * their own list and nothing is written to the room. Storage can be blocked or full, so every
 * access is guarded and a failure just means the choice lasts for this session.
 */
const KEY = `${EXT_ID}/favorites`;

interface Saved {
  ids: string[];
  /** false (default): favorites on top. true: the selected tokens come first. */
  belowSelected: boolean;
}

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    const ids = Array.isArray(raw?.ids) ? raw.ids.filter((id): id is string => typeof id === "string") : [];
    return { ids: [...new Set(ids)], belowSelected: raw?.belowSelected === true };
  } catch {
    return { ids: [], belowSelected: false };
  }
}

function save(next: Saved): Saved {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // keep it in memory only
  }
  return next;
}

interface FavoritesState extends Saved {
  toggle: (id: string) => void;
  setBelowSelected: (belowSelected: boolean) => void;
}

export const useFavoritesStore = create<FavoritesState>()((set) => ({
  ...load(),
  toggle: (id) =>
    set((s) => save({ ids: s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id], belowSelected: s.belowSelected })),
  setBelowSelected: (belowSelected) => set((s) => save({ ids: s.ids, belowSelected })),
}));
