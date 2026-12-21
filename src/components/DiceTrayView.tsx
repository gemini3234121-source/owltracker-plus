import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PANEL_HEARTBEAT_KEY } from "../constants";
import type { RollMessage } from "../features/dice/dice";
import { CAPACITY } from "../features/dice/physics/world";
import { bodyCountOf, diceBeyondTray } from "../features/dice/tray/trayLimit";
import { t } from "../strings";
import { RollDisplay } from "./RollDisplay";
import { useDiceTray } from "./useDiceTray";

/** The roll that was last played in this window, so coming back to the tab does not play it again. */
let lastPlayedId: string | null = null;

/** Wooden frame width around the tray (px); the tray is always 4:5 inside it. */
const FRAME_PAD = 9;
const HEARTBEAT_MS = 1000;

interface Props {
  /** The latest roll (anyone's). While there is one, the tray shows it. */
  roll: RollMessage | null;
  /** The dice of the chosen formula, shown resting on the tray when there is no roll. */
  preview: readonly number[];
  /** May this person press the roll button right now? */
  canRoll: boolean;
  /** A roll was asked for and its result has not come back yet. */
  waiting: boolean;
  onRoll: () => void;
  onClear: () => void;
}

/**
 * The dark tray with the 3D dice, in a wooden frame. Chosen dice lie on it; the roll button in the
 * middle throws them; the cross at the top clears them. The total appears when the dice stop.
 * Without WebGL it falls back to the flat display.
 */
export function DiceTrayView({ roll, preview, canRoll, waiting, onRoll, onClear }: Props) {
  const slot = useRef<HTMLDivElement>(null);
  const { box, canvas, tray, flat } = useDiceTray();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [settled, setSettled] = useState(true);
  const previewKey = preview.join(",");

  // The tray is always 4:5 (the same floor on every screen); it takes as much of the space as fits.
  useLayoutEffect(() => {
    const element = slot.current;
    if (!element) return;
    const fit = () => {
      const availableWidth = element.clientWidth - FRAME_PAD * 2;
      const availableHeight = element.clientHeight - FRAME_PAD * 2;
      const width = Math.max(120, Math.floor(Math.min(availableWidth, availableHeight * 0.8)));
      setSize({ width, height: Math.floor(width * 1.25) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // While this tab is open the corner display stays away, so a roll is not shown twice.
  useEffect(() => {
    const beat = () => {
      try {
        if (document.visibilityState === "visible") localStorage.setItem(PANEL_HEARTBEAT_KEY, String(Date.now()));
      } catch {
        // storage unavailable: the corner display may show too, which is harmless
      }
    };
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    return () => {
      clearInterval(timer);
      try {
        localStorage.removeItem(PANEL_HEARTBEAT_KEY);
      } catch {
        // nothing to remove
      }
    };
  }, []);

  useEffect(() => {
    if (!tray) return;
    if (roll) {
      const animate = roll.id !== lastPlayedId;
      lastPlayedId = roll.id;
      setSettled(!animate);
      tray.show(roll, animate, () => setSettled(true));
    } else {
      setSettled(true);
      tray.setPreview(previewKey === "" ? [] : previewKey.split(",").map(Number));
    }
  }, [tray, roll, previewKey]);

  const masked = roll?.view === "masked";
  const hasDice = preview.length > 0 || roll !== null;
  const rolling = roll !== null && !settled;
  const notShown = roll ? diceBeyondTray(roll) : Math.max(0, bodyCountOf(preview) - CAPACITY);

  return (
    <div className="tray-slot" ref={slot}>
      <div className="tray-frame" style={size ? { width: size.width + FRAME_PAD * 2, height: size.height + FRAME_PAD * 2 } : undefined}>
        <div className="tray-felt" ref={box}>
          {flat ? (
            <div className="tray-flat">
              <p className="note">{t.dice.noWebgl}</p>
              {roll && <RollDisplay key={roll.id} roll={roll} animate />}
            </div>
          ) : (
            <canvas ref={canvas} aria-hidden="true" />
          )}

          {!hasDice && <p className="tray-empty">{t.dice.trayEmpty}</p>}

          {hasDice && (
            <button type="button" className="tray-close" title={t.dice.clearTray} aria-label={t.dice.clearTray} onClick={onClear}>
              ✕
            </button>
          )}

          {roll && settled && !flat && (
            <div className="tray-total" aria-live="polite">
              <span className="tray-who">{masked ? t.dice.maskedResult(roll.by.name) : t.dice.rolledBy(roll.by.name)}</span>
              <b>{roll.view === "full" ? roll.total : "?"}</b>
              {roll.view === "full" && <span className="tray-expr">{roll.expression}</span>}
            </div>
          )}

          {notShown > 0 && <span className="tray-more">{t.dice.trayMore(notShown)}</span>}

          {hasDice && canRoll && !waiting && !rolling && !flat && (
            <button type="button" className="tray-roll" onClick={onRoll}>
              {t.dice.roll}
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
