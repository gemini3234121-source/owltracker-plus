import { create } from "zustand";
import { defaultConfig } from "../features/resources/logic";
import type { ResourceConfig, TokenView } from "../features/resources/types";

interface ResourceState {
  config: ResourceConfig;
  /** The tokens the current player has selected, with their resource data. */
  tokens: TokenView[];
  setConfig: (config: ResourceConfig) => void;
  setTokens: (tokens: TokenView[]) => void;
}

/** Popover-only copy of what is stored in Owlbear metadata. Owlbear stays the source of truth. */
export const useResourceStore = create<ResourceState>()((set) => ({
  config: defaultConfig(),
  tokens: [],
  setConfig: (config) => set({ config }),
  setTokens: (tokens) => set({ tokens }),
}));
