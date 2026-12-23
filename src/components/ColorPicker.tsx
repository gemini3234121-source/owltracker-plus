import { useEffect, useState, type PointerEvent } from "react";
import { hexToHsv, hexToRgb, hsvToHex, rgbToHex, type Hsv } from "../features/resources/color";
import { PALETTE } from "../features/resources/logic";
import { t } from "../strings";

interface Props {
  value: string;
  onPick: (color: string) => void;
}

type Mode = "palette" | "custom";

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

/** Two ways to pick a color: one of 16 ready-made colors, or any color at all. */
export function ColorPicker({ value, onPick }: Props) {
  const current = value.toLowerCase();
  const [mode, setMode] = useState<Mode>((PALETTE as readonly string[]).includes(current) ? "palette" : "custom");
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(current));
  const shown = hsvToHex(hsv);
  const EyeDropper = (window as { EyeDropper?: EyeDropperCtor }).EyeDropper;

  // Follow outside changes; our own commits already match, so the hue of a grey is kept.
  useEffect(() => {
    if (current !== hsvToHex(hsv)) setHsv(hexToHsv(current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  // Dragging only moves the preview; the color is saved on release.
  const save = (next: string) => {
    if (next !== current) onPick(next);
  };
  const set = (hex: string) => {
    setHsv(hexToHsv(hex));
    save(hex);
  };
  const at = (e: PointerEvent<HTMLDivElement>): Hsv => {
    const box = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return { h: hsv.h, s: clamp((e.clientX - box.left) / box.width), v: 1 - clamp((e.clientY - box.top) / box.height) };
  };

  return (
    <div className="picker">
      <div className="segmented small" role="group">
        <button type="button" aria-pressed={mode === "palette"} onClick={() => setMode("palette")}>
          {t.colorPalette}
        </button>
        <button type="button" aria-pressed={mode === "custom"} onClick={() => setMode("custom")}>
          {t.colorCustom}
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
        <div className="custom-color">
          <div
            className="sv-area"
            style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setHsv(at(e));
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) setHsv(at(e));
            }}
            onPointerUp={(e) => save(hsvToHex(at(e)))}
          >
            <span className="sv-thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
          </div>

          <div className="hue-row">
            {EyeDropper && (
              <button
                type="button"
                className="eyedropper"
                aria-label={t.colorEyedropper}
                title={t.colorEyedropper}
                onClick={() => {
                  // Rejects when cancelled or blocked by the browser; the color then stays as it is.
                  new EyeDropper().open().then((r) => set(r.sRGBHex.toLowerCase()), () => undefined);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M13 7l4 4M4 20v-4L15 5a2.8 2.8 0 0 1 4 4L8 20H4z" />
                </svg>
              </button>
            )}
            <span className="hue-preview" style={{ background: shown }} aria-hidden="true" />
            <input
              className="hue-slider"
              type="range"
              min={0}
              max={360}
              value={hsv.h}
              aria-label="Hue"
              onChange={(e) => setHsv({ ...hsv, h: Number(e.target.value) })}
              onPointerUp={() => save(shown)}
              onKeyUp={() => save(shown)}
              onBlur={() => save(shown)}
            />
          </div>

          <div className="rgb-row">
            {hexToRgb(shown).map((channel, i) => (
              <label key={i}>
                <input
                  key={channel}
                  className="field"
                  inputMode="numeric"
                  maxLength={3}
                  defaultValue={channel}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    const n = Number(e.currentTarget.value);
                    if (e.currentTarget.value.trim() === "" || Number.isNaN(n)) {
                      e.currentTarget.value = String(channel);
                      return;
                    }
                    const rgb = hexToRgb(shown);
                    rgb[i] = n;
                    set(rgbToHex(rgb));
                  }}
                />
                {"RGB"[i]}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
