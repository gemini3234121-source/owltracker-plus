import { useEffect } from "react";
import { METADATA_KEYS } from "../../constants";
import { useAppStore } from "../../store/appStore";
import { useUsersStore } from "../../store/usersStore";
import {
  loadLivePlayers,
  loadRegisteredTokenViews,
  loadUsers,
  subscribeItems,
  subscribeLivePlayers,
  subscribeUsers,
  toTokenView,
} from "./storage";

/**
 * Keeps the users store in sync: the users list (room metadata), the players online now and,
 * for the DM's player list, every registered token in the open scene.
 */
export function useUsersSync(withTokens = false): void {
  const status = useAppStore((s) => s.status);
  const role = useAppStore((s) => s.role);
  const sceneReady = useAppStore((s) => s.sceneReady);

  useEffect(() => {
    if (status !== "ready") return;
    let disposed = false;
    const { setUsers, setLive } = useUsersStore.getState();

    loadUsers()
      .then((users) => !disposed && setUsers(users))
      .catch((error) => console.error("[OwlTracker+] could not load users", error));
    loadLivePlayers()
      .then((live) => !disposed && setLive(live))
      .catch((error) => console.error("[OwlTracker+] could not load players", error));

    const unsubscribers = [subscribeUsers(setUsers), subscribeLivePlayers(setLive)];
    return () => {
      disposed = true;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [status]);

  useEffect(() => {
    const { setRegistered } = useUsersStore.getState();
    if (!withTokens || status !== "ready" || role !== "GM" || !sceneReady) {
      setRegistered([]);
      return;
    }

    let disposed = false;
    let last = "";
    const publish = (views: ReturnType<typeof toTokenView>[]) => {
      // onChange fires for every scene change (e.g. dragging a token): skip updates that change nothing.
      const snapshot = JSON.stringify(views);
      if (disposed || snapshot === last) return;
      last = snapshot;
      setRegistered(views);
    };

    loadRegisteredTokenViews()
      .then(publish)
      .catch((error) => console.error("[OwlTracker+] could not load tokens", error));
    const unsubscribe = subscribeItems((items) =>
      publish(items.filter((item) => Object.hasOwn(item.metadata, METADATA_KEYS.token)).map(toTokenView).filter((v) => v.data !== null)),
    );

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [withTokens, status, role, sceneReady]);
}
