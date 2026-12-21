import { useEffect, useRef, useState, type RefObject } from "react";
import type { DiceTray } from "../features/dice/tray/tray";

/**
 * Creates the 3D tray on a canvas and keeps it sized to its box. three.js and the physics engine are
 * large, so they are only fetched when a tray is first shown. `flat` turns true when the browser
 * cannot do WebGL, and the caller then shows a flat display instead.
 */
export function useDiceTray(): { box: RefObject<HTMLDivElement>; canvas: RefObject<HTMLCanvasElement>; tray: DiceTray | null; flat: boolean } {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tray, setTray] = useState<DiceTray | null>(null);
  const [flat, setFlat] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    const container = box.current;
    if (!element || !container) return;
    let cancelled = false;
    let created: DiceTray | null = null;
    let observer: ResizeObserver | null = null;

    import("../features/dice/tray/tray")
      .then(({ DiceTray: Tray }) => {
        if (cancelled) return;
        created = new Tray(element); // throws when WebGL is unavailable
        const resize = () => created?.resize(container.clientWidth, container.clientHeight);
        observer = new ResizeObserver(resize);
        observer.observe(container);
        resize();
        setTray(created);
      })
      .catch((error) => {
        if (cancelled) return;
        console.warn("[OwlTracker+] the 3D dice tray is not available, showing the flat dice display", error);
        setFlat(true);
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      created?.dispose();
      setTray(null);
    };
  }, []);

  return { box, canvas, tray, flat };
}
