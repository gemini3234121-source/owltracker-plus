import OBR, { Command, buildPath, buildShape, buildText, isImage, type Item, type PathCommand } from "@owlbear-rodeo/sdk";
import { METADATA_KEYS } from "../../constants";
import { defaultConfig, parseTokenResources } from "../resources/logic";
import { canViewToken, visibleResources, type Role } from "../resources/permissions";
import { loadConfig, subscribeConfig } from "../resources/storage";
import type { ResourceConfig, TokenResource } from "../resources/types";
import { layoutBars, type Primitive } from "./layout";
import { checkSteps, pillSteps, roundedRectSteps, type PathStep } from "./pill";
import { makeZSequence } from "./zorder";

/**
 * Owlbear's docs do not say whether a CIRCLE shape's position is its centre or its
 * top-left corner. If the round badges look shifted down and to the right, flip this.
 */
const CIRCLE_POSITION_IS_CENTER = true;

const nextZ = makeZSequence();

interface Overlay {
  /** Everything that affects how the overlay looks. When it changes the overlay is redrawn. */
  signature: string;
  ids: string[];
}

/**
 * Every overlay shape is ATTACHED to its token (`attachedTo`). Owlbear moves attached items
 * together with their parent while it is being dragged, so the bars follow the token live
 * instead of waiting until the mouse is released. When the drag ends the items-change event
 * fires and the bars are re-laid-out from the token's final bounds as before.
 *
 * Draws the status bars on the map. Runs on EVERY client (in the background page) and
 * draws LOCAL items, so each player only sees what their own role allows and nothing is
 * saved into the scene.
 */
export function startMapBars(): () => void {
  const overlays = new Map<string, Overlay>();
  let config: ResourceConfig = defaultConfig();
  let role: Role | null = null;
  let sceneReady = false;
  let latestItems: Item[] = [];
  let running = false;
  let dirty = false;
  let disposed = false;

  function schedule(): void {
    if (disposed) return;
    if (running) {
      dirty = true;
      return;
    }
    void loop();
  }

  async function loop(): Promise<void> {
    running = true;
    try {
      do {
        dirty = false;
        await reconcile();
      } while (dirty && !disposed);
    } catch (error) {
      console.error("[OwlTracker+] map bars update failed", error);
    } finally {
      running = false;
    }
  }

  async function removeAll(): Promise<void> {
    const ids = [...overlays.values()].flatMap((overlay) => overlay.ids);
    overlays.clear();
    if (ids.length > 0) await OBR.scene.local.deleteItems(ids).catch(() => undefined);
  }

  async function reconcile(): Promise<void> {
    if (!sceneReady || !config.showMapBars || role === null) {
      await removeAll();
      return;
    }

    const dpi = await OBR.scene.grid.getDpi();
    const wanted = new Map<string, { item: Item; entries: TokenResource[]; signature: string }>();

    for (const item of latestItems) {
      const data = parseTokenResources(item.metadata[METADATA_KEYS.token]);
      if (!data || !canViewToken(role, data)) continue;
      if (!item.visible && role !== "GM") continue; // hidden tokens stay hidden for players

      // Values the user hid with the eye button are left off the map (they stay in the token's panel).
      const entries = visibleResources(role, data).filter((r) => !r.hiddenOnMap);
      if (entries.length === 0) continue;

      wanted.set(item.id, { item, entries, signature: signatureOf(item, dpi, entries) });
    }

    const staleIds: string[] = [];
    for (const [tokenId, overlay] of overlays) {
      if (!wanted.has(tokenId)) {
        staleIds.push(...overlay.ids);
        overlays.delete(tokenId);
      }
    }

    const changed = [...wanted.entries()].filter(([tokenId, w]) => overlays.get(tokenId)?.signature !== w.signature);
    const additions: Item[] = [];
    for (const [tokenId, w] of changed) {
      const bounds = await OBR.scene.items.getItemBounds([tokenId]);
      const items = layoutBars(bounds, dpi, w.entries).map((primitive) => toItem(primitive, nextZ(), tokenId));
      const previous = overlays.get(tokenId);
      if (previous) staleIds.push(...previous.ids);
      overlays.set(tokenId, { signature: w.signature, ids: items.map((i) => i.id) });
      additions.push(...items);
    }

    // Add first, then delete the old ones, so the bars never flicker off for a moment.
    if (additions.length > 0) await OBR.scene.local.addItems(additions);
    if (staleIds.length > 0) await OBR.scene.local.deleteItems(staleIds);
  }

  // ---- wiring
  const unsubscribers: Array<() => void> = [];

  void (async () => {
    role = await OBR.player.getRole();
    config = await loadConfig();
    sceneReady = await OBR.scene.isReady();
    if (sceneReady) latestItems = await OBR.scene.items.getItems();
    schedule();

    unsubscribers.push(
      subscribeConfig((next) => {
        config = next;
        schedule();
      }),
      OBR.scene.items.onChange((items) => {
        latestItems = items;
        schedule();
      }),
      OBR.scene.grid.onChange(() => schedule()),
      OBR.scene.onReadyChange(async (ready) => {
        sceneReady = ready;
        if (ready) latestItems = await OBR.scene.items.getItems();
        else {
          latestItems = [];
          void removeAll(); // best effort: the scene is usually gone together with its local items
        }
        schedule();
      }),
    );
  })().catch((error) => console.error("[OwlTracker+] map bars could not start", error));

  return () => {
    disposed = true;
    unsubscribers.forEach((unsubscribe) => unsubscribe());
  };
}

