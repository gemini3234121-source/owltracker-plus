import { useEffect } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { useAppStore } from "../store/appStore";
import { whenObrReady } from "./ready";

/** Connects the popover to Owlbear and keeps the store in sync with it. */
export function useObrBootstrap(): void {
  useEffect(() => {
    const store = useAppStore.getState();

    if (!OBR.isAvailable) {
      store.setStatus("unavailable");
      return;
    }

    let disposed = false;
    const unsubscribers: Array<() => void> = [];

    void whenObrReady().then(async () => {
      const [role, sceneReady, selection, others] = await Promise.all([
        OBR.player.getRole(),
        OBR.scene.isReady(),
        OBR.player.getSelection(),
        OBR.party.getPlayers(),
      ]);
      if (disposed) return;

      store.setReady({
        role,
        playerId: OBR.player.id,
        sceneReady,
        selection: selection ?? [],
        gmOnline: role === "GM" || others.some((p) => p.role === "GM"),
      });

      unsubscribers.push(
        OBR.player.onChange((player) => {
          store.setPlayer({ role: player.role, selection: player.selection ?? [] });
        }),
        OBR.scene.onReadyChange((ready) => store.setSceneReady(ready)),
        OBR.party.onChange((players) =>
          store.setGmOnline(useAppStore.getState().role === "GM" || players.some((p) => p.role === "GM")),
        ),
      );
    });

    return () => {
      disposed = true;
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, []);
}
