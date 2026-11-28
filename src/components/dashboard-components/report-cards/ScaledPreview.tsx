"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// The printable report cards are laid out at a fixed 850px width
const CARD_WIDTH = 850;

/**
 * Shows a report card shrunk to fit the space it has, so the whole card is visible on a
 * phone without scrolling sideways. Never scales up beyond the card's real size.
 */
export default function ScaledPreview({ children, className = "" }: { children: ReactNode; className?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => setScale(Math.min(1, box.clientWidth / CARD_WIDTH));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={boxRef} className={`w-full overflow-hidden ${className}`}>
      <div style={{ width: CARD_WIDTH, zoom: scale }}>{children}</div>
    </div>
  );
}
