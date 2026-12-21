import OBR from "@owlbear-rodeo/sdk";

/** Selects one token on the map (the same as clicking it). */
export function selectOnMap(tokenId: string): void {
  void OBR.player.select([tokenId]).catch(() => undefined);
}
