import { useEffect } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { CHANNELS, HISTORY_STORAGE_KEY } from "../../constants";
import { isFromGm } from "../../obr/identity";
import { useAppStore } from "../../store/appStore";
import { useDiceStore } from "../../store/diceStore";
import { parseRollMessage } from "./dice";
import { loadHistory, recordRoll } from "./history";
import { loadDice, subscribeDice } from "./storage";

/**
 * Keeps the dice store in sync while the popover is open: the settings (room metadata), the
 * history (this browser's storage) and rolls as they arrive. The background page records every
 * roll too, even with the popover closed; recording the same roll twice is harmless.
 */
export function useDiceSync(): void {
  const status = useAppStore((s) => s.status);

  useEffect(() => {
    if (status !== "ready") return;
    let disposed = false;
    const store = useDiceStore.getState();

    loadDice()
      .then((config) => !disposed && store.setConfig(config))
      .catch((error) => console.error("[OwlTracker+] could not load dice settings", error));
    store.setHistory(loadHistory());

    const onStorage = (event: StorageEvent) => {
      if (event.key === HISTORY_STORAGE_KEY || event.key === null) useDiceStore.getState().setHistory(loadHistory());
    };
    window.addEventListener("storage", onStorage);

    const unsubscribers = [
      subscribeDice((config) => useDiceStore.getState().setConfig(config)),
      OBR.broadcast.onMessage(CHANNELS.diceResult, (event) => {
        const message = parseRollMessage(event.data);
        if (!message) return;
        void isFromGm(event.connectionId).then((fromGm) => {
          if (!fromGm || disposed) return;
          useDiceStore.getState().setHistory(recordRoll(message));
          useDiceStore.getState().setLatest(message);
        });
      }),
    ];

    return () => {
      disposed = true;
      window.removeEventListener("storage", onStorage);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [status]);
}
