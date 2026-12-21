import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Where the site is served from, always starting and ending with "/".
 *   local dev          -> "/"
 *   GitHub Pages build -> "/<repo-name>/" (set through the BASE_PATH env variable)
 */
const basePath = (() => {
  const raw = process.env.BASE_PATH ?? "/";
  const withLeading = raw.startsWith("/") ? raw : `/${raw}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
})();

/**
 * Owlbear expects root-absolute paths ("/index.html") in manifest.json. A bare
 * relative path ("index.html") makes it throw "Failed to construct 'URL'". Because
 * the root differs between local dev and GitHub Pages, the manifest is generated
 * from manifest.template.json instead of being a static file.
 */
function manifestPlugin(): Plugin {
  const render = () =>
    readFileSync(fileURLToPath(new URL("./manifest.template.json", import.meta.url)), "utf8").replaceAll(
      "__BASE__",
      basePath,
    );

  return {
    name: "owltracker-manifest",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] !== "/manifest.json") return next();
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(render());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.json", source: render() });
    },
  };
}

// Two HTML entry points:
//  - index.html      -> the popover UI (only alive while the player has it open)
//  - background.html -> always-on page loaded for every player (floating numbers, map bars,
//                       context menu registration; DM-side request handling in later phases)
//  - contextmenu.html -> panel embedded in the right-click menu of a token
//  - dice-overlay.html -> the small tray in a corner of the screen that replays everyone's rolls
export default defineConfig({
  // Relative asset URLs inside the built pages, so they work from any sub-path.
  base: "./",
  plugins: [react(), manifestPlugin()],
  server: {
    port: 5173,
    // Owlbear Rodeo fetches the extension cross-origin while developing.
    cors: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        background: fileURLToPath(new URL("./background.html", import.meta.url)),
        contextmenu: fileURLToPath(new URL("./contextmenu.html", import.meta.url)),
        diceOverlay: fileURLToPath(new URL("./dice-overlay.html", import.meta.url)),
      },
    },
  },
});
