import type { CSSProperties } from "react";
import type { TokenOp } from "../features/resources/logic";
import type { TokenResource } from "../features/resources/types";
import { t } from "../strings";
import { NumberField } from "./NumberField";

interface Props {
  resource: TokenResource;
  editable: boolean;
  send: Send;
  onEdit: () => void;
}
type Send = (op: TokenOp) => Promise<boolean>;

/**
 * One value on a single line, sized for the narrow token menu:
 *   bar:       ● name  [−] cur / max [+]  ✎
 *   number:    ● name  [typed value]      ✎
 *   counter:   ● name  [−] value [+]      ✎
 *   checkbox:  ● name  [✓]                ✎
 * Every editable line ends with an eye button that hides the value from the map display
 * (it stays in this list). Anyone who can edit the token can press it.
 */
function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  );
}

export function ResourceLine({ resource, editable, send, onEdit }: Props) {
  const { id, name, type, color, current, max, hiddenOnMap } = resource;
  const style = { "--c": color } as CSSProperties;

  const head = (
    <>
      <span className="dot" aria-hidden="true" />
      <span className="line-name" title={name}>
        {name}
      </span>
    </>
  );

  if (!editable) {
    const text = type === "bar" ? `${current} / ${max ?? 0}` : type === "checkbox" ? (current > 0 ? "✓" : "—") : String(current);
    return (
      <div className="line" style={style}>
        {head}
        <span className="line-value">{text}</span>
      </div>
    );
  }

  const step = (delta: number, label: string) => (
    <button
      type="button"
      className="step"
      aria-label={`${name} ${delta > 0 ? "+1" : "−1"}`}
      onClick={() => void send({ kind: "adjust", resourceId: id, delta })}
    >
      {label}
    </button>
  );

  const typed = (
    <NumberField
      value={current}
      label={`${name}: ${t.current}`}
      onCommit={(n) => n !== null && void send({ kind: "setCurrent", resourceId: id, current: n })}
    />
  );

  return (
    <div className="line" style={style}>
      {head}

      {type === "bar" && (
        <>
          {step(-1, "−")}
          {typed}
          <span className="slash">/</span>
          <NumberField
            value={max}
            label={`${name}: ${t.maximum}`}
            onCommit={(n) => n !== null && void send({ kind: "setMax", resourceId: id, max: n })}
          />
          {step(1, "+")}
        </>
      )}

      {type === "number" && typed}

      {type === "counter" && (
        <>
          {step(-1, "−")}
          <span className="counter-value" aria-label={`${name}: ${t.current}`}>
            {current}
          </span>
          {step(1, "+")}
        </>
      )}

      {type === "checkbox" && (
        <button
          type="button"
          className="step tick"
          aria-pressed={current > 0}
          aria-label={name}
          onClick={() => void send({ kind: "toggle", resourceId: id })}
        >
          {current > 0 ? "✓" : ""}
        </button>
      )}

      <button type="button" className="step ghost" aria-label={`${t.edit} ${name}`} onClick={onEdit}>
        ✎
      </button>

      <button
        type="button"
        className="step ghost eye"
        aria-pressed={hiddenOnMap}
        aria-label={`${hiddenOnMap ? t.showOnMap : t.hideOnMap}: ${name}`}
        title={hiddenOnMap ? t.showOnMap : t.hideOnMap}
        onClick={() => void send({ kind: "setHiddenOnMap", resourceId: id, hidden: !hiddenOnMap })}
      >
        <EyeIcon off={hiddenOnMap} />
      </button>
    </div>
  );
}
