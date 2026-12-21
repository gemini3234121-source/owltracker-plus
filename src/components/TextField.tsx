import { useEffect, useState } from "react";

interface Props {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  maxLength: number;
  className?: string;
}

/** Text box that commits on blur or Enter. */
export function TextField({ value, onCommit, label, maxLength, className }: Props) {
  const [draft, setDraft] = useState(value);

  useEffect(() => setDraft(value), [value]);

  function commit() {
    const text = draft.trim();
    if (text !== value) onCommit(text);
    setDraft(text === "" ? value : text);
  }

  return (
    <input
      className={`field ${className ?? ""}`}
      type="text"
      aria-label={label}
      maxLength={maxLength}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
