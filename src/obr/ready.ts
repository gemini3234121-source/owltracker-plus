import OBR from "@owlbear-rodeo/sdk";

/** Resolves once the Owlbear SDK has finished its handshake with the host page. */
export function whenObrReady(): Promise<void> {
  return new Promise((resolve) => {
    if (OBR.isReady) {
      resolve();
    } else {
      OBR.onReady(() => resolve());
    }
  });
}
