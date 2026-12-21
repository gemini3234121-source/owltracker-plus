import OBR from "@owlbear-rodeo/sdk";
import { CHANNELS } from "../../constants";
import { isFromGm, playerByConnection } from "../../obr/identity";
import { isLeadGm } from "../resources/dmHandler";
import { parseRollMessage, parseRollRequest, type RollMessage, type RollRequest } from "./dice";
import { recordRoll } from "./history";
import { overlayClosed, showOverlay } from "./overlay";
import { loadDice, rollAndPublish } from "./storage";

const MAX_REMEMBERED = 500;
/** One player cannot flood the table: requests closer together than this are ignored. */
const MIN_GAP_MS = 250;

/** The line shown to everyone who did not roll. The roller already sees the result in the dice panel. */
function toastText(message: RollMessage): string {
  if (message.view === "masked") return `${message.by.name} ทอยเต๋า (DM เห็นผล)`;
  return `${message.by.name}: ${message.expression} = ${message.total}`;
}

/**
 * Runs in every client's background page.
 *  - on the lead DM's client: turns players' roll requests into rolls
 *  - on every client: accepts roll results (only from a DM), keeps them in the local history,
 *    and shows a short notice for rolls by other people
 */
export function startDiceHandler(): () => void {
  const seen = new Set<string>();
  const lastRequestAt = new Map<string, number>();
  let queue: Promise<void> = Promise.resolve();

  const firstTime = (opId: string): boolean => {
    if (seen.has(opId)) return false;
    if (seen.size >= MAX_REMEMBERED) seen.clear();
    seen.add(opId);
    return true;
  };

  async function handleRequest(request: RollRequest, connectionId: string): Promise<void> {
    if (!(await isLeadGm()) || !firstTime(request.opId)) return;
    const sender = await playerByConnection(connectionId);
    // Only players ask; a DM rolls from their own panel. Identity comes from the connection, not the message.
    if (!sender || sender.self || sender.role !== "PLAYER") return;

    const now = Date.now();
    if (now - (lastRequestAt.get(sender.id) ?? 0) < MIN_GAP_MS) return;
    lastRequestAt.set(sender.id, now);

    const failure = await rollAndPublish(request.expression, request.visibility, { id: sender.id, name: sender.name, role: "PLAYER" }, await loadDice());
    if (failure) console.warn(`[OwlTracker+] refused a roll from ${sender.name}: ${failure}`);
  }

  async function handleResult(message: RollMessage, connectionId: string): Promise<void> {
    // A player can send anything on this channel; only results sent by a DM count.
    if (!(await isFromGm(connectionId))) return;
    recordRoll(message);
    if (message.by.id !== OBR.player.id) await OBR.notification.show(toastText(message), "DEFAULT");
    // every screen replays the roll in a corner (unless the dice tab is already showing it)
    showOverlay(message).catch((error) => console.warn("[OwlTracker+] could not open the roll display", error));
  }

  const enqueue = (job: () => Promise<void>) => {
    queue = queue.then(job).catch((error) => console.error("[OwlTracker+] dice handling failed", error));
  };

  const unsubscribers = [
    OBR.broadcast.onMessage(CHANNELS.diceRequest, (event) => {
      const request = parseRollRequest(event.data);
      if (request) enqueue(() => handleRequest(request, event.connectionId));
    }),
    OBR.broadcast.onMessage(CHANNELS.overlayClosed, () => overlayClosed()),
    OBR.broadcast.onMessage(CHANNELS.diceResult, (event) => {
      const message = parseRollMessage(event.data);
      if (message) enqueue(() => handleResult(message, event.connectionId));
    }),
  ];
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}
