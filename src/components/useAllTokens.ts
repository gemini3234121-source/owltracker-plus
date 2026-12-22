import { useEffect, useState } from "react";
import OBR, { type Item } from "@owlbear-rodeo/sdk";
import { METADATA_KEYS } from "../constants";
import { subscribeItems, toTokenView } from "../features/resources/storage";
import type { TokenView } from "../features/resources/types";
import { useAppStore } from "../store/appStore";

/** Every registered token in the scene, kept up to date while `enabled`. Players never get hidden tokens. */
export function useAllTokens(enabled: boolean): TokenView[] {
  const role = useAppStore((s) => s.role);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const [tokens, setTokens] = useState<TokenView[]>([]);

  useEffect(() => {
    setTokens([]);
    if (!enabled || !sceneReady) return;

    let disposed = false;
    let changed = false;
    let last = "";
    const apply = (items: Item[]) => {
      if (disposed) return;
      const views = items
        .filter((item) => Object.hasOwn(item.metadata, METADATA_KEYS.token) && (role === "GM" || item.visible))
        .map(toTokenView);
      // onChange also fires while anything is dragged, so skip updates that change nothing.
      const snapshot = JSON.stringify(views);
      if (snapshot === last) return;
      last = snapshot;
      setTokens(views);
    };

    const unsubscribe = subscribeItems((items) => {
      changed = true;
      apply(items);
    });
    OBR.scene.items
      .getItems()
      .then((items) => {
        if (!changed) apply(items); // a change that arrived first is newer than this read
      })
      .catch((error) => console.error("[OwlTracker+] could not load tokens", error));

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [enabled, sceneReady, role]);

  return tokens;
}
