"use client";

import { useEffect, useRef, useState } from "react";
import { Download, IdCard, Loader2, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn } from "@/components/dashboard-ui";

type School = { name?: string; logo?: string; phone?: string; location?: string };

/** The school year a date falls in, e.g. 2026/2027 (sessions start in September). */
function sessionOf(d = new Date()) {
  const y = d.getFullYear();
  return d.getMonth() >= 8 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
}

const fmtDob = (date?: string) => {
  if (!date) return "—";
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

// The preview and the downloaded image (drawn by drawCard) share these colours and font.
const CARD_FONT = "system-ui, -apple-system, \"Segoe UI\", Roboto, Arial, sans-serif";
const C = { ink: "#13224d", navy: "#1e3a8a", blue: "#2f6fd6", sky: "#e8f1fd", sun: "#fbb315", muted: "#64748b", line: "#e2e8f0" };

type CardData = {
  schoolName: string;
  schoolLogo: string;
  name: string;
  initials: string;
  className: string;
  details: [string, string][];
  photo?: string;
  qr?: string;
  session: string;
  footer: string;
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("/")) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shorten text with an ellipsis until it fits. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > max && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draws the card straight onto a canvas (same layout as the preview), so the saved image is
 * sharp and exact. 324 × 514 points, the shape of a 54 × 86 mm ID card.
 */
async function drawCard(d: CardData, scale = 3) {
  const W = 324;
  const H = 514;
  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  ctx.scale(scale, scale);
  const font = (weight: number, size: number) => `${weight} ${size}px ${CARD_FONT}`;
  const spaced = (px: number) => {
    // Letter spacing where the browser supports it
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`;
  };
  const [logo, photo, qr] = await Promise.all([loadImage(d.schoolLogo), d.photo ? loadImage(d.photo) : null, d.qr ? loadImage(d.qr) : null]);

  // Card shape
  roundRect(ctx, 0, 0, W, H, 22);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // Band
  const band = ctx.createLinearGradient(0, 0, W, 150);
  band.addColorStop(0, C.navy);
  band.addColorStop(0.55, "#24479f");
  band.addColorStop(1, C.blue);
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, W, 150);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, 150);
  ctx.clip();
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath();
  ctx.arc(284, 30, 80, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(251,179,21,0.18)";
  ctx.beginPath();
  ctx.arc(40, 140, 70, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Logo and school name
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, 18, 16, 36, 36, 10);
  ctx.fill();
  if (logo) {
    const k = Math.min(30 / logo.width, 30 / logo.height);
    const w = logo.width * k;
    const h = logo.height * k;
    ctx.drawImage(logo, 36 - w / 2, 34 - h / 2, w, h);
  }
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = font(700, 14);
  spaced(0);
  ctx.fillText(fit(ctx, d.schoolName, 240), 64, 27);
  ctx.font = font(600, 9);
  spaced(2);
  ctx.globalAlpha = 0.75;
  ctx.fillText("STUDENT ACCESS CARD", 64, 43);
  ctx.globalAlpha = 1;
  spaced(0);

  // Photo
  ctx.save();
  ctx.shadowColor = "rgba(19,34,77,0.35)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, 108, 92, 108, 108, 26);
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, 112, 96, 100, 100, 22);
  ctx.clip();
  if (photo) {
    const k = Math.max(100 / photo.width, 100 / photo.height);
    const w = photo.width * k;
    const h = photo.height * k;
    ctx.drawImage(photo, 162 - w / 2, 146 - h / 2, w, h);
  } else {
    const g = ctx.createLinearGradient(112, 96, 212, 196);
    g.addColorStop(0, C.sky);
    g.addColorStop(1, "#cfe0fb");
    ctx.fillStyle = g;
    ctx.fillRect(112, 96, 100, 100);
    ctx.fillStyle = C.navy;
    ctx.font = font(700, 34);
    ctx.textAlign = "center";
    ctx.fillText(d.initials || "?", 162, 147);
  }
  ctx.restore();

  // Name and class
  ctx.textAlign = "center";
  ctx.fillStyle = C.ink;
  ctx.font = font(800, d.name.length > 22 ? 17 : 21);
  ctx.fillText(fit(ctx, d.name, 284), W / 2, 226);
  ctx.font = font(700, 11);
  spaced(0.4);
  const pillW = ctx.measureText(d.className).width + 22;
  ctx.fillStyle = C.sky;
  roundRect(ctx, W / 2 - pillW / 2, 245, pillW, 23, 11.5);
  ctx.fill();
  ctx.fillStyle = C.navy;
  ctx.fillText(d.className, W / 2, 257);
  spaced(0);

  // Details row
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(20, 282.5);
  ctx.lineTo(304, 282.5);
  ctx.moveTo(20, 335.5);
  ctx.lineTo(304, 335.5);
  const col = 284 / 3;
  ctx.moveTo(20 + col, 282);
  ctx.lineTo(20 + col, 335);
  ctx.moveTo(20 + col * 2, 282);
  ctx.lineTo(20 + col * 2, 335);
  ctx.stroke();
  d.details.forEach(([label, value], i) => {
    const cx = 20 + col * i + col / 2;
    ctx.fillStyle = C.muted;
    ctx.font = font(700, 8.5);
    spaced(1.2);
    ctx.fillText(label.toUpperCase(), cx, 298);
    spaced(0);
    ctx.fillStyle = C.ink;
    ctx.font = i === 0 ? `700 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` : font(700, 11.5);
    ctx.fillText(fit(ctx, value, col - 6), cx, 316);
  });

  // QR code and its note
  ctx.strokeStyle = C.line;
  roundRect(ctx, 20.5, 349.5, 104, 104, 14);
  ctx.stroke();
  if (qr) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, 25, 354, 95, 95);
    ctx.imageSmoothingEnabled = true;
  }
  ctx.textAlign = "left";
  ctx.font = font(400, 10.5);
  const note = wrap(ctx, "Show this code when attendance is taken.", 166);
  const blockH = 16 + note.length * 14.7 + 8 + 12;
  let y = 401 - blockH / 2 + 8;
  ctx.fillStyle = C.ink;
  ctx.font = font(700, 12);
  ctx.fillText("Scan for attendance", 138, y);
  y += 8 + 14.7 / 2 + 3;
  ctx.fillStyle = C.muted;
  ctx.font = font(400, 10.5);
  for (const line of note) {
    ctx.fillText(line, 138, y);
    y += 14.7;
  }
  y += 6;
  ctx.fillStyle = C.navy;
  ctx.font = font(700, 9);
  spaced(1.1);
  ctx.fillText(`SESSION ${d.session}`, 138, y);
  spaced(0);

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = C.muted;
  ctx.font = font(400, 9.5);
  ctx.fillText(fit(ctx, d.footer, 288), W / 2, 491);
  const stripe = ctx.createLinearGradient(0, 0, W, 0);
  stripe.addColorStop(0, C.navy);
  stripe.addColorStop(0.6, C.blue);
  stripe.addColorStop(1, C.sun);
  ctx.fillStyle = stripe;
  ctx.fillRect(0, H - 8, W, 8);
  ctx.restore();
  return canvas;
}

export default function AccessCard({ student, schoolName, schoolId, userId, onClose }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [qrCode, setQrCode] = useState("");
  const [qrFailed, setQrFailed] = useState(false);
  const [school, setSchool] = useState<School>({ name: schoolName });
  const [isDownloading, setIsDownloading] = useState(false);

  useEffect(() => {
    fetch(`/api/teacher/students/${student._id}/qrcode?schoolId=${schoolId}`, { headers: { "x-user-id": userId || "" } })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => (d.qrCodeDataUrl ? setQrCode(d.qrCodeDataUrl) : setQrFailed(true)))
      .catch(() => setQrFailed(true));
    if (schoolId) {
      fetch(`/api/schools/${schoolId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d?.school && setSchool((s) => ({ ...s, ...d.school, name: d.school.name || s.name })))
        .catch(() => {});
    }
  }, [student._id, schoolId, userId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const name = `${student.firstName || ""} ${student.lastName || ""}`.trim() || student.name || "Student";
  const initials = `${student.firstName?.[0] || ""}${student.lastName?.[0] || ""}`.toUpperCase();
  const className = student.className || student.class?.name || student.gradeLevel || "—";
  const gender = student.gender ? student.gender[0].toUpperCase() + student.gender.slice(1) : "—";
  const session = sessionOf();
  const footerText = [school.location, school.phone].filter(Boolean).join(" · ") || "If found, please return to the school.";

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      const canvas = await drawCard({
        schoolName: school.name || "School",
        schoolLogo: school.logo || "/icon-192x192.png",
        name,
        initials,
        className,
        details: [
          ["ID number", student.enrollmentNo || "—"],
          ["Born", fmtDob(student.dateOfBirth)],
          ["Gender", gender],
        ],
        photo: student.picture || undefined,
        qr: qrCode || undefined,
        session,
        footer: footerText,
      });
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `access-card-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast.success("Card downloaded");
    } catch {
      toast.error("Couldn't download the card. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[999999] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="card-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="kc-anim-drop relative flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20">
              <IdCard className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="card-title" className="font-display text-xl font-semibold text-kc-ink">
                Access card
              </h2>
              <p className="text-sm text-slate-500">Print it or save it to a phone. The QR code marks attendance.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-1 justify-center overflow-y-auto bg-[radial-gradient(circle_at_top,#e8f1fd,#f8fafc_60%)] px-4 py-6">
          {/* The card: ID-card proportions (54 × 86 mm) */}
          <div
            ref={cardRef}
            style={{ width: 324, height: 514, borderRadius: 22, background: "#ffffff", overflow: "hidden", position: "relative", display: "flex", flexDirection: "column", boxShadow: "0 20px 45px -15px rgba(19,34,77,0.35)", fontFamily: CARD_FONT }}
          >
            {/* Top band */}
            <div style={{ position: "relative", height: 150, flexShrink: 0, overflow: "hidden", background: `linear-gradient(135deg, ${C.navy} 0%, #24479f 55%, ${C.blue} 100%)`, color: "#fff", padding: "16px 18px" }}>
              <div style={{ position: "absolute", right: -40, top: -50, width: 160, height: 160, borderRadius: "50%", background: "rgba(255,255,255,0.08)" }} />
              <div style={{ position: "absolute", left: -30, bottom: -60, width: 140, height: 140, borderRadius: "50%", background: "rgba(251,179,21,0.18)" }} />
              <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- school logo or the KiddiesCheck mark */}
                  <img src={school.logo || "/icon-192x192.png"} alt="" crossOrigin="anonymous" style={{ width: 30, height: 30, objectFit: "contain" }} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <p style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.3, maxWidth: 230 }}>{school.name || "School"}</p>
                  <p style={{ fontSize: 9, letterSpacing: "0.22em", fontWeight: 600, opacity: 0.75, marginTop: 2 }}>STUDENT ACCESS CARD</p>
                </div>
              </div>
            </div>

            {/* Photo, overlapping the band */}
            <div style={{ position: "absolute", top: 92, left: 0, right: 0, display: "flex", justifyContent: "center" }}>
              <div style={{ width: 108, height: 108, borderRadius: 26, padding: 4, background: "#fff", boxShadow: "0 8px 20px -6px rgba(19,34,77,0.35)" }}>
                {student.picture ? (
                  <div style={{ width: "100%", height: "100%", borderRadius: 22, backgroundImage: `url("${student.picture}")`, backgroundSize: "cover", backgroundPosition: "center", backgroundColor: C.sky }} role="img" aria-label={`Photo of ${name}`} />
                ) : (
                  <div style={{ width: "100%", height: "100%", borderRadius: 22, background: `linear-gradient(135deg, ${C.sky}, #cfe0fb)`, color: C.navy, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34, fontWeight: 700 }}>{initials || "?"}</div>
                )}
              </div>
            </div>

            {/* Body */}
            <div style={{ padding: "62px 20px 0", textAlign: "center" }}>
              <p id="card-name" style={{ fontSize: name.length > 22 ? 17 : 21, fontWeight: 800, color: C.ink, lineHeight: 1.3 }}>{name}</p>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 6, padding: "3px 10px", borderRadius: 999, background: C.sky, color: C.navy, fontSize: 11, fontWeight: 700, letterSpacing: "0.04em" }}>{className}</div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", marginTop: 14, borderTop: `1px solid ${C.line}`, borderBottom: `1px solid ${C.line}` }}>
                {[
                  ["ID number", student.enrollmentNo || "—"],
                  ["Born", fmtDob(student.dateOfBirth)],
                  ["Gender", gender],
                ].map(([label, value], i) => (
                  <div key={label} style={{ padding: "9px 4px", borderLeft: i ? `1px solid ${C.line}` : "none" }}>
                    <p style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: "0.14em", color: C.muted, textTransform: "uppercase" }}>{label}</p>
                    <p style={{ fontSize: i === 0 ? 10.5 : 11.5, fontWeight: 700, color: C.ink, marginTop: 3, fontFamily: i === 0 ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "inherit", whiteSpace: "nowrap" }}>{value}</p>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14, textAlign: "left" }}>
                <div style={{ width: 104, height: 104, flexShrink: 0, borderRadius: 14, border: `1px solid ${C.line}`, padding: 5, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  {qrCode ? (
                    // eslint-disable-next-line @next/next/no-img-element -- generated QR data URL
                    <img src={qrCode} alt="Attendance QR code" style={{ width: "100%", height: "100%", imageRendering: "pixelated" }} />
                  ) : qrFailed ? (
                    <span style={{ fontSize: 10, color: C.muted, textAlign: "center" }}>QR code unavailable</span>
                  ) : (
                    <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-hidden="true" />
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <p style={{ fontSize: 12, fontWeight: 700, color: C.ink }}>Scan for attendance</p>
                  <p style={{ fontSize: 10.5, color: C.muted, marginTop: 3, lineHeight: 1.4 }}>Show this code when attendance is taken.</p>
                  <p style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.12em", color: C.navy, marginTop: 8 }}>SESSION {session}</p>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div style={{ marginTop: "auto" }}>
              <div style={{ padding: "8px 18px", textAlign: "center", fontSize: 9.5, color: C.muted, lineHeight: 1.35 }}>
                {footerText}
              </div>
              <div style={{ height: 8, background: `linear-gradient(90deg, ${C.navy} 0%, ${C.blue} 60%, ${C.sun} 100%)` }} />
            </div>
          </div>
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Close
          </button>
          <button type="button" onClick={handleDownload} disabled={isDownloading || (!qrCode && !qrFailed)} className={btn.primary}>
            {isDownloading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
            {isDownloading ? "Preparing…" : "Download card"}
          </button>
        </div>
      </div>
    </div>
  );
}
