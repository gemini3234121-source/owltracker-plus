import OBR from "@owlbear-rodeo/sdk";

/**
 * Who is behind a broadcast message. Owlbear tells every receiver the sender's connection id;
 * this maps it to a player. The message body is never used to decide who sent it.
 */
export async function playerByConnection(
  connectionId: string,
): Promise<{ id: string; name: string; role: "GM" | "PLAYER"; self: boolean } | null> {
  const own = await OBR.player.getConnectionId();
  if (connectionId === own) {
    return { id: OBR.player.id, name: await OBR.player.getName(), role: await OBR.player.getRole(), self: true };
  }
  const party = await OBR.party.getPlayers();
  const found = party.find((player) => player.connectionId === connectionId);
  return found ? { id: found.id, name: found.name, role: found.role, self: false } : null;
}

/** Was this message sent by a DM (possibly this very client)? */
export async function isFromGm(connectionId: string): Promise<boolean> {
  return (await playerByConnection(connectionId))?.role === "GM";
}
