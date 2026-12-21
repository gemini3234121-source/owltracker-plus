import { useEffect } from "react";
import { useAppStore } from "../../store/appStore";
import { useEnemiesStore } from "../../store/enemiesStore";
import { canSelectEnemies } from "./enemies";
import { enemyTokensOf, loadEnemies, loadEnemyTokens, subscribeEnemies } from "./storage";
import { subscribeItems } from "../resources/storage";

/**
 * Keeps the enemies store in sync: the enemies config (room metadata, for everyone) and, when
 * `withTokens` is set, the enemy tokens of the open scene. The DM gets all of them; a player only
 * the Current Enemies and only if the DM allowed them to select enemies. Nobody else gets any.
 */
export function useEnemiesSync(withTokens = false): void {
  const status = useAppStore((s) => s.status);
  const role = useAppStore((s) => s.role);
  const playerId = useAppStore((s) => s.playerId);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const config = useEnemiesStore((s) => s.config);
  const mayList = canSelectEnemies(config, role, playerId);
  const onlyCurrent = role !== "GM";

  useEffect(() => {
    if (status !== "ready") return;
    let disposed = false;
    loadEnemies()
      .then((loaded) => !disposed && useEnemiesStore.getState().setConfig(loaded))
      .catch((error) => console.error("[OwlTracker+] could not load enemies config", error));
    const unsubscribe = subscribeEnemies((next) => useEnemiesStore.getState().setConfig(next));
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [status]);

  useEffect(() => {
    const { setTokens } = useEnemiesStore.getState();
    if (!withTokens || status !== "ready" || !sceneReady || !mayList) {
      setTokens([]);
      return;
    }

    let disposed = false;
    let last = "";
    const publish = (tokens: ReturnType<typeof enemyTokensOf>) => {
      const shown = onlyCurrent ? tokens.filter((token) => token.inEncounter) : tokens;
      // onChange fires for every scene change (e.g. dragging a token): skip updates that change nothing.
      const snapshot = JSON.stringify(shown);
      if (disposed || snapshot === last) return;
      last = snapshot;
      setTokens(shown);
    };

    loadEnemyTokens()
      .then(publish)
      .catch((error) => console.error("[OwlTracker+] could not load enemy tokens", error));
    const unsubscribe = subscribeItems((items) => publish(enemyTokensOf(items)));
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [withTokens, status, sceneReady, mayList, onlyCurrent]);
}
