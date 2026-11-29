"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { btn } from "@/components/dashboard-ui";

const WIDTH = 600;
const HEIGHT = 220;

/** Crop the drawing to its ink, with a little margin, on a transparent background. */
function trimmedPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const ctx = canvas.getContext("2d");
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let top = height, left = width, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 10) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return Promise.resolve(null);
  const pad = 8;
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  right = Math.min(width - 1, right + pad);
  bottom = Math.min(height - 1, bottom + pad);
  const out = document.createElement("canvas");
  out.width = right - left + 1;
  out.height = bottom - top + 1;
  out.getContext("2d").drawImage(canvas, left, top, out.width, out.height, 0, 0, out.width, out.height);
  return new Promise((resolve) => out.toBlob(resolve, "image/png"));
}

/** Sign with a finger, stylus or mouse. Calls onDone with a PNG of the signature. */
export default function SignaturePad({ onDone, onCancel, busy = false }: { onDone: (png: Blob) => void; onCancel: () => void; busy?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = "#0b1f4d";
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * WIDTH, y: ((e.clientY - rect.top) / rect.height) * HEIGHT };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    canvasRef.current.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = point(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.beginPath();
    ctx.arc(last.current.x, last.current.y, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = "#0b1f4d";
    ctx.fill();
    setHasInk(true);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const p = point(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };

  const end = () => {
    drawing.current = false;
    last.current = null;
  };

  const clear = () => {
    canvasRef.current.getContext("2d").clearRect(0, 0, WIDTH, HEIGHT);
    setHasInk(false);
  };

  const done = async () => {
    const png = await trimmedPng(canvasRef.current);
    if (png) onDone(png);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="mb-2 text-xs text-slate-500">Sign inside the box with your finger, a stylus or the mouse.</p>
      <div className="relative overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white">
        <canvas
          ref={canvasRef}
          width={WIDTH}
          height={HEIGHT}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className="block aspect-[600/220] w-full cursor-crosshair touch-none"
          aria-label="Signature drawing area"
        />
        <div className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-slate-300" aria-hidden="true" />
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={clear} disabled={!hasInk || busy} className={btn.ghost}>
          <Eraser className="h-4 w-4" aria-hidden="true" /> Clear
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={btn.secondary}>
          Cancel
        </button>
        <button type="button" onClick={done} disabled={!hasInk || busy} className={btn.primary}>
          {busy ? "Saving…" : "Use this signature"}
        </button>
      </div>
    </div>
  );
}
