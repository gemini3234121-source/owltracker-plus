import OBR from "@owlbear-rodeo/sdk";
import { CHANNELS } from "../../constants";
import type { OpFailure, TokenOp } from "./logic";
import { applyTokenOp, applyUserOpNow, loadOpEnv } from "./storage";
import type { UserFailure, UserOp } from "./users";

/**
 * What every editing control calls.
 *  - the DM's client applies the change itself
 *  - a player's client sends a request; the DM's client checks it against the sender's
 *    real Owlbear identity and applies it (see dmHandler.ts)
 * Returns a refusal reason when it is known immediately (DM only), otherwise null.
 */
export async function dispatchOp(tokenId: string, op: TokenOp): Promise<OpFailure | null> {
  const role = await OBR.player.getRole();
  if (role === "GM") return applyTokenOp(tokenId, op, { role: "GM" }, await loadOpEnv());
  await OBR.broadcast.sendMessage(CHANNELS.tokenOp, { opId: crypto.randomUUID(), tokenId, op }, { destination: "REMOTE" });
  return null;
}

/** Same idea for user operations. Players may only send "set my active token"; the DM handles the rest directly. */
export async function dispatchUserOp(op: UserOp): Promise<UserFailure | null> {
  const role = await OBR.player.getRole();
  if (role === "GM") return applyUserOpNow(op, { role: "GM" });
  await OBR.broadcast.sendMessage(CHANNELS.userOp, { opId: crypto.randomUUID(), op }, { destination: "REMOTE" });
  return null;
}
