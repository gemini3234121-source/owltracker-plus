import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ContextMenuApp } from "./ContextMenuApp";
import "../styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ContextMenuApp />
  </StrictMode>,
);
