import OBR, { buildLabel, isLabel } from "@owlbear-rodeo/sdk";
import type { FloatingTextKind, FloatingTextMessage } from "../../obr/messages";

/** Total lifetime of one floating number. */
const DURATION_MS = 1800;
/** Share of the lifetime the number stays fully opaque before it starts to fade. */
const HOLD_FRACTION = 0.4;
/**
 * Animation step. A timer is used instead of requestAnimationFrame because this code
 * runs in the hidden background iframe, where frame callbacks may not fire.
 */
const TICK_MS = 40;
/** How far the number rises, in grid cells. */
const RISE_CELLS = 1;
/** Gap between the token's top edge and where the number starts, in grid cells. */
const START_OFFSET_CELLS = 0.1;
/** How far past the token's right edge the number is centred, in grid cells (upper-right corner). */
const X_OFFSET_CELLS = 0.15;
/** Extra height for every number already floating above the same token. */
const STACK_OFFSET_CELLS = 0.5;
/** Dark outline that keeps the bare number readable on any map. */
const OUTLINE_COLOR = "#0d0f16";
const OUTLINE_WIDTH = 3;

const KIND_COLOR: Record<FloatingTextKind, string> = {
  damage: "#ff6b5e",
  heal: "#6fe3a1",
  blocked: "#9fb4c9",
};

interface Floater {
  id: string;
  tokenId: string;
  baseY: number;
  rise: number;
  startedAt: number;
}

const floaters = new Map<string, Floater>();
let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

/**
 * Draws a floating number beside a token on THIS client only.
 * Local items are never synced, so every client calls this itself when it
 * receives the broadcast.
 */
export async function spawnFloatingText(message: FloatingTextMessage): Promise<void> {
  if (!(await OBR.scene.isReady())) return;

  const [token] = await OBR.scene.items.getItems([message.tokenId]);
  if (!token) return; // token was deleted or belongs to another scene

  const [bounds, dpi] = await Promise.all([
    OBR.scene.items.getItemBounds([message.tokenId]),
    OBR.scene.grid.getDpi(),
  ]);

  const stacked = [...floaters.values()].filter((f) => f.tokenId === message.tokenId).length;
  const baseY = bounds.min.y - dpi * (START_OFFSET_CELLS + stacked * STACK_OFFSET_CELLS);

  const label = buildLabel()
    .name("owltracker-floating-text")
    .plainText(message.text)
    .position({ x: bounds.max.x + dpi * X_OFFSET_CELLS, y: baseY })
    .layer("TEXT")
    .locked(true)
    .disableHit(true)
    .fontSize(26)
    .fontWeight(800)
    .textAlign("CENTER")
    .fillColor(KIND_COLOR[message.kind])
    .fillOpacity(1)
    .strokeColor(OUTLINE_COLOR)
    .strokeOpacity(1)
    .strokeWidth(OUTLINE_WIDTH)
    .backgroundOpacity(0)
    .build();

  floaters.set(label.id, {
    id: label.id,
    tokenId: message.tokenId,
    baseY,
    rise: dpi * RISE_CELLS,
    startedAt: performance.now(),
  });

  try {
    await OBR.scene.local.addItems([label]);
  } catch (error) {
    floaters.delete(label.id);
    throw error;
  }
  startTimer();
}

/** Forget all running animations (used when the scene closes). */
export function clearFloatingText(): void {
  floaters.clear();
  stopTimer();
}

function startTimer(): void {
  if (timer === null) {
    timer = setInterval(() => {
      void tick();
    }, TICK_MS);
  }
}

function stopTimer(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

async function tick(): Promise<void> {
  if (ticking) return; // previous update still in flight
  ticking = true;
  try {
    const now = performance.now();

    const finished: string[] = [];
    for (const floater of floaters.values()) {
      if (now - floater.startedAt >= DURATION_MS) finished.push(floater.id);
    }
    for (const id of finished) floaters.delete(id);

    if (floaters.size > 0) {
      await OBR.scene.local.updateItems([...floaters.keys()], (items) => {
        for (const item of items) {
          const floater = floaters.get(item.id);
          if (!floater || !isLabel(item)) continue;

          const progress = Math.min(1, (now - floater.startedAt) / DURATION_MS);
          const fade =
            progress < HOLD_FRACTION ? 1 : 1 - (progress - HOLD_FRACTION) / (1 - HOLD_FRACTION);

          item.position.y = floater.baseY - floater.rise * easeOutCubic(progress);
          item.text.style.fillOpacity = fade;
          item.text.style.strokeOpacity = fade;
        }
      });
    }

    if (finished.length > 0) {
      await OBR.scene.local.deleteItems(finished);
    }
    if (floaters.size === 0) stopTimer();
  } catch (error) {
    console.error("[OwlTracker+] floating text update failed", error);
  } finally {
    ticking = false;
  }
}
