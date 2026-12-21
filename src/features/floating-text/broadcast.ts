import OBR from "@owlbear-rodeo/sdk";
import { CHANNELS } from "../../constants";
import type { FloatingTextMessage } from "../../obr/messages";

/**
 * Ask every client in the room (including this one) to show a floating number.
 * "ALL" is needed so the sender also sees it; the default "REMOTE" skips the sender.
 */
export async function broadcastFloatingText(message: FloatingTextMessage): Promise<void> {
  await OBR.broadcast.sendMessage(CHANNELS.floatingText, message, { destination: "ALL" });
}
