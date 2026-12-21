import OBR from "@owlbear-rodeo/sdk";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DiceOverlay } from "../components/DiceOverlay";
import { decodeRoll } from "../features/dice/overlayLink";
import { whenObrReady } from "../obr/ready";
import "../styles.css";

if (OBR.isAvailable) {
  void whenObrReady().then(() => {
    const first = decodeRoll(new URLSearchParams(window.location.search).get("roll"));
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <DiceOverlay first={first} />
      </StrictMode>,
    );
  });
}
