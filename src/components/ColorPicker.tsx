import { useEffect, useState } from "react";
import { hexToHue, hueToHex } from "../features/resources/color";
import { PALETTE } from "../features/resources/logic";
import { t } from "../strings";

interface Props {
  value: string;
  onPick: (color: string) => void;
}

type Mode = "palette" | "hue";

/** Two ways to pick a color: one of 16 ready-made colors, or any hue on a slider. */
export function ColorPicker({ value, onPick }: Props) {
  const current = value.toLowerCase();
  const [mode, setMode] = useState<Mode>((PALETTE as readonly string[]).includes(current) ? "palette" : "hue");
  const [hue, setHue] = useState(() => hexToHue(current));

  // Follow outside changes, but not the tiny rounding drift after our own commit.
  useEffect(() => {
    if (current !== hueToHex(hue)) setHue(hexToHue(current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  // Dragging only moves the preview; the color is saved when the slider is released.
  const commit = () => {
    const next = hueToHex(hue);
    if (next !== current) onPick(next);
  };

  return (
    <div className="picker">
      <div className="segmented small" role="group">
        <button type="button" aria-pressed={mode === "palette"} onClick={() => setMode("palette")}>
          {t.colorPalette}
        </button>
        <button type="button" aria-pressed={mode === "hue"} onClick={() => setMode("hue")}>
          {t.colorHue}
        </button>
      </div>

      {mode === "palette" ? (
        <div className="swatches" role="group" aria-label="color">
          {PALETTE.map((color) => (
            <button
              key={color}
              type="button"
              className="swatch"
              style={{ background: color }}
              aria-label={color}
              aria-pressed={current === color}
              onClick={() => onPick(color)}
            />
          ))}
        </div>
      ) : (
        <div className="hue-row">
          <input
            className="hue-slider"
            type="range"
            min={0}
            max={360}
            value={hue}
            aria-label={t.colorHue}
            onChange={(e) => setHue(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
          />
          <span className="hue-preview" style={{ background: hueToHex(hue) }} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
