"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Building2, FileDown, HeartPulse, Info, Loader2, Lock, PhoneOff, Phone, Users } from "lucide-react";
import toast from "react-hot-toast";
import { EmptyState, LoadingBlock, PageHeader, SearchInput, StatTile, btn, inputClass } from "@/components/dashboard-ui";
import { api } from "@/components/payroll/PayrollUi";
import HealthRecordModal from "@/components/health/HealthRecordModal";
import SickBayLog from "@/components/health/SickBayLog";
import { telHref, type HealthLevel } from "@/utils/health";
import { downloadHealthSheetPdf, type SheetPupil } from "@/utils/healthSheet";

type Pupil = {
  id: string;
  name: string;
  picture: string;
  classId: string;
  className: string;
  hasRecord: boolean;
  level: HealthLevel;
  highlights: string[];
  hasProfileNotes: boolean;
  contacts: { name: string; relationship: string; phone: string }[];
  guardian: { name: string; relationship: string; phone: string } | null;
  missingContacts: boolean;
};
type Data = {
  who: "admin" | "leader" | "specialist" | "teacher" | "parent";
  canEdit: boolean;
  hint: string;
  classes: { id: string; name: string }[];
  pupils: Pupil[];
  counts: { total: number; severe: number; needs: number; missingContacts: number };
};
type Show = "all" | "needs" | "severe" | "no-contact";

const PAGE = 60;
const ORDER: Record<HealthLevel, number> = { severe: 0, alert: 1, none: 2 };

