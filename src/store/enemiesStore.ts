import { create } from "zustand";
import { defaultEnemies, type EnemiesConfig, type EnemyToken } from "../features/enemies/enemies";

interface EnemiesState {
  config: EnemiesConfig;
  /**
   * The DM: every token classified as an enemy in the open scene.
   * A player the DM allowed to select enemies: only the Current Enemies. Anyone else: nothing.
   */
  tokens: EnemyToken[];
  setConfig: (config: EnemiesConfig) => void;
  setTokens: (tokens: EnemyToken[]) => void;
}

/** Popover/menu copy of the enemies config and the enemy tokens. Owlbear stays the source of truth. */
export const useEnemiesStore = create<EnemiesState>()((set) => ({
  config: defaultEnemies(),
  tokens: [],
  setConfig: (config) => set({ config }),
  setTokens: (tokens) => set({ tokens }),
}));
