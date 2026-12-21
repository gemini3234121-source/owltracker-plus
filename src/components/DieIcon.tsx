/** Flat outline icons for the dice buttons: one simple shape per die with its size written inside. */
const SHAPES: Record<number, string> = {
  4: "12,3 22,20 2,20",
  6: "5,5 19,5 19,19 5,19",
  8: "12,2 21,12 12,22 3,12",
  10: "12,2 21,10 12,22 3,10",
  12: "12,2 22,9.5 18.5,21 5.5,21 2,9.5",
  20: "12,2 21,7 21,17 12,22 3,17 3,7",
};

export function DieIcon({ sides, size = 28 }: { sides: number; size?: number }) {
  const label = sides === 100 ? "%" : String(sides);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {sides === 100 ? (
        <circle cx="12" cy="12" r="9.5" fill="rgba(255,255,255,0.1)" stroke="currentColor" strokeWidth="1.4" />
      ) : (
        <polygon points={SHAPES[sides] ?? SHAPES[20]!} fill="rgba(255,255,255,0.1)" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      )}
      <text x="12" y={sides === 4 ? 16.5 : 13} textAnchor="middle" dominantBaseline="central" fontSize={label.length > 2 ? 7 : 9} fontWeight="600" fill="currentColor">
        {label}
      </text>
    </svg>
  );
}

export function EyeIcon({ mode }: { mode: "public" | "private" | "hidden" }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      {mode === "public" && <circle cx="12" cy="12" r="3" fill="currentColor" />}
      {mode === "private" && <path d="M4 4l16 16" />}
      {mode === "hidden" && (
        <text x="12" y="13" textAnchor="middle" dominantBaseline="central" fontSize="9" fontWeight="700" fill="currentColor" stroke="none">
          ?
        </text>
      )}
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l6 6" />
      <path d="M8 10.5h5M10.5 8v5" />
    </svg>
  );
}

export function ScalesIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 4v16M7 20h10M4 7h16" />
      <path d="M4 7l-2 7a3.2 3.2 0 0 0 6 0L6 7M20 7l-2 7a3.2 3.2 0 0 0 6 0" transform="translate(-1 0)" />
    </svg>
  );
}
