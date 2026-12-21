import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  QUICK_DICE,
  addDie,
  allowedVisibilities,
  applyAdvantage,
  canRoll,
  diceCounts,
  diceSidesOf,
  effectiveVisibility,
  removeDie,
  withModifier,
  type Advantage,
  type Visibility,
} from "../features/dice/dice";
import { parseExpression } from "../features/dice/expression";
import { clearHistory } from "../features/dice/history";
import { dispatchRoll } from "../features/dice/storage";
import { useAppStore } from "../store/appStore";
import { useDiceStore } from "../store/diceStore";
import { t } from "../strings";
import { DiceSettings } from "./DiceSettings";
import { DiceTrayView } from "./DiceTrayView";
import { DieIcon, EyeIcon, ScalesIcon, SearchIcon } from "./DieIcon";
import { RollLine } from "./RollDisplay";

/** A short pause after each roll so a double click does not roll twice. */
const ROLL_COOLDOWN_MS = 450;
const LONG_PRESS_MS = 450;
const HISTORY_SHOWN = 30;
const MAX_MODIFIER = 99;
/** If no result comes back (no DM online, say), the roll button returns after this long. */
const WAIT_LIMIT_MS = 4000;
const PREVIEW_LIMIT = 24;
const BOTTOM_GAP_PX = 12;

type PopoverKind = "eye" | "modifier" | "history" | "settings";

