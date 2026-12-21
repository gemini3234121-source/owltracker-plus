import { create } from "zustand";

export type ObrStatus = "connecting" | "ready" | "unavailable";
export type PlayerRole = "GM" | "PLAYER";

interface AppState {
  status: ObrStatus;
  role: PlayerRole | null;
  playerId: string | null;
  sceneReady: boolean;
  /** Is a DM in the room? Player edits are applied by the DM's client, so they need one. */
  gmOnline: boolean;
  /** Item IDs currently selected by this player. */
  selection: string[];

  setStatus: (status: ObrStatus) => void;
  setReady: (init: {
    role: PlayerRole;
    playerId: string;
    sceneReady: boolean;
    selection: string[];
    gmOnline: boolean;
  }) => void;
  setPlayer: (player: { role: PlayerRole; selection: string[] }) => void;
  setSceneReady: (sceneReady: boolean) => void;
  setGmOnline: (gmOnline: boolean) => void;
}

/**
 * UI state for the popover only. The popover and the background page are separate
 * iframes with separate JavaScript contexts, so they never share this store.
 * Anything both sides need goes through Owlbear (metadata or broadcast).
 */
export const useAppStore = create<AppState>()((set) => ({
  status: "connecting",
  role: null,
  playerId: null,
  sceneReady: false,
  gmOnline: false,
  selection: [],

  setStatus: (status) => set({ status }),
  setReady: ({ role, playerId, sceneReady, selection, gmOnline }) =>
    set({ status: "ready", role, playerId, sceneReady, selection, gmOnline }),
  setPlayer: ({ role, selection }) => set({ role, selection }),
  setSceneReady: (sceneReady) => set({ sceneReady }),
  setGmOnline: (gmOnline) => set({ gmOnline }),
}));
