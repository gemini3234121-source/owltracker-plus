import OBR, { type Item } from "@owlbear-rodeo/sdk";
import { CHANNELS, METADATA_KEYS } from "../../constants";
import { parseTokenOp, parseTokenResources, type TokenOp } from "./logic";
import { applyTokenOp, applyUserOpNow, loadLivePlayers, loadOpEnv } from "./storage";
import { parsePlayerUserOp, type UserOp } from "./users";

const MAX_REMEMBERED = 500;
const idOk = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64;

interface TokenOpMessage {
  opId: string;
  tokenId: string;
  op: TokenOp;
}
interface UserOpMessage {
  opId: string;
  op: Extract<UserOp, { kind: "setActive" }>;
}

function parseTokenOpMessage(raw: unknown): TokenOpMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!idOk(r.opId) || !idOk(r.tokenId)) return null;
  const op = parseTokenOp(r.op);
  return op ? { opId: r.opId, tokenId: r.tokenId, op } : null;
}

function parseUserOpMessage(raw: unknown): UserOpMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!idOk(r.opId)) return null;
  const op = parsePlayerUserOp(r.op);
  return op ? { opId: r.opId, op } : null;
}

/**
 * Is this client the DM that should act on players' requests? With several DMs in the
 * room only one of them (lowest id) does, so a request is never applied twice.
 */
export async function isLeadGm(): Promise<boolean> {
  if ((await OBR.player.getRole()) !== "GM") return false;
  const party = await OBR.party.getPlayers();
  const gmIds = new Set([OBR.player.id, ...party.filter((p) => p.role === "GM").map((p) => p.id)]);
  return [...gmIds].sort()[0] === OBR.player.id;
}

/**
 * Runs in every client's background page but only does anything on the lead DM's.
 * It turns requests from players into real changes:
 *  - who sent it comes from Owlbear's own connection id, never from the message body
 *  - the same request id is applied only once
 *  - requests are applied one at a time, in the order they arrive
 */
export function startOpHandler(): () => void {
  const seen = new Set<string>();
  let queue: Promise<void> = Promise.resolve();

  const firstTime = (opId: string): boolean => {
    if (seen.has(opId)) return false;
    if (seen.size >= MAX_REMEMBERED) seen.clear();
    seen.add(opId);
    return true;
  };

  /** The Owlbear player behind a connection, or null when it is not a player. */
  async function senderOf(connectionId: string): Promise<{ id: string; name: string } | null> {
    const party = await OBR.party.getPlayers();
    const sender = party.find((player) => player.connectionId === connectionId);
    return sender && sender.role === "PLAYER" ? { id: sender.id, name: sender.name } : null;
  }

  async function handleTokenOp(message: TokenOpMessage, connectionId: string): Promise<void> {
    if (!(await isLeadGm()) || !firstTime(message.opId)) return;
    const sender = await senderOf(connectionId);
    if (!sender || !(await OBR.scene.isReady())) return;
    const failure = await applyTokenOp(message.tokenId, message.op, { role: "PLAYER", id: sender.id }, await loadOpEnv());
    if (failure) console.warn(`[OwlTracker+] refused ${message.op.kind} from ${sender.name}: ${failure}`);
  }

  async function handleUserOp(message: UserOpMessage, connectionId: string): Promise<void> {
    if (!(await isLeadGm()) || !firstTime(message.opId)) return;
    const sender = await senderOf(connectionId);
    if (!sender || !(await OBR.scene.isReady())) return;
    const failure = await applyUserOpNow(message.op, { role: "PLAYER", id: sender.id });
    if (failure) console.warn(`[OwlTracker+] refused ${message.op.kind} from ${sender.name}: ${failure}`);
  }

  const enqueue = (job: () => Promise<void>) => {
    queue = queue.then(job).catch((error) => console.error("[OwlTracker+] could not apply a player request", error));
  };

  const unsubscribers = [
    OBR.broadcast.onMessage(CHANNELS.tokenOp, (event) => {
      const message = parseTokenOpMessage(event.data);
      if (message) enqueue(() => handleTokenOp(message, event.connectionId));
    }),
    OBR.broadcast.onMessage(CHANNELS.userOp, (event) => {
      const message = parseUserOpMessage(event.data);
      if (message) enqueue(() => handleUserOp(message, event.connectionId));
    }),
  ];
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

const TRACK_DELAY_MS = 500;

/**
 * Housekeeping that only the lead DM does:
 *  - remembers the names of the real players it has seen, so an offline player is still shown by name
 *  - forgets an active token when its token is deleted, unregistered or linked to somebody else
 *    (a token that is merely not in the open scene is left alone, because it may be in another scene)
 */
export function startUserTracker(): () => void {
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let previous = new Set<string>(); // registered tokens of the last snapshot of THIS scene
  let latest: Item[] = [];

  async function rememberPlayers(): Promise<void> {
    if (!(await isLeadGm())) return;
    const players = await loadLivePlayers();
    if (players.length > 0) await applyUserOpNow({ kind: "rememberPlayers", players }, { role: "GM" });
  }

  async function pruneActive(): Promise<void> {
    if (!(await isLeadGm()) || !(await OBR.scene.isReady())) return;
    const bound: { tokenId: string; userId: string | null }[] = [];
    for (const item of latest) {
      const data = parseTokenResources(item.metadata[METADATA_KEYS.token]);
      if (data) bound.push({ tokenId: item.id, userId: data.userId });
    }
    const current = new Set(bound.map((b) => b.tokenId));
    const removedTokenIds = [...previous].filter((id) => !current.has(id));
    previous = current;
    await applyUserOpNow({ kind: "pruneActive", removedTokenIds, bound }, { role: "GM" });
  }

  const schedule = (items: Item[]) => {
    latest = items;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!disposed) void pruneActive().catch((error) => console.error("[OwlTracker+] tidy-up failed", error));
    }, TRACK_DELAY_MS);
  };

  const unsubscribers: Array<() => void> = [];
  void (async () => {
    await rememberPlayers().catch((error) => console.error("[OwlTracker+] could not remember players", error));
    unsubscribers.push(
      OBR.party.onChange(() => void rememberPlayers().catch((error) => console.error("[OwlTracker+] could not remember players", error))),
      OBR.scene.items.onChange(schedule),
      OBR.scene.onReadyChange(async (ready) => {
        previous = new Set(); // a different scene: nothing in it counts as "deleted"
        if (ready) schedule(await OBR.scene.items.getItems());
      }),
    );
    if (await OBR.scene.isReady()) {
      latest = await OBR.scene.items.getItems();
      previous = new Set(latest.filter((i) => parseTokenResources(i.metadata[METADATA_KEYS.token])).map((i) => i.id));
    }
  })();

  return () => {
    disposed = true;
    if (timer !== null) clearTimeout(timer);
    unsubscribers.forEach((unsubscribe) => unsubscribe());
  };
}
