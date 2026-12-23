/** Saturation and lightness (percent) used for colors picked with the hue slider. */
export const HUE_SATURATION = 70;
export const HUE_LIGHTNESS = 58;

/** h: 0-360, s and l: 0-100. Returns "#rrggbb". */
export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(100, Math.max(0, s)) / 100;
  const light = Math.min(100, Math.max(0, l)) / 100;
  const a = sat * Math.min(light, 1 - light);
  const channel = (n: number): string => {
    const k = (n + hue / 30) % 12;
    const value = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The color for a position on the hue slider. */
export const hueToHex = (hue: number): string => hslToHex(hue, HUE_SATURATION, HUE_LIGHTNESS);

/** Hue (0-360) of a "#rrggbb" color; 0 for greys. */
export function hexToHue(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  if ([r, g, b].some(Number.isNaN)) return 0;
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (delta === 0) return 0;
  let hue: number;
  if (max === r) hue = ((g - b) / delta) % 6;
  else if (max === g) hue = (b - r) / delta + 2;
  else hue = (r - g) / delta + 4;
  return Math.round(((hue * 60) % 360 + 360) % 360);
}

/** h: 0-360, s and v: 0-1. */
export interface Hsv { h: number; s: number; v: number }

export function hexToRgb(hex: string): [number, number, number] {
  const part = (i: number) => parseInt(hex.slice(i, i + 2), 16) || 0;
  return [part(1), part(3), part(5)];
}

export const rgbToHex = (rgb: readonly number[]): string =>
  `#${rgb.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0")).join("")}`;

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return rgbToHex([channel(5), channel(3), channel(1)]);
}

export function hexToHsv(hex: string): Hsv {
  const rgb = hexToRgb(hex);
  const max = Math.max(...rgb);
  const delta = max - Math.min(...rgb);
  return { h: hexToHue(hex), s: max ? delta / max : 0, v: max / 255 };
}
