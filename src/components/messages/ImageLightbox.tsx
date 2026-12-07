"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, X, ZoomIn, ZoomOut } from "lucide-react";

export type LightboxImage = { url: string; name?: string };

/**
 * Full-screen picture viewer: swipe or drag sideways to move between pictures, arrow keys or
 * buttons, a thumbnail strip, and double-tap (or the zoom button) to look closer and drag around.
 */
export default function ImageLightbox({ images, startIndex = 0, onClose }: { images: LightboxImage[]; startIndex?: number; onClose: () => void }) {
  const [index, setIndex] = useState(startIndex);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const start = useRef<{ x: number; y: number; panX: number; panY: number; t: number } | null>(null);
  const lastTap = useRef(0);
  const stripRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const count = images.length;

  const go = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(count - 1, to));
      setIndex(next);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setDragX(0);
    },
    [count]
  );

  // Keyboard, focus and page scroll
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, go, onClose]);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
      opener?.focus?.();
    };
  }, []);
  // Keep the current thumbnail in view
  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [index]);

  const toggleZoom = () => {
    setZoom((z) => (z > 1 ? 1 : 2.5));
    setPan({ x: 0, y: 0 });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, t: Date.now() };
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;
    if (zoom > 1) setPan({ x: start.current.panX + dx, y: start.current.panY + dy });
    else {
      // Resist at the first and last picture
      const edge = (index === 0 && dx > 0) || (index === count - 1 && dx < 0);
      setDragX(edge ? dx / 3 : dx);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    setDragging(false);
    if (!s) return;
    const dx = e.clientX - s.x;
    const moved = Math.abs(dx) > 8 || Math.abs(e.clientY - s.y) > 8;
    if (!moved) {
      // Double-tap / double-click zooms
      const now = Date.now();
      if (now - lastTap.current < 300) {
        toggleZoom();
        lastTap.current = 0;
      } else lastTap.current = now;
      return;
    }
    if (zoom > 1) return;
    const fast = Math.abs(dx) / Math.max(1, Date.now() - s.t) > 0.5;
    const width = (e.currentTarget as HTMLElement).clientWidth || 1;
    if ((dx < -width * 0.2 || (fast && dx < -30)) && index < count - 1) go(index + 1);
    else if ((dx > width * 0.2 || (fast && dx > 30)) && index > 0) go(index - 1);
    else setDragX(0);
  };

  const current = images[index];
  const body = (
    <div className="fixed inset-0 z-[100] flex flex-col bg-black/95 text-white" role="dialog" aria-modal="true" aria-label={`Picture ${index + 1} of ${count}`}>
      {/* Top bar */}
      <div className="flex items-center gap-3 px-3 py-3 sm:px-5">
        <p className="min-w-0 flex-1 truncate text-sm text-white/80">
          <span className="font-semibold text-white">
            {index + 1} / {count}
          </span>
          {current?.name ? <span className="ml-2">{current.name}</span> : null}
        </p>
        <button type="button" onClick={toggleZoom} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10" aria-label={zoom > 1 ? "Zoom out" : "Zoom in"}>
          {zoom > 1 ? <ZoomOut className="h-5 w-5" aria-hidden="true" /> : <ZoomIn className="h-5 w-5" aria-hidden="true" />}
        </button>
        <a href={current?.url} target="_blank" rel="noopener noreferrer" download className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10" aria-label="Open the original">
          <Download className="h-5 w-5" aria-hidden="true" />
        </a>
        <button ref={closeRef} type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Close">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Slides */}
      <div
        className={`relative min-h-0 flex-1 touch-none select-none overflow-hidden ${zoom > 1 ? "cursor-move" : dragging ? "cursor-grabbing" : "cursor-grab"}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div
          className={`flex h-full ${dragging ? "" : "transition-transform duration-300 ease-out"}`}
          style={{ transform: `translateX(calc(${-index * 100}% + ${dragX}px))` }}
        >
          {images.map((img, i) => (
            <div key={`${img.url}-${i}`} className="flex h-full w-full shrink-0 items-center justify-center p-2 sm:p-6" aria-hidden={i !== index}>
              {Math.abs(i - index) <= 1 ? (
                <>
                  {!loaded[i] && <span className="absolute h-8 w-8 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={img.name || `Picture ${i + 1}`}
                    draggable={false}
                    onLoad={() => setLoaded((l) => ({ ...l, [i]: true }))}
                    className={`max-h-full max-w-full object-contain transition-opacity ${loaded[i] ? "opacity-100" : "opacity-0"} ${dragging ? "" : "transition-transform duration-200"}`}
                    style={i === index ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` } : undefined}
                  />
                </>
              ) : null}
            </div>
          ))}
        </div>

        {index > 0 && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => go(index - 1)}
            className="absolute left-2 top-1/2 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 sm:flex"
            aria-label="Previous picture"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden="true" />
          </button>
        )}
        {index < count - 1 && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => go(index + 1)}
            className="absolute right-2 top-1/2 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 sm:flex"
            aria-label="Next picture"
          >
            <ChevronRight className="h-6 w-6" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Thumbnails */}
      {count > 1 && (
        <div ref={stripRef} className="flex gap-2 overflow-x-auto px-3 pb-4 pt-2 [scrollbar-width:none] sm:justify-center">
          {images.map((img, i) => (
            <button
              key={`${img.url}-t${i}`}
              data-i={i}
              type="button"
              onClick={() => go(i)}
              aria-label={`Show picture ${i + 1}`}
              aria-current={i === index}
              className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg ring-2 transition sm:h-16 sm:w-16 ${i === index ? "opacity-100 ring-white" : "opacity-50 ring-transparent hover:opacity-80"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" className="h-full w-full object-cover" loading="lazy" draggable={false} />
            </button>
          ))}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        Picture {index + 1} of {count}
      </p>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