/** Makes an element as tall as the room left below it in the window, so the tray uses the whole popover. */
function useFillHeight(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => {
      const top = element.getBoundingClientRect().top;
      element.style.height = `${Math.max(320, window.innerHeight - top - BOTTOM_GAP_PX)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    const observer = new ResizeObserver(fit);
    observer.observe(document.body);
    return () => {
      window.removeEventListener("resize", fit);
      observer.disconnect();
    };
  }, [ref]);
}

export function DicePanel() {
  const role = useAppStore((s) => s.role);
  const gmOnline = useAppStore((s) => s.gmOnline);
  const config = useDiceStore((s) => s.config);
  const history = useDiceStore((s) => s.history);
  const latest = useDiceStore((s) => s.latest);

  const [expression, setExpression] = useState("1d20");
  const [modifier, setModifier] = useState(0);
  const [advantage, setAdvantage] = useState<Advantage>("none");
  const [chosen, setChosen] = useState<Visibility | null>(null);
  const [popover, setPopover] = useState<{ kind: PopoverKind; anchor: number } | null>(null);
  const [popoverTop, setPopoverTop] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [previewSides, setPreviewSides] = useState<number[]>(() => diceSidesOf("1d20", PREVIEW_LIMIT));
  const app = useRef<HTMLElement>(null);
  const popoverBox = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  useFillHeight(app);

  const isGm = role === "GM";
  const mayRoll = canRoll(config, role);
  const allowed = allowedVisibilities(config, role);
  const mode = effectiveVisibility(config, role, chosen ?? config.defaultVisibility);
  const needGm = role === "PLAYER" && !gmOnline;

  const toRoll = useMemo(() => withModifier(applyAdvantage(expression, advantage), modifier), [expression, advantage, modifier]);
  const parsed = useMemo(() => parseExpression(toRoll), [toRoll]);
  const counts = useMemo(() => diceCounts(expression), [expression]);
  const canPress = parsed.ok && mayRoll && !needGm && !busy;
  const modified = toRoll.trim() !== expression.trim();

  // The dice of the formula lie on the tray. A formula that is half typed leaves the last good dice in place.
  useEffect(() => {
    if (expression.trim() === "") setPreviewSides([]);
    else if (parsed.ok) setPreviewSides(diceSidesOf(toRoll, PREVIEW_LIMIT));
  }, [expression, toRoll, parsed.ok]);

  // A result (or a DM that never answers) ends the wait for the roll button.
  useEffect(() => {
    setWaiting(false);
  }, [latest?.id]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaiting(false), WAIT_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  // Put the popover beside the button that opened it, kept inside the panel.
  useLayoutEffect(() => {
    if (!popover || !popoverBox.current || !app.current) return;
    const room = app.current.clientHeight - popoverBox.current.offsetHeight - 4;
    setPopoverTop(Math.max(4, Math.min(popover.anchor, room)));
  }, [popover]);

  useEffect(() => {
    if (!popover) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setPopover(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popover]);

  async function roll() {
    if (!canPress) return;
    setBusy(true);
    setNotice(null);
    setPopover(null);
    setWaiting(true);
    try {
      const failure = await dispatchRoll(toRoll, mode);
      if (failure) {
        setWaiting(false);
        setNotice(failure === "forbidden" ? t.dice.refused : t.dice.error[failure]);
      } else if (role === "PLAYER" && mode === "private") {
        setWaiting(false);
        setNotice(t.dice.sentSecret);
      }
    } catch (e) {
      setWaiting(false);
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setTimeout(() => setBusy(false), ROLL_COOLDOWN_MS);
    }
  }

  function open(kind: PopoverKind, button: HTMLElement) {
    const anchor = app.current ? button.getBoundingClientRect().top - app.current.getBoundingClientRect().top - 4 : 0;
    setPopover((current) => (current?.kind === kind ? null : { kind, anchor }));
  }

  function startPress(sides: number) {
    longPressed.current = false;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      editExpression((e) => removeDie(e, sides));
    }, LONG_PRESS_MS);
  }

  function endPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  function wipeHistory() {
    clearHistory();
    useDiceStore.getState().setHistory([]);
    useDiceStore.getState().setLatest(null);
  }

  // Changing what is chosen puts the dice back to resting, ready for a new roll.
  const resetResult = () => {
    if (useDiceStore.getState().latest) useDiceStore.getState().setLatest(null);
  };
  const editExpression = (update: (current: string) => string) => {
    resetResult();
    setExpression(update);
  };
  const nudge = (delta: number) => {
    resetResult();
    setModifier((m) => Math.max(-MAX_MODIFIER, Math.min(MAX_MODIFIER, m + delta)));
  };
  const toggleAdvantage = (next: Exclude<Advantage, "none">) => {
    resetResult();
    setAdvantage((current) => (current === next ? "none" : next));
  };
  /** The cross on the tray: no dice, no formula, no modifier. */
  const clearAll = () => {
    setExpression("");
    setModifier(0);
    setAdvantage("none");
    setNotice(null);
    resetResult();
  };

  return (
    <section className="dice-app" ref={app}>
      <nav className="dice-bar" aria-label={t.tabDice}>
        {QUICK_DICE.map((sides) => {
          const count = counts.get(sides) ?? 0;
          return (
            <button
              key={sides}
              type="button"
              className="bar-btn"
              disabled={!mayRoll}
              title={t.dice.dieTitle(sides)}
              aria-label={`d${sides}`}
              onPointerDown={() => startPress(sides)}
              onPointerUp={endPress}
              onPointerLeave={endPress}
              onPointerCancel={endPress}
              onContextMenu={(event) => {
                event.preventDefault();
                editExpression((e) => removeDie(e, sides));
              }}
              onClick={() => {
                if (longPressed.current) {
                  longPressed.current = false;
                  return;
                }
                editExpression((e) => addDie(e, sides));
              }}
            >
              <DieIcon sides={sides} />
              {count > 0 && <i className="count-badge">{count}</i>}
            </button>
          );
        })}
        <hr className="bar-sep" />

        <button type="button" className="bar-btn" aria-pressed={popover?.kind === "eye"} title={`${t.dice.visibilityLabel}: ${t.dice.visibilityName[mode]}`} aria-label={t.dice.visibilityLabel} onClick={(e) => open("eye", e.currentTarget)}>
          <EyeIcon mode={mode} />
        </button>
        <button type="button" className="bar-btn" aria-pressed={popover?.kind === "modifier"} title={t.dice.modifierTitle} aria-label={t.dice.modifierTitle} onClick={(e) => open("modifier", e.currentTarget)}>
          <span className="bar-text">{t.dice.modifierLabel}</span>
          {(modifier !== 0 || advantage !== "none") && <i className="dot-badge" />}
        </button>
        <button type="button" className="bar-btn" aria-pressed={popover?.kind === "history"} title={t.dice.historyTitle} aria-label={t.dice.historyTitle} onClick={(e) => open("history", e.currentTarget)}>
          <SearchIcon />
        </button>
        {isGm && (
          <button type="button" className="bar-btn" aria-pressed={popover?.kind === "settings"} title={t.dice.settingsTitle} aria-label={t.dice.settingsTitle} onClick={(e) => open("settings", e.currentTarget)}>
            <ScalesIcon />
          </button>
        )}
      </nav>

      <div className="dice-main">
        <DiceTrayView
          roll={latest}
          preview={mayRoll ? previewSides : []}
          canRoll={canPress}
          waiting={waiting}
          onRoll={() => void roll()}
          onClear={clearAll}
        />
        <div className="formula-bar">
          <input
            className="field"
            value={expression}
            placeholder={t.dice.formulaPlaceholder}
            aria-label={t.dice.formula}
            maxLength={80}
            spellCheck={false}
            disabled={!mayRoll}
            onChange={(e) => editExpression(() => e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void roll();
            }}
          />
          <button type="button" className="link" onClick={clearAll} disabled={expression === "" && modifier === 0 && advantage === "none"}>
            {t.dice.clear}
          </button>
        </div>
        {!parsed.ok && toRoll.trim() !== "" ? (
          <p className="note warn">{t.dice.error[parsed.error]}</p>
        ) : modified ? (
          <p className="note">{t.dice.willRoll(toRoll)}</p>
        ) : null}
        {!mayRoll && <p className="note warn">{t.dice.notAllowed}</p>}
        {mayRoll && needGm && <p className="note warn">{t.dice.needGm}</p>}
        {notice && <p className="note">{notice}</p>}
      </div>

      {popover && (
        <>
          <div className="pop-backdrop" onClick={() => setPopover(null)} />
          <div className={`dice-pop pop-${popover.kind}`} ref={popoverBox} style={{ top: popoverTop }} role="dialog">
            {popover.kind === "eye" && (
              <div className="stack tight">
                <h3>{t.dice.visibilityLabel}</h3>
                <div className="pop-options" role="radiogroup" aria-label={t.dice.visibilityLabel}>
                  {allowed.map((visibility) => (
                    <button
                      key={visibility}
                      type="button"
                      role="radio"
                      aria-checked={mode === visibility}
                      onClick={() => {
                        setChosen(visibility);
                        setPopover(null);
                      }}
                    >
                      <span>{t.dice.visibilityName[visibility]}</span>
                      <small>{t.dice.visibilityHint[visibility]}</small>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {popover.kind === "modifier" && (
              <div className="stack tight">
                <div className="mod-row">
                  <span className="mod-label">{t.dice.modifierLabel}</span>
                  <b className="mod-value">{modifier > 0 ? `+${modifier}` : modifier}</b>
                  <button type="button" className="round" aria-label={t.dice.modifierLess} disabled={modifier <= -MAX_MODIFIER} onClick={() => nudge(-1)}>
                    −
                  </button>
                  <button type="button" className="round" aria-label={t.dice.modifierMore} disabled={modifier >= MAX_MODIFIER} onClick={() => nudge(1)}>
                    +
                  </button>
                </div>
                <div className="adv-row">
                  <button type="button" aria-pressed={advantage === "dis"} onClick={() => toggleAdvantage("dis")}>
                    {t.dice.disadvantage}
                  </button>
                  <button type="button" aria-pressed={advantage === "adv"} onClick={() => toggleAdvantage("adv")}>
                    {t.dice.advantage}
                  </button>
                </div>
                <p className="note small">{t.dice.advantageHint}</p>
              </div>
            )}

            {popover.kind === "history" && (
              <div className="stack tight">
                <div className="row-line">
                  <h3>{t.dice.historyTitle}</h3>
                  {history.length > 0 && (
                    <button type="button" className="link" onClick={wipeHistory}>
                      {t.dice.clearHistory}
                    </button>
                  )}
                </div>
                {history.length === 0 ? (
                  <p className="note">{t.dice.historyEmpty}</p>
                ) : (
                  <ul className="roll-list">
                    {history.slice(0, HISTORY_SHOWN).map((entry) => (
                      <RollLine key={entry.id} roll={entry} isGm={isGm} />
                    ))}
                  </ul>
                )}
                <p className="note small">{t.dice.historyNote}</p>
              </div>
            )}

            {popover.kind === "settings" && isGm && <DiceSettings />}
          </div>
        </>
      )}
    </section>
  );
}
