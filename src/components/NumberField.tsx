import { useEffect, useState } from "react";
import { roundValue } from "../features/resources/logic";

interface Props {
  value: number | null;
  /** Called with the new number (or null when allowEmpty and the box was cleared). */
  onCommit: (value: number | null) => void;
  label: string;
  allowEmpty?: boolean;
  placeholder?: string;
  className?: string;
}

const format = (value: number | null): string => (value === null ? "" : String(value));

/** Text box that only commits on blur or Enter, so typing never sends half-typed numbers. */
export function NumberField({ value, onCommit, label, allowEmpty = false, placeholder, className }: Props) {
  const [draft, setDraft] = useState(format(value));

  useEffect(() => setDraft(format(value)), [value]);

  function commit() {
    const text = draft.trim();
    if (text === "") {
      if (allowEmpty && value !== null) onCommit(null);
      else setDraft(format(value));
      return;
    }
    // Accept a decimal comma too ("2,5"); the stored value has at most 2 decimals.
    const number = Number(text.replace(",", "."));
    if (!Number.isFinite(number)) {
      setDraft(format(value));
      return;
    }
    if (roundValue(number) !== value) onCommit(roundValue(number));
    setDraft(format(value)); // shows the stored value again if it was clamped or unchanged
  }

  return (
    <input
      className={`field num-field ${className ?? ""}`}
      type="text"
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