function Badge({ p }: { p: Pupil }) {
  if (p.level === "severe")
    return <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800"><AlertTriangle className="h-3 w-3" aria-hidden="true" />Severe allergy</span>;
  if (p.level === "alert") return <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"><HeartPulse className="h-3 w-3" aria-hidden="true" />Health needs</span>;
  if (!p.hasRecord) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{p.hasProfileNotes ? "Profile notes only" : "No record yet"}</span>;
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Nothing to note</span>;
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

export default function HealthRecordsPage() {
  const [schoolId, setSchoolId] = useState<string | null | undefined>(undefined);
  const [role, setRole] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [classId, setClassId] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [tab, setTab] = useState<"pupils" | "sickbay">("pupils");

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId"));
    setRole(localStorage.getItem("userRole") || "");
    // Opened from a "health record updated" alert: go straight to that pupil
    const pupil = new URLSearchParams(window.location.search).get("pupil");
    if (pupil && /^[a-f\d]{24}$/i.test(pupil)) setOpen(pupil);
    if (new URLSearchParams(window.location.search).get("tab") === "sickbay") setTab("sickbay");
  }, []);

  const load = useCallback(async () => {
    try {
      const d = (await api(`/api/health${schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : ""}`, "GET")) as Data;
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [schoolId]);
  useEffect(() => {
    if (schoolId !== undefined && (schoolId || role === "parent")) load();
  }, [schoolId, role, load]);
  useEffect(() => setLimit(PAGE), [query, classId, show]);

  const shown = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.pupils
      .filter((p) => (!classId || p.classId === classId) && (!q || p.name.toLowerCase().includes(q) || p.highlights.some((h) => h.toLowerCase().includes(q))))
      .filter((p) => (show === "needs" ? p.level !== "none" : show === "severe" ? p.level === "severe" : show === "no-contact" ? p.missingContacts : true))
      .sort((a, b) => ORDER[a.level] - ORDER[b.level] || a.name.localeCompare(b.name));
  }, [data, query, classId, show]);

  if (schoolId === undefined) return <LoadingBlock label="Loading health records…" />;
  if (!schoolId && role !== "parent") return <EmptyState icon={Building2} title="Choose a school first" text="Pick a school from the school switcher at the top of the page." />;
  if (error) return <EmptyState icon={Lock} title="Health records aren't available" text={error} />;
  if (!data) return <LoadingBlock label="Loading health records…" />;

  const parent = data.who === "parent";
  const c = data.counts;
  // The sheet is for one class: the one chosen, or the only one
  const sheetClass = classId ? data.classes.find((k) => k.id === classId) : data.classes.length === 1 ? data.classes[0] : null;
  const printSheet = async () => {
    if (!sheetClass || !schoolId) return;
    setPrinting(true);
    try {
      const d = (await api(`/api/health/sheet?schoolId=${encodeURIComponent(schoolId)}&classId=${sheetClass.id}`, "GET")) as { school: string; className: string; pupils: SheetPupil[] };
      await downloadHealthSheetPdf({ school: d.school, className: d.className, printedAt: new Date(), pupils: d.pupils });
    } catch (e) {
      toast.error((e as Error).message || "Couldn't make the health sheet");
    } finally {
      setPrinting(false);
    }
  };
  const subtitle = parent
    ? data.canEdit
      ? "Your children's allergies, medical conditions and emergency contacts. Keep them up to date: the school is told when you change something."
      : "Your children's allergies, medical conditions and emergency contacts, as the school has them. Please tell the school about any changes."
    : data.who === "teacher"
      ? "Pupils in the classes you lead and the subjects you teach. Open a pupil to see the full record."
      : "Allergies, medical conditions and emergency contacts for every pupil. Open a pupil to see or change the record.";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Pupil care"
        title="Health records"
        subtitle={subtitle}
        actions={
          !parent && c.total > 0 ? (
            <button
              type="button"
              className={btn.secondary}
              onClick={printSheet}
              disabled={!sheetClass || printing}
              title={sheetClass ? `Print the health sheet for ${sheetClass.name}` : "Choose a class first"}
            >
              {printing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileDown className="h-4 w-4" aria-hidden="true" />}
              {sheetClass ? `Health sheet: ${sheetClass.name}` : "Health sheet (choose a class)"}
            </button>
          ) : undefined
        }
      />

      {data.hint && (
        <p className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {data.hint}
        </p>
      )}

      {!parent && c.total > 0 && (
        <div className="flex gap-1 rounded-xl bg-white p-1 ring-1 ring-slate-200 sm:w-fit" role="tablist" aria-label="Health records views">
          {([["pupils", "Pupils"], ["sickbay", "Sick bay log"]] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === k ? "bg-kc-navy text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {tab === "sickbay" && !parent && schoolId ? (
        <SickBayLog schoolId={schoolId} classes={data.classes} pupils={data.pupils} onOpenPupil={setOpen} />
      ) : (
        <>
      {!parent && c.total > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile icon={AlertTriangle} label="Severe allergies" value={c.severe} tone="coral" note="Pupils" index={0} />
          <StatTile icon={HeartPulse} label="With health needs" value={c.needs} tone="sun" note={`of ${c.total} pupils`} index={1} />
          <StatTile icon={PhoneOff} label="No emergency contact" value={c.missingContacts} tone="slate" note="No phone number anywhere" index={2} />
          <StatTile icon={Users} label="Pupils" value={c.total} index={3} />
        </div>
      )}

      {c.total > 0 && !parent && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SearchInput value={query} onChange={setQuery} placeholder="Search pupils or allergies" label="Search pupils" />
          {data.classes.length > 1 && (
            <select className={`${inputClass} sm:w-48`} value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class">
              <option value="">All classes</option>
              {data.classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
          )}
          <select className={`${inputClass} sm:w-56`} value={show} onChange={(e) => setShow(e.target.value as Show)} aria-label="Show">
            <option value="all">All pupils</option>
            <option value="needs">Only with health needs</option>
            <option value="severe">Only severe allergies</option>
            <option value="no-contact">No emergency contact</option>
          </select>
        </div>
      )}

      {c.total === 0 ? (
        !data.hint && <EmptyState icon={HeartPulse} title={parent ? "No children linked yet" : "No pupils yet"} text={parent ? "When the school links your child to your account, their health record shows here." : "Pupils added to the school show here."} />
      ) : shown.length === 0 ? (
        <EmptyState icon={HeartPulse} title="No pupils match" text="Try another search or filter." />
      ) : (
        <ul className="space-y-2" aria-label="Pupils">
          {shown.slice(0, limit).map((p) => {
            const calls = p.contacts.length ? p.contacts : p.guardian ? [p.guardian] : [];
            return (
              <li key={p.id} className={`rounded-2xl border bg-white p-3 sm:p-4 ${p.level === "severe" ? "border-red-200" : p.level === "alert" ? "border-amber-200" : "border-slate-200"}`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button type="button" onClick={() => setOpen(p.id)} className="flex min-w-0 flex-1 items-start gap-3 text-left" aria-label={`Open health record for ${p.name}`}>
                    {p.picture ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.picture} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-kc-sky text-sm font-semibold text-kc-navy" aria-hidden="true">{initials(p.name)}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-kc-ink">{p.name}</span>
                        <Badge p={p} />
                      </span>
                      <span className="block text-sm text-slate-500">{p.className}</span>
                      {p.highlights.length > 0 && <span className="mt-1 block text-sm text-slate-700">{p.highlights.join(" · ")}</span>}
                    </span>
                  </button>
                  <div className="flex flex-wrap gap-2 sm:justify-end">
                    {calls.map((k, i) => (
                      <a key={i} href={telHref(k.phone)} className={`${btn.secondary} !px-3 !py-2`} aria-label={`Call ${k.name}${k.relationship ? `, ${k.relationship}` : ""}, ${k.phone}`}>
                        <Phone className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                        <span className="max-w-[9rem] truncate">{k.relationship || k.name}</span>
                      </a>
                    ))}
                    {p.missingContacts && <span className="inline-flex items-center gap-1 self-center text-xs text-slate-500"><PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />No contact</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > limit && (
        <div className="flex justify-center">
          <button type="button" className={btn.secondary} onClick={() => setLimit((n) => n + PAGE)}>Show more ({shown.length - limit} left)</button>
        </div>
      )}
        </>
      )}

      {open && <HealthRecordModal studentId={open} onClose={() => setOpen(null)} onSaved={load} />}
    </div>
  );
}
