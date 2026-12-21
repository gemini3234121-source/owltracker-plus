import OBR from "@owlbear-rodeo/sdk";
import { EXT_ID } from "../../constants";

/**
 * Height of the panel embedded in the menu, in pixels. Owlbear fixes it when the menu item
 * is created. Kept short so the menu still fits on the screen; the longest views (create your
 * own, edit) just fit, anything longer scrolls inside the panel.
 */
const EMBED_HEIGHT = 240;

/**
 * Adds an "OwlTracker+" entry to the right-click menu of tokens. It behaves like Owlbear's
 * own "Light Settings": a ">" arrow, and the panel appears beside the menu (or expands
 * under the entry when clicked). Where and when the panel appears is decided by Owlbear.
 * Paths are built from this page's own location so they stay correct when the site is
 * served from a sub-path (GitHub Pages: /<repo>/...).
 */
export async function setupContextMenu(): Promise<void> {
  const path = (file: string) => new URL(file, window.location.href).pathname;
  const icon = path("menu-icon.svg");
  const isImage = { key: "type", value: "IMAGE" } as const;

  await OBR.contextMenu.create({
    id: `${EXT_ID}/context-menu`,
    icons: [
      {
        icon,
        label: "OwlTracker+",
        // The DM can open it on any token.
        filter: { roles: ["GM"], every: [isImage] },
      },
      {
        icon,
        label: "OwlTracker+",
        // Players: on character tokens, to register their own or to edit it.
        filter: { roles: ["PLAYER"], every: [isImage, { key: "layer", value: "CHARACTER" }] },
      },
    ],
    embed: { url: path("contextmenu.html"), height: EMBED_HEIGHT },
  });
}
