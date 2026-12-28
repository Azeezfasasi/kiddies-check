"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import axios from "axios";
import toast from "react-hot-toast";
import { Building2, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { btn, inputClass } from "@/components/dashboard-ui";
import { Modal } from "@/components/payroll/PayrollUi";
import { LIMITS, LOGO_MAX_BYTES, LOGO_TYPES, SCHOOL_MODELS, SCHOOL_TYPES } from "@/utils/schoolDetails";

export type SchoolRow = {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  location?: string;
  model?: string;
  schoolType?: string;
  website?: string;
  description?: string;
  logo?: string;
  numberOfTeachers?: number;
  numberOfStudents?: number;
  principal?: { firstName?: string; lastName?: string; schoolLogo?: string } | null;
};

type Form = { name: string; email: string; phone: string; location: string; model: string; schoolType: string; website: string; description: string; numberOfTeachers: string; numberOfStudents: string };

const fromSchool = (s: SchoolRow | null): Form => ({
  name: s?.name || "",
  email: s?.email || "",
  phone: s?.phone || "",
  location: s?.location || "",
  model: s?.model || "",
  schoolType: s?.schoolType || "",
  website: s?.website || "",
  description: s?.description || "",
  numberOfTeachers: s?.numberOfTeachers ? String(s.numberOfTeachers) : "",
  numberOfStudents: s?.numberOfStudents ? String(s.numberOfStudents) : "",
});

const readFile = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Couldn't read the picture"));
    r.readAsDataURL(file);
  });

function Field({ label, hint, children, wide = false }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-sm font-medium text-kc-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

/**
 * Add a school, or edit all of a school's details and its logo (KiddiesCheck admins). The logo is
 * sent with the save and stored in Cloudinary; the school leader's profile gets the same logo.
 */
export default function SchoolDetailsModal({ school, token, onClose, onSaved }: { school: SchoolRow | null; token: string | null; onClose: () => void; onSaved: (name: string) => void }) {
  const editing = !!school;
  const [form, setForm] = useState<Form>(() => fromSchool(school));
  const current = school?.logo || school?.principal?.schoolLogo || "";
  // undefined: unchanged; "": removed; data URL: a new logo
  const [logo, setLogo] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setForm(fromSchool(school)), [school]);

  const shown = logo === undefined ? current : logo;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return toast.error("The logo must be a PNG, JPEG or WebP picture");
    if (file.size > LOGO_MAX_BYTES) return toast.error("The logo must be 2 MB or smaller");
    try {
      setLogo(await readFile(file));
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...form, ...(logo !== undefined ? { logo } : {}) };
      const headers = { Authorization: `Bearer ${token}` };
      if (editing) await axios.put(`/api/schools/${school!._id}`, body, { headers });
      else await axios.post("/api/schools", body, { headers });
      onSaved(form.name.trim() || "School");
    } catch (err) {
      const r = (err as { response?: { data?: { error?: string; message?: string } } }).response?.data;
      toast.error(r?.error || r?.message || `Couldn't ${editing ? "save" : "add"} the school`);
    } finally {
      setBusy(false);
    }
  };

  const leader = school?.principal ? `${school.principal.firstName || ""} ${school.principal.lastName || ""}`.trim() : "";

  return (
    <Modal
      wide
      icon={Building2}
      title={editing ? "Edit school" : "Add a school"}
      subtitle={editing ? `${school!.name}${leader ? ` · School leader: ${leader}` : ""}` : "Schools added here are approved straight away"}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="school-details" className={btn.primary} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {editing ? "Save changes" : "Add school"}
          </button>
        </>
      }
    >
      <form id="school-details" onSubmit={save} className="space-y-5">
        <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {shown ? (
              <Image src={shown} alt={`${form.name || "School"} logo`} fill sizes="80px" className="object-contain p-1" unoptimized={shown.startsWith("data:")} />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-slate-300"><Building2 className="h-8 w-8" aria-hidden="true" /></span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-kc-ink">School logo</p>
            <p className="text-xs text-slate-500">PNG, JPEG or WebP, up to 2 MB. A square picture looks best. It shows on report cards, the school switcher and the school leader&apos;s profile.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={btn.secondary} onClick={() => fileRef.current?.click()} disabled={busy}>
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                {shown ? "Change logo" : "Upload logo"}
              </button>
              {shown && (
                <button type="button" className={btn.ghost} onClick={() => setLogo(current ? "" : undefined)} disabled={busy}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Remove
                </button>
              )}
              {logo !== undefined && current && (
                <button type="button" className={btn.ghost} onClick={() => setLogo(undefined)} disabled={busy}>Undo</button>
              )}
            </div>
            <input ref={fileRef} type="file" accept={LOGO_TYPES.join(",")} className="sr-only" onChange={pick} aria-label="Choose a logo picture" tabIndex={-1} />
          </div>
        </section>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="School name *">
            <input className={inputClass} value={form.name} onChange={set("name")} maxLength={LIMITS.name} required />
          </Field>
          <Field label="School email *" hint="Each school needs its own email. Parents' replies to school emails go here.">
            <input type="email" className={inputClass} value={form.email} onChange={set("email")} maxLength={LIMITS.email} required />
          </Field>
          <Field label="Phone">
            <input type="tel" className={inputClass} value={form.phone} onChange={set("phone")} maxLength={LIMITS.phone} />
          </Field>
          <Field label="Location" hint="Town or address">
            <input className={inputClass} value={form.location} onChange={set("location")} maxLength={LIMITS.location} />
          </Field>
          <Field label="School model">
            <select className={inputClass} value={form.model} onChange={set("model")}>
              <option value="">Not set</option>
              {SCHOOL_MODELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="School type">
            <select className={inputClass} value={form.schoolType} onChange={set("schoolType")}>
              <option value="">Not set</option>
              {SCHOOL_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Number of teachers" hint="As the school reported it">
            <input type="number" inputMode="numeric" min={0} max={LIMITS.people} step={1} className={inputClass} value={form.numberOfTeachers} onChange={set("numberOfTeachers")} />
          </Field>
          <Field label="Number of students" hint="As the school reported it">
            <input type="number" inputMode="numeric" min={0} max={LIMITS.people} step={1} className={inputClass} value={form.numberOfStudents} onChange={set("numberOfStudents")} />
          </Field>
          <Field label="Website (optional)" wide>
            <input type="text" inputMode="url" className={inputClass} value={form.website} onChange={set("website")} maxLength={LIMITS.website} placeholder="www.example.com" />
          </Field>
          <Field label="Description" wide>
            <textarea className={inputClass} rows={3} value={form.description} onChange={set("description")} maxLength={LIMITS.description} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
