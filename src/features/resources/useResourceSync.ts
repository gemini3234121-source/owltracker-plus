import { useEffect } from "react";
import { useAppStore } from "../../store/appStore";
import { useResourceStore } from "../../store/resourceStore";
import { loadConfig, loadTokenViews, subscribeConfig, subscribeItems, toTokenView } from "./storage";

/** Keeps the resource store in sync with room metadata and the selected tokens. */
export function useResourceSync(): void {
  const status = useAppStore((s) => s.status);
  const sceneReady = useAppStore((s) => s.sceneReady);
  const selection = useAppStore((s) => s.selection);
  // Players' onChange fires for many reasons; only re-subscribe when the selection really changes.
  const selectionKey = selection.join(",");

  useEffect(() => {
    if (status !== "ready") return;
    let disposed = false;
    loadConfig()
      .then((config) => {
        if (!disposed) useResourceStore.getState().setConfig(config);
      })
      .catch((error) => console.error("[OwlTracker+] could not load config", error));
    const unsubscribe = subscribeConfig((config) => useResourceStore.getState().setConfig(config));
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [status]);

  useEffect(() => {
    const { setTokens } = useResourceStore.getState();
    if (status !== "ready" || !sceneReady || selectionKey === "") {
      setTokens([]);
      return;
    }

    let disposed = false;
    const ids = selectionKey.split(",");
    const idSet = new Set(ids);

    loadTokenViews(ids)
      .then((views) => {
        if (!disposed) setTokens(views);
      })
      .catch((error) => console.error("[OwlTracker+] could not load tokens", error));

    // onChange fires for every scene change (e.g. while dragging a token), so skip no-op updates.
    let last = "";
    const unsubscribe = subscribeItems((items) => {
      if (disposed) return;
      const views = items.filter((item) => idSet.has(item.id)).map(toTokenView);
      const snapshot = JSON.stringify(views);
      if (snapshot === last) return;
      last = snapshot;
      setTokens(views);
    });

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [status, sceneReady, selectionKey]);
}
