import OBR from "@owlbear-rodeo/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHANNELS, OVERLAY_ID } from "../constants";
import { parseRollMessage, type RollMessage } from "../features/dice/dice";
import { isFromGm } from "../obr/identity";
import { t } from "../strings";
import { useDiceTray } from "./useDiceTray";

/** How long the tray stays after the dice stop, so there is time to read the total. */
const LINGER_MS = 4000;
const FELT_WIDTH = 200;
const FELT_HEIGHT = 250;

/**
 * The small tray in the corner of everyone's screen. It replays each roll (the rolls arrive on the
 * same channel as always, only from a DM) and puts "name | total" under it; it closes itself a few
 * seconds after the dice stop. Rolls whose numbers are hidden play with every face showing "?".
 */
export function DiceOverlay({ first }: { first: RollMessage | null }) {
  const { box, canvas, tray, flat } = useDiceTray();
  const [roll, setRoll] = useState<RollMessage | null>(first);
  const [settled, setSettled] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastId = useRef<string | null>(null);

  const close = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    void OBR.broadcast.sendMessage(CHANNELS.overlayClosed, {}, { destination: "LOCAL" }).catch(() => undefined);
    void OBR.popover.close(OVERLAY_ID).catch(() => undefined);
  }, []);

  // later rolls arrive while the display is open
  useEffect(
    () =>
      OBR.broadcast.onMessage(CHANNELS.diceResult, (event) => {
        const message = parseRollMessage(event.data);
        if (!message) return;
        void isFromGm(event.connectionId).then((fromGm) => fromGm && setRoll((current) => (current?.id === message.id ? current : message)));
      }),
    [],
  );

  useEffect(() => {
    if (!tray || !roll || lastId.current === roll.id) return;
    lastId.current = roll.id;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setSettled(false);
    tray.show(roll, true, () => {
      setSettled(true);
      closeTimer.current = setTimeout(close, LINGER_MS);
    });
  }, [tray, roll, close]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  const total = roll?.view === "full" ? String(roll.total) : "?";
  return (
    <div className="dice-overlay" onClick={close} role="status" aria-live="polite">
      <div className="tray-frame" style={{ width: FELT_WIDTH + 16, height: FELT_HEIGHT + 16 }}>
        <div className="tray-felt" ref={box}>
          {flat ? <p className="note tray-empty">{t.dice.noWebgl}</p> : <canvas ref={canvas} aria-hidden="true" />}
        </div>
      </div>
      {roll && <div className="overlay-label">{settled ? `${roll.by.name} | ${total}` : roll.by.name}</div>}
    </div>
  );
}
