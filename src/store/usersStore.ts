import { create } from "zustand";
import { defaultUsers, type NamedUser, type UsersConfig } from "../features/resources/users";
import type { TokenView } from "../features/resources/types";

interface UsersState {
  users: UsersConfig;
  /** Real players in the room right now. */
  live: NamedUser[];
  /** DM only: every registered token in the open scene (for the player list). */
  registered: TokenView[];
  setUsers: (users: UsersConfig) => void;
  setLive: (live: NamedUser[]) => void;
  setRegistered: (registered: TokenView[]) => void;
}

/** Popover/menu copy of the users list. Owlbear's room metadata stays the source of truth. */
export const useUsersStore = create<UsersState>()((set) => ({
  users: defaultUsers(),
  live: [],
  registered: [],
  setUsers: (users) => set({ users }),
  setLive: (live) => set({ live }),
  setRegistered: (registered) => set({ registered }),
}));
