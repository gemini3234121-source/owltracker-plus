import { create } from "zustand";
import { defaultDice, type DiceConfig, type RollMessage } from "../features/dice/dice";

interface DiceState {
  config: DiceConfig;
  /** This browser's roll history, newest first. */
  history: RollMessage[];
  /** The roll that just arrived while the panel was open; only this one is animated. */
  latest: RollMessage | null;
  setConfig: (config: DiceConfig) => void;
  setHistory: (history: RollMessage[]) => void;
  setLatest: (latest: RollMessage | null) => void;
}

/** Popover copy of the dice settings and roll history. Owlbear (settings) and local storage (history) stay the source of truth. */
export const useDiceStore = create<DiceState>()((set) => ({
  config: defaultDice(),
  history: [],
  latest: null,
  setConfig: (config) => set({ config }),
  setHistory: (history) => set({ history }),
  setLatest: (latest) => set({ latest }),
}));