function signatureOf(item: Item, dpi: number, entries: readonly TokenResource[]): string {
  return JSON.stringify([
    dpi,
    item.position.x,
    item.position.y,
    item.rotation,
    item.scale.x,
    item.scale.y,
    isImage(item) ? [item.image.width, item.image.height, item.grid.dpi, item.grid.offset.x, item.grid.offset.y] : null,
    entries.map((r) => [r.id, r.type, r.color, r.current, r.max]),
  ]);
}

function toCommand(step: PathStep): PathCommand {
  switch (step[0]) {
    case "M":
      return [Command.MOVE, step[1], step[2]];
    case "L":
      return [Command.LINE, step[1], step[2]];
    case "C":
      return [Command.CUBIC, step[1], step[2], step[3], step[4], step[5], step[6]];
    case "Z":
      return [Command.CLOSE];
  }
}

function toItem(primitive: Primitive, z: number, tokenId: string): Item {
  switch (primitive.kind) {
    case "pill":
      return buildPath()
        .name("owltracker-bar")
        .commands(pillSteps(primitive.width, primitive.height).map(toCommand))
        .position({ x: primitive.x, y: primitive.y })
        .fillColor(primitive.color)
        .fillOpacity(primitive.opacity)
        .strokeColor(primitive.ring?.color ?? primitive.color)
        .strokeWidth(primitive.ring?.width ?? 0)
        .strokeOpacity(primitive.ring ? 1 : 0)
        .layer("ATTACHMENT")
        .zIndex(z)
        .disableAutoZIndex(true)
        .attachedTo(tokenId)
        .locked(true)
        .disableHit(true)
        .build();

    case "box":
      return buildPath()
        .name("owltracker-checkbox")
        .commands(roundedRectSteps(primitive.size, primitive.size, primitive.size * 0.28).map(toCommand))
        .position({ x: primitive.x, y: primitive.y })
        .fillColor(primitive.color)
        .fillOpacity(primitive.opacity)
        .strokeColor(primitive.ring?.color ?? primitive.color)
        .strokeWidth(primitive.ring?.width ?? 0)
        .strokeOpacity(primitive.ring ? 1 : 0)
        .layer("ATTACHMENT")
        .zIndex(z)
        .disableAutoZIndex(true)
        .attachedTo(tokenId)
        .locked(true)
        .disableHit(true)
        .build();

    case "check":
      return buildPath()
        .name("owltracker-check")
        .commands(checkSteps(primitive.size).map(toCommand))
        .position({ x: primitive.x, y: primitive.y })
        .fillOpacity(0)
        .strokeColor(primitive.color)
        .strokeWidth(primitive.size * 0.13)
        .strokeOpacity(1)
        .layer("ATTACHMENT")
        .zIndex(z)
        .disableAutoZIndex(true)
        .attachedTo(tokenId)
        .locked(true)
        .disableHit(true)
        .build();

    case "circle": {
      const offset = CIRCLE_POSITION_IS_CENTER ? primitive.diameter / 2 : 0;
      return buildShape()
        .name("owltracker-badge")
        .shapeType("CIRCLE")
        .width(primitive.diameter)
        .height(primitive.diameter)
        .position({ x: primitive.x + offset, y: primitive.y + offset })
        .fillColor(primitive.color)
        .fillOpacity(primitive.opacity)
        .strokeColor(primitive.ring?.color ?? primitive.color)
        .strokeWidth(primitive.ring?.width ?? 0)
        .strokeOpacity(primitive.ring ? 1 : 0)
        .layer("ATTACHMENT")
        .zIndex(z)
        .disableAutoZIndex(true)
        .attachedTo(tokenId)
        .locked(true)
        .disableHit(true)
        .build();
    }

    case "text":
      return buildText()
        .name("owltracker-text")
        .textType("PLAIN")
        .plainText(primitive.text)
        .width(primitive.width)
        .height(primitive.height)
        .position({ x: primitive.x, y: primitive.y })
        .fontSize(primitive.fontSize)
        .fontWeight(700)
        .textAlign("CENTER")
        .textAlignVertical("MIDDLE")
        .padding(0)
        .fillColor("#ffffff")
        .fillOpacity(1)
        .strokeColor("#0d0f16")
        .strokeOpacity(1)
        .strokeWidth(Math.max(0.5, primitive.fontSize * 0.1))
        .layer("TEXT")
        .zIndex(z)
        .disableAutoZIndex(true)
        .attachedTo(tokenId)
        .locked(true)
        .disableHit(true)
        .build();
  }
}
