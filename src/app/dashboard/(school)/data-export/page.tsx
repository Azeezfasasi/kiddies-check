"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, Loader2, Lock, School, ShieldAlert, X } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { EmptyState, LoadingBlock, PageHeader, Panel, btn, inputClass } from "@/components/dashboard-ui";
import { headerSchoolId } from "@/components/school-setup/SchoolSetup";
import { EXPORT_GROUPS, TABS, TABS_FOR, attendanceSummary, exportFileName, type ExportGroup, type ExportSection, type Row } from "@/utils/dataExport";

const CAN_SEE = ["admin", "school-leader", "bursar"];

type Info = {
  who: "admin" | "leader" | "bursar";
  sections: ExportSection[];
  blocked: Partial<Record<ExportSection, string>>;
  schoolName: string;
  term: { name: string; from: string; to: string } | null;
  session: { name: string; from: string; to: string } | null;
  today: string;
};
type Period = "term" | "session" | "all" | "custom";
type Progress = { done: number; total: number; label: string; rows: number };

const SECTION_LABEL: Record<ExportSection, string> = {
  students: "students",
  "report-cards": "report cards",
  cbt: "CBT results",
  attendance: "student attendance",
  "staff-attendance": "staff attendance",
  payments: "payments",
  bills: "fees summary",
};

const fmtDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** School leaders, bursars and platform admins: download the school's records as one Excel file. */
export default function DataExportPage() {
  const { user, loading: authLoading } = useAuth();
  const [schoolId, setSchoolId] = useState("");
  const [ready, setReady] = useState(false);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<ExportGroup[]>([]);
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [finished, setFinished] = useState<{ file: string; rows: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const allowed = !!user && CAN_SEE.includes(user.role);

  useEffect(() => {
    setSchoolId(headerSchoolId());
    setReady(true);
  }, []);

  const load = useCallback(async () => {
    if (!schoolId) return;
    setError("");
    try {
      const res = await fetch(`/api/school/export?schoolId=${schoolId}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.message || "This page couldn't be loaded.");
      setInfo(json);
      const open = EXPORT_GROUPS.filter((g) => g.sections.every((s) => json.sections.includes(s))).map((g) => g.key);
      setPicked(open);
      setPeriod(json.session ? "session" : "all");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [schoolId]);
  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);
  // Stop fetching if the person leaves the page
  useEffect(() => () => abort.current?.abort(), []);

  const groupOpen = (g: (typeof EXPORT_GROUPS)[number]) => !!info && g.sections.every((s) => info.sections.includes(s));
  const groupBlockedReason = (g: (typeof EXPORT_GROUPS)[number]) => {
    if (!info) return "";
    const s = g.sections.find((x) => !info.sections.includes(x));
    if (!s) return "";
    return info.blocked[s] || (info.who === "bursar" ? "Bursars can download students and payments only." : "Not available.");
  };
  const openGroups = EXPORT_GROUPS.filter(groupOpen);
  const allPicked = openGroups.length > 0 && openGroups.every((g) => picked.includes(g.key));
  const needsDates = EXPORT_GROUPS.some((g) => g.dated && picked.includes(g.key));

  const range = (): { from: string; to: string } | { error: string } => {
    if (!info || period === "all") return { from: "", to: "" };
    if (period === "term" && info.term) return { from: info.term.from, to: info.term.to };
    if (period === "session" && info.session) return { from: info.session.from, to: info.session.to };
    if (period === "custom") {
      if (!from || !to) return { error: "Choose both dates." };
      if (from > to) return { error: "The start date is after the end date." };
      return { from, to };
    }
    return { from: "", to: "" };
  };
  const periodLabel = (r: { from: string; to: string }) => (!r.from && !r.to ? "All dates" : `${fmtDay(r.from)} to ${fmtDay(r.to)}`);

  const download = async () => {
    if (!info || progress) return;
    const r = range();
    if ("error" in r) {
      toast.error(r.error);
      return;
    }
    const groups = EXPORT_GROUPS.filter((g) => picked.includes(g.key));
    const sections = groups.flatMap((g) => g.sections);
    if (!sections.length) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setFinished(null);
    setProgress({ done: 0, total: sections.length + 1, label: "Starting…", rows: 0 });
    try {
      // Recorded in Logs first: who downloaded what
      const start = await fetch("/api/school/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schoolId, groups: groups.map((g) => g.key), from: r.from, to: r.to }), signal: ctrl.signal });
      const startJson = await start.json().catch(() => ({}));
      if (!start.ok || !startJson.success) throw new Error(startJson.message || "The download couldn't be started.");

      const tabs: Record<string, Row[]> = {};
      let total = 0;
      for (const [i, section] of sections.entries()) {
        const [mainTab, extraTab] = TABS_FOR[section];
        tabs[mainTab] = [];
        if (extraTab && section === "report-cards") tabs[extraTab] = [];
        let cursor = "";
        do {
          setProgress({ done: i, total: sections.length + 1, label: `Getting ${SECTION_LABEL[section]}…`, rows: tabs[mainTab].length });
          const qs = new URLSearchParams({ schoolId, section, from: r.from, to: r.to, ...(cursor ? { cursor } : {}) });
          const res = await fetch(`/api/school/export?${qs}`, { signal: ctrl.signal });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.success) throw new Error(json.message || `The ${SECTION_LABEL[section]} couldn't be downloaded.`);
          tabs[mainTab].push(...json.rows);
          if (json.extra && extraTab) tabs[extraTab].push(...json.extra);
          cursor = json.next || "";
        } while (cursor);
        if (section === "attendance") tabs["attendance-summary"] = attendanceSummary(tabs.attendance);
        total += tabs[mainTab].length;
      }

      setProgress({ done: sections.length, total: sections.length + 1, label: "Making the Excel file…", rows: total });
      const { buildWorkbook } = await import("@/utils/dataExportWorkbook");
      const order = sections.flatMap((s) => TABS_FOR[s]).filter((k) => tabs[k]);
      const wb = await buildWorkbook(
        order.map((key) => ({ key, rows: tabs[key] })),
        {
          schoolName: info.schoolName,
          downloadedBy: `${user?.firstName || ""} ${user?.lastName || ""}`.trim() || user?.email || "",
          downloadedOn: new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }),
          period: needsDates ? periodLabel(r) : "All dates",
          parts: order.map((k) => TABS[k].name),
        }
      );
      if (ctrl.signal.aborted) return;
      const buffer = await wb.xlsx.writeBuffer();
      const file = exportFileName(info.schoolName, info.today);
      const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = file;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setFinished({ file, rows: total });
      toast.success("Your Excel file is downloading");
    } catch (e) {
      if ((e as Error).name === "AbortError") toast("Download cancelled");
      else toast.error((e as Error).message || "The download didn't finish. Please try again.");
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };

  const toggle = (key: ExportGroup, on: boolean) => setPicked((p) => (on ? [...new Set([...p, key])] : p.filter((k) => k !== key)));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="School" title="Download school data" subtitle="Your school's records as one Excel file: keep a backup, or share with an inspector or auditor." />

      {authLoading || !ready ? (
        <LoadingBlock label="Loading…" />
      ) : !allowed ? (
        <EmptyState icon={Lock} title="Not available" text="Downloading school data is for school leaders and bursars." />
      ) : !schoolId ? (
        <EmptyState icon={School} title="Choose a school first" text="Pick a school in the header to download its data." />
      ) : error && !info ? (
        <EmptyState icon={Download} title="This page couldn't be loaded" text={error} action={<button type="button" onClick={load} className={btn.primary}>Try again</button>} />
      ) : !info ? (
        <LoadingBlock label="Loading…" />
      ) : (
        <div className="space-y-5">
          <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>The file contains children&rsquo;s and families&rsquo; personal information. Store it safely and share it only with people who need it. Each download is recorded in Logs.</span>
          </p>

          <Panel>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold text-kc-ink">What to download{info.schoolName ? ` for ${info.schoolName}` : ""}</h2>
              {openGroups.length > 1 && (
                <button type="button" onClick={() => setPicked(allPicked ? [] : openGroups.map((g) => g.key))} disabled={!!progress} className="text-sm font-semibold text-kc-navy underline-offset-2 hover:underline">
                  {allPicked ? "Clear all" : "Download everything"}
                </button>
              )}
            </div>
            <fieldset className="mt-3 space-y-2" disabled={!!progress}>
              <legend className="sr-only">What to download</legend>
              {EXPORT_GROUPS.map((g) => {
                const open = groupOpen(g);
                return (
                  <label key={g.key} className={`flex items-start gap-3 rounded-xl border p-3 ${open ? "cursor-pointer border-slate-200" : "border-slate-100 bg-slate-50"}`}>
                    <input type="checkbox" checked={open && picked.includes(g.key)} disabled={!open} onChange={(e) => toggle(g.key, e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[#1e3a8a]" />
                    <span className="text-sm">
                      <span className={`font-medium ${open ? "text-kc-ink" : "text-slate-500"}`}>{g.label}</span>
                      <span className="block text-slate-600">{g.description}</span>
                      {!open && <span className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><Lock className="h-3 w-3" aria-hidden="true" />{groupBlockedReason(g)}</span>}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          </Panel>

          <Panel>
            <h2 className="font-semibold text-kc-ink">Dates</h2>
            <p className="mt-1 text-sm text-slate-600">For student attendance, staff attendance and payments. Students, results and the fees summary always come in full.</p>
            <fieldset className="mt-3 grid gap-2 sm:grid-cols-2" disabled={!!progress || !needsDates}>
              <legend className="sr-only">Dates</legend>
              {(
                [
                  { key: "term", label: "This term", hint: info.term ? `${info.term.name}: ${fmtDay(info.term.from)} to ${fmtDay(info.term.to)}` : "No current term in the academic calendar", off: !info.term },
                  { key: "session", label: "This session", hint: info.session ? `${info.session.name}: ${fmtDay(info.session.from)} to ${fmtDay(info.session.to)}` : "No current session in the academic calendar", off: !info.session },
                  { key: "all", label: "All dates", hint: "Everything ever recorded", off: false },
                  { key: "custom", label: "Choose dates", hint: "Your own start and end dates", off: false },
                ] as { key: Period; label: string; hint: string; off: boolean }[]
              ).map((p) => (
                <label key={p.key} className={`flex items-start gap-3 rounded-xl border p-3 ${p.off ? "border-slate-100 bg-slate-50" : "cursor-pointer border-slate-200"} ${!needsDates ? "opacity-60" : ""}`}>
                  <input type="radio" name="period" checked={period === p.key} disabled={p.off} onChange={() => setPeriod(p.key)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#1e3a8a]" />
                  <span className="text-sm">
                    <span className="font-medium text-kc-ink">{p.label}</span>
                    <span className="block text-slate-600">{p.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {period === "custom" && needsDates && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="text-sm text-slate-700">
                  From
                  <input type="date" value={from} max={to || info.today} onChange={(e) => setFrom(e.target.value)} className={`${inputClass} mt-1`} disabled={!!progress} />
                </label>
                <label className="text-sm text-slate-700">
                  To
                  <input type="date" value={to} min={from || undefined} max={info.today} onChange={(e) => setTo(e.target.value)} className={`${inputClass} mt-1`} disabled={!!progress} />
                </label>
              </div>
            )}
          </Panel>

          <Panel>
            {progress ? (
              <div role="status" aria-live="polite">
                <div className="flex items-center justify-between gap-3">
                  <p className="flex items-center gap-2 text-sm font-medium text-kc-ink">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {progress.label}
                  </p>
                  <button type="button" onClick={() => abort.current?.abort()} className={btn.secondary}>
                    <X className="h-4 w-4" aria-hidden="true" /> Cancel
                  </button>
                </div>
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.round((progress.done / progress.total) * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Download progress">
                  <div className="h-full rounded-full bg-kc-navy transition-all" style={{ width: `${Math.max(4, Math.round((progress.done / progress.total) * 100))}%` }} />
                </div>
                <p className="mt-2 text-xs text-slate-500">{progress.rows ? `${progress.rows.toLocaleString("en-NG")} rows so far. ` : ""}Keep this page open until the file downloads.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-600">
                  {picked.length ? `${picked.length} of ${EXPORT_GROUPS.length} chosen. One Excel file, a tab for each.` : "Choose at least one thing to download."}
                </p>
                <button type="button" onClick={download} disabled={!picked.length} className={btn.primary}>
                  <Download className="h-4 w-4" aria-hidden="true" /> Download Excel
                </button>
              </div>
            )}
            {finished && !progress && (
              <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900" role="status">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Downloaded <span className="font-semibold">{finished.file}</span> ({finished.rows.toLocaleString("en-NG")} rows). Check your Downloads folder.
                </span>
              </p>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
