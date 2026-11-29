"use client";

import { useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { ImageUp, Loader2, PenLine, Stamp, Trash2 } from "lucide-react";
import { inputClass } from "@/components/dashboard-ui";
import SignaturePad from "@/components/dashboard-components/report-cards/SignaturePad";
import { SIGNOFF_TITLES, signoffProblems, type ReportCardSignoff } from "@/utils/reportCardSignoff";

const MAX_BYTES = 2 * 1024 * 1024;

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed ${
        checked ? "bg-kc-leaf" : "bg-slate-300"
      }`}
    >
      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  );
}

const label = "mb-1.5 block text-sm font-medium text-slate-700";
const hint = "mt-1 text-xs text-slate-500";
const chip =
  "inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-kc-navy transition hover:border-kc-navy/30 disabled:cursor-not-allowed disabled:opacity-60";

/** Head teacher's sign-off: printed on report cards in place of a handwritten signature. */
export default function SignoffEditor({
  value,
  onChange,
  canEdit,
  schoolId,
  onUploadingChange,
}: {
  value: ReportCardSignoff;
  onChange: (next: ReportCardSignoff) => void;
  canEdit: boolean;
  schoolId: string;
  /** Lets the page hold Save until an image has finished uploading. */
  onUploadingChange?: (busy: boolean) => void;
}) {
  const [uploading, setUploadingState] = useState<"" | "signature" | "stamp">("");
  const setUploading = (v: "" | "signature" | "stamp") => {
    setUploadingState(v);
    onUploadingChange?.(!!v);
  };
  const [drawing, setDrawing] = useState(false);
  const signatureInput = useRef<HTMLInputElement>(null);
  const stampInput = useRef<HTMLInputElement>(null);
  // Uploads finish later; merge into the latest values, not the ones from when they started
  const latest = useRef(value);
  latest.current = value;

  const set = <K extends keyof ReportCardSignoff>(key: K, v: ReportCardSignoff[K]) => onChange({ ...value, [key]: v });

  const upload = async (kind: "signature" | "stamp", file: Blob, name = `${kind}.png`) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return toast.error("Use a PNG, JPG or WebP image");
    if (file.size > MAX_BYTES) return toast.error("The image is too large. Keep it under 2 MB.");
    setUploading(kind);
    try {
      const form = new FormData();
      form.append("schoolId", schoolId);
      form.append("kind", kind);
      form.append("file", file, name);
      const res = await fetch("/api/report-cards/settings/image", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "Couldn't upload the image");
      onChange({ ...latest.current, [kind === "stamp" ? "stampUrl" : "signatureUrl"]: data.url });
      setDrawing(false);
      toast.success(kind === "stamp" ? "Stamp added. Save settings to keep it." : "Signature added. Save settings to keep it.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't upload the image");
    } finally {
      setUploading("");
    }
  };

  const onFile = (kind: "signature" | "stamp") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) upload(kind, file, file.name);
  };

  const problems = signoffProblems(value);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <section className="mb-6 rounded-2xl border border-slate-200/70 bg-white shadow-sm" aria-labelledby="signoff-title">
      <div className="flex items-start justify-between gap-4 p-4 sm:p-5">
        <div>
          <h2 id="signoff-title" className="font-display text-lg font-semibold text-kc-ink">
            Head teacher&apos;s sign-off
          </h2>
          <p className="mt-0.5 max-w-2xl text-sm text-slate-500">
            Print the signature, stamp and date on every published report card, so cards don&apos;t need to be printed and signed by hand. All card types use
            it.
          </p>
        </div>
        <Switch checked={value.enabled} onChange={(v) => set("enabled", v)} label="Print the sign-off on report cards" disabled={!canEdit} />
      </div>

      {value.enabled && (
        <div className="grid gap-5 border-t border-slate-100 p-4 sm:p-5 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="signoff-name" className={label}>
                  Name of signer
                </label>
                <input
                  id="signoff-name"
                  value={value.name}
                  onChange={(e) => set("name", e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g. Mrs. A. Okafor"
                  maxLength={120}
                  aria-invalid={!value.name}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="signoff-title-input" className={label}>
                  Title
                </label>
                <input
                  id="signoff-title-input"
                  list="signoff-titles"
                  value={value.title}
                  onChange={(e) => set("title", e.target.value)}
                  disabled={!canEdit}
                  placeholder="Head Teacher"
                  maxLength={60}
                  className={inputClass}
                />
                <datalist id="signoff-titles">
                  {SIGNOFF_TITLES.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="signoff-date" className={label}>
                  Date signed
                </label>
                <input id="signoff-date" type="date" value={value.signedDate} onChange={(e) => set("signedDate", e.target.value)} disabled={!canEdit} className={inputClass} />
                <p className={hint}>Leave empty to use the day each card is published.</p>
              </div>
              <div>
                <label htmlFor="signoff-next-term" className={label}>
                  Next term begins
                </label>
                <input
                  id="signoff-next-term"
                  type="date"
                  min={today}
                  value={value.nextTermBegins}
                  onChange={(e) => set("nextTermBegins", e.target.value)}
                  disabled={!canEdit}
                  className={inputClass}
                />
                <p className={hint}>Fills in &ldquo;Please return this card on …&rdquo;.</p>
              </div>
            </div>

            <div>
              <label htmlFor="signoff-comment" className={label}>
                Head teacher&apos;s comment <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <textarea
                id="signoff-comment"
                rows={2}
                value={value.comment}
                onChange={(e) => set("comment", e.target.value)}
                disabled={!canEdit}
                maxLength={500}
                placeholder="e.g. A good term. Keep up the hard work."
                className={inputClass}
              />
              <p className={hint}>Printed on every card. Leave empty to keep a blank line for a handwritten comment.</p>
            </div>
          </div>

          <div className="space-y-4">
            {/* Signature */}
            <div>
              <p className={label}>Signature</p>
              {drawing ? (
                <SignaturePad busy={uploading === "signature"} onCancel={() => setDrawing(false)} onDone={(png) => upload("signature", png, "signature.png")} />
              ) : (
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center">
                  <div className="flex h-20 w-full shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white sm:w-48">
                    {value.signatureUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={value.signatureUrl} alt="Current signature" className="max-h-16 max-w-[11rem] object-contain" />
                    ) : (
                      <span className="text-xs text-slate-400">No signature yet</span>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setDrawing(true)} disabled={!!uploading} className={chip}>
                        <PenLine className="h-4 w-4" aria-hidden="true" /> Draw
                      </button>
                      <button type="button" onClick={() => signatureInput.current?.click()} disabled={!!uploading} className={chip}>
                        {uploading === "signature" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImageUp className="h-4 w-4" aria-hidden="true" />} Upload
                      </button>
                      {value.signatureUrl && (
                        <button type="button" onClick={() => set("signatureUrl", "")} disabled={!!uploading} className={`${chip} text-red-600`}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
                        </button>
                      )}
                      <input ref={signatureInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onFile("signature")} />
                    </div>
                  )}
                </div>
              )}
              <p className={hint}>Draw it here, or upload a photo of it signed on plain white paper. A PNG with a see-through background looks best.</p>
            </div>

            {/* Stamp */}
            <div>
              <p className={label}>
                School stamp <span className="font-normal text-slate-400">(optional)</span>
              </p>
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center">
                <div className="flex h-20 w-full shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white sm:w-48">
                  {value.stampUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={value.stampUrl} alt="Current school stamp" className="max-h-16 max-w-[11rem] object-contain" />
                  ) : (
                    <Stamp className="h-6 w-6 text-slate-300" aria-hidden="true" />
                  )}
                </div>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => stampInput.current?.click()} disabled={!!uploading} className={chip}>
                      {uploading === "stamp" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ImageUp className="h-4 w-4" aria-hidden="true" />} Upload
                    </button>
                    {value.stampUrl && (
                      <button type="button" onClick={() => set("stampUrl", "")} disabled={!!uploading} className={`${chip} text-red-600`}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
                      </button>
                    )}
                    <input ref={stampInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={onFile("stamp")} />
                  </div>
                )}
              </div>
            </div>

            {problems.length > 0 && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
                Add {problems.join(" and ")} before saving.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
