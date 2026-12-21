import OBR from "@owlbear-rodeo/sdk";
import { CHANNELS } from "../constants";
import { setupContextMenu } from "../features/context-menu/contextMenu";
import { startDiceHandler } from "../features/dice/diceHandler";
import { clearFloatingText, spawnFloatingText } from "../features/floating-text/floatingText";
import { startMapBars } from "../features/map-bars/mapBars";
import { startOpHandler, startUserTracker } from "../features/resources/dmHandler";
import { isFloatingTextMessage } from "../obr/messages";
import { whenObrReady } from "../obr/ready";

/**
 * Always-on page. Owlbear loads it for every player in the room, even when the
 * popover is closed, so anything that must react to the whole table lives here.
 */
if (OBR.isAvailable) {
  void whenObrReady().then(() => {
    OBR.broadcast.onMessage(CHANNELS.floatingText, (event) => {
      if (!isFloatingTextMessage(event.data)) return;
      spawnFloatingText(event.data).catch((error) => {
        console.error("[OwlTracker+] could not show floating text", error);
      });
    });

    OBR.scene.onReadyChange((ready) => {
      if (!ready) clearFloatingText();
    });

    startMapBars();
    startOpHandler();
    startDiceHandler();
    startUserTracker();
    setupContextMenu().catch((error) => console.error("[OwlTracker+] context menu failed", error));
  });
}
