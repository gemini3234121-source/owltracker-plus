import { useEffect, useState } from "react";
import type { RollMessage } from "../features/dice/dice";
import { t } from "../strings";

const ANIMATION_MS = 900;
const TICK_MS = 70;
const MAX_SHOWN = 30;

/** Dice faces for the display, in order: the real value for a full roll, null ("?") for a masked one. */
function facesOf(roll: RollMessage): { sides: number; value: number | null }[] {
  if (roll.view === "masked") return roll.dice.map((sides) => ({ sides, value: null }));
  return roll.terms.flatMap((term) => term.rolls.map((value) => ({ sides: term.sides, value })));
}

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/**
 * Shows one roll. The numbers are already decided when this mounts (they come from the DM's
 * client). While `animate` is on, the dice show random faces; that randomness is purely cosmetic
 * and nothing here ever feeds back into a result.
 */
export function RollDisplay({ roll, animate }: { roll: RollMessage; animate: boolean }) {
  const [rolling, setRolling] = useState(animate && !prefersReducedMotion());
  const [, setFrame] = useState(0);
  const faces = facesOf(roll);

  useEffect(() => {
    if (!rolling) return;
    const tick = setInterval(() => setFrame((n) => n + 1), TICK_MS);
    const done = setTimeout(() => setRolling(false), ANIMATION_MS);
    return () => {
      clearInterval(tick);
      clearTimeout(done);
    };
  }, [rolling]);

  const shown = faces.slice(0, MAX_SHOWN);
  const hidden = roll.view === "masked";

  return (
    <div className="roll-display" aria-live="polite">
      <p className="note">{hidden ? t.dice.maskedResult(roll.by.name) : `${t.dice.rolledBy(roll.by.name)} ${roll.expression}`}</p>
      <div className="dice-row">
        {shown.map((face, index) => (
          <span key={index} className={`die ${rolling ? "rolling" : ""}`} title={`d${face.sides}`}>
            <small>d{face.sides}</small>
            {/* Math.random: cosmetic only, replaced by the real value when the animation ends */}
            <b>{rolling ? 1 + Math.floor(Math.random() * face.sides) : (face.value ?? "?")}</b>
          </span>
        ))}
        {faces.length > shown.length && <span className="note">{t.dice.moreDice(faces.length - shown.length)}</span>}
      </div>
      <p className="roll-total" aria-label={hidden ? t.dice.hiddenTotal : String(roll.total)}>
        {rolling ? "…" : hidden ? "?" : roll.total}
      </p>
    </div>
  );
}

/** One line of the history. */
export function RollLine({ roll, isGm }: { roll: RollMessage; isGm: boolean }) {
  const time = new Date(roll.at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  const masked = roll.view === "masked";
  return (
    <li className="roll-line">
      <span className="roll-who">{roll.by.name}</span>
      <span className="roll-expr">{masked ? roll.dice.slice(0, 6).map((sides) => `d${sides}`).join(" ") : roll.expression}</span>
      <span className="roll-num">{masked ? t.dice.hiddenTotal : roll.total}</span>
      {!masked && roll.visibility !== "public" && isGm && <span className="badge">{t.dice.visibilityName[roll.visibility]}</span>}
      <span className="roll-time">{time}</span>
    </li>
  );
}
