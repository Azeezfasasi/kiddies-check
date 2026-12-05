"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowRightLeft, Briefcase, CheckCircle2, GraduationCap, Loader2, Search, TriangleAlert, Users } from "lucide-react";
import { toast } from "react-hot-toast";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { btn, inputClass, PageHeader } from "@/components/dashboard-ui";

type Kind = "student" | "staff" | "parent";
type Option = { id: string; name: string; detail?: string; parent?: string | null };
type Colleague = { id: string; name: string; role: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- server preview, shape depends on the kind
type Preview = any;

const KINDS: { kind: Kind; title: string; text: string; icon: typeof Users }[] = [
  { kind: "student", title: "Student", text: "New enrolment at the new school. Their parent follows automatically; history stays with the old school.", icon: GraduationCap },
  { kind: "staff", title: "Staff member", text: "Teacher, school leader, learning specialist or staff. Hand over their classes and subjects first.", icon: Briefcase },
  { kind: "parent", title: "Parent", text: "Gives a parent access to the new school. Their children stay unless you transfer them too.", icon: Users },
];

const STAFF_ROLES = [
  { value: "teacher", label: "Teacher" },
  { value: "school-leader", label: "School leader" },
  { value: "learning-specialist", label: "Learning specialist" },
  { value: "staff", label: "Staff" },
];

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.message || "Something went wrong");
  return data;
}
const post = (body: Record<string, unknown>) => api("/api/admin/transfers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function StepHead({ n, title, done, active }: { n: number; title: string; done: boolean; active: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
          done ? "bg-kc-leaf text-white" : active ? "bg-kc-navy text-white" : "bg-slate-100 text-slate-500"
        }`}
      >
        {done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : n}
      </span>
      <h2 className={`font-semibold ${active || done ? "text-kc-ink" : "text-slate-400"}`}>{title}</h2>
    </div>
  );
}

export default function TransfersPage() {
  const [schools, setSchools] = useState<Option[]>([]);
  const [kind, setKind] = useState<Kind | null>(null);
  const [fromSchool, setFromSchool] = useState("");
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<Option[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [person, setPerson] = useState<Option | null>(null);
  const [toSchool, setToSchool] = useState("");
  const [classes, setClasses] = useState<Option[]>([]);
  const [toClass, setToClass] = useState("");
  const [role, setRole] = useState("");
  const [classHandover, setClassHandover] = useState<Record<string, string>>({});
  const [subjectHandover, setSubjectHandover] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<Preview>(null);
  const [previewError, setPreviewError] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<{ name: string; to: string; newEnrolment?: string } | null>(null);
  const [history, setHistory] = useState([]);

  const loadHistory = useCallback(() => {
    api("/api/admin/transfers?view=history")
      .then((d) => setHistory(d.transfers || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    api("/api/admin/transfers?view=schools")
      .then((d) => setSchools(d.items || []))
      .catch((e) => toast.error(e.message));
    loadHistory();
  }, [loadHistory]);

  // People at the chosen school, searchable
  useEffect(() => {
    if (!kind || !fromSchool) return;
    const view = kind === "student" ? "students" : kind === "staff" ? "staff" : "parents";
    const t = setTimeout(() => {
      setPeopleLoading(true);
      api(`/api/admin/transfers?view=${view}&schoolId=${fromSchool}&q=${encodeURIComponent(query)}`)
        .then((d) => setPeople(d.items || []))
        .catch((e) => toast.error(e.message))
        .finally(() => setPeopleLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [kind, fromSchool, query]);

  // Classes at the new school (students)
  useEffect(() => {
    setClasses([]);
    setToClass("");
    if (kind !== "student" || !toSchool) return;
    api(`/api/admin/transfers?view=classes&schoolId=${toSchool}`)
      .then((d) => setClasses(d.items || []))
      .catch((e) => toast.error(e.message));
  }, [kind, toSchool]);

  const ready = !!(kind && person && toSchool && (kind !== "student" || toClass));

  // Ask the server what would happen (nothing is saved)
  useEffect(() => {
    setPreview(null);
    setPreviewError("");
    if (!ready) return;
    const t = setTimeout(() => {
      setPreviewing(true);
      post({
        type: kind,
        dryRun: true,
        studentId: kind === "student" ? person.id : undefined,
        userId: kind !== "student" ? person.id : undefined,
        fromSchoolId: fromSchool,
        toSchoolId: toSchool,
        toClassId: toClass || undefined,
        role: role || undefined,
        classHandover,
        subjectHandover,
      })
        .then((d) => setPreview(d.preview))
        .catch((e) => setPreviewError(e.message))
        .finally(() => setPreviewing(false));
    }, 200);
    return () => clearTimeout(t);
  }, [ready, kind, person, fromSchool, toSchool, toClass, role, classHandover, subjectHandover]);

  const reset = (keepKind = false) => {
    if (!keepKind) setKind(null);
    setFromSchool("");
    setQuery("");
    setPeople([]);
    setPerson(null);
    setToSchool("");
    setToClass("");
    setRole("");
    setClassHandover({});
    setSubjectHandover({});
    setNote("");
    setPreview(null);
    setPreviewError("");
  };

  const runTransfer = async () => {
    setRunning(true);
    try {
      const d = await post({
        type: kind,
        dryRun: false,
        studentId: kind === "student" ? person.id : undefined,
        userId: kind !== "student" ? person.id : undefined,
        fromSchoolId: fromSchool,
        toSchoolId: toSchool,
        toClassId: toClass || undefined,
        role: role || undefined,
        classHandover,
        subjectHandover,
        note,
      });
      setDone({ name: person.name, to: schools.find((s) => s.id === toSchool)?.name || "the new school", newEnrolment: d.result?.newEnrolment });
      loadHistory();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "The transfer failed");
    } finally {
      setRunning(false);
    }
  };

  const schoolName = (id: string) => schools.find((s) => s.id === id)?.name || "";
  const toChoices = useMemo(() => schools.filter((s) => s.id !== fromSchool), [schools, fromSchool]);
  const colleagues: Colleague[] = preview?.colleagues || [];
  const step = !kind ? 1 : !person ? 2 : !ready ? 3 : 4;

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <div className="mx-auto max-w-5xl">
        <PageHeader eyebrow="Platform" title="Transfers" subtitle="Move a student, staff member or parent from one school to another" />

        {done ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" aria-hidden="true" />
            <p className="mt-3 font-display text-xl font-semibold text-kc-ink">
              {done.name} now belongs to {done.to}
            </p>
            {done.newEnrolment && <p className="mt-1 text-sm text-slate-600">New enrolment number: {done.newEnrolment}</p>}
            <button
              type="button"
              onClick={() => {
                setDone(null);
                reset();
              }}
              className={`${btn.primary} mt-5`}
            >
              Start another transfer
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Step 1 */}
            <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
              <StepHead n={1} title="What are you transferring?" done={!!kind} active={step === 1} />
              <div className="mt-4 grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="What are you transferring?">
                {KINDS.map(({ kind: k, title, text, icon: Icon }) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    onClick={() => {
                      reset(true);
                      setKind(k);
                    }}
                    className={`rounded-xl border p-4 text-left transition ${
                      kind === k ? "border-kc-navy bg-kc-sky/60 ring-2 ring-kc-navy/15" : "border-slate-200 hover:border-kc-navy/30 hover:bg-slate-50"
                    }`}
                  >
                    <Icon className={`h-5 w-5 ${kind === k ? "text-kc-navy" : "text-slate-400"}`} aria-hidden="true" />
                    <p className="mt-2 font-semibold text-kc-ink">{title}</p>
                    <p className="mt-1 text-xs text-slate-500">{text}</p>
                  </button>
                ))}
              </div>
            </section>

            {/* Step 2 */}
            {kind && (
              <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
                <StepHead n={2} title={`Which ${kind === "staff" ? "staff member" : kind}?`} done={!!person} active={step === 2} />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="tr-from" className="mb-1.5 block text-sm font-medium text-slate-700">
                      Current school
                    </label>
                    <select
                      id="tr-from"
                      value={fromSchool}
                      onChange={(e) => {
                        setFromSchool(e.target.value);
                        setPerson(null);
                        setToSchool("");
                        setQuery("");
                      }}
                      className={inputClass}
                    >
                      <option value="">Choose a school</option>
                      {schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {fromSchool && (
                    <div>
                      <label htmlFor="tr-search" className="mb-1.5 block text-sm font-medium text-slate-700">
                        Search
                      </label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input
                          id="tr-search"
                          type="search"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder={kind === "student" ? "Name or enrolment number" : "Name or email"}
                          className={`${inputClass} pl-9`}
                        />
                      </div>
                    </div>
                  )}
                </div>
                {fromSchool && (
                  <div className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-slate-200" role="radiogroup" aria-label="People">
                    {peopleLoading && !people.length ? (
                      <p className="flex items-center gap-2 px-4 py-6 text-sm text-slate-500">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
                      </p>
                    ) : people.length === 0 ? (
                      <p className="px-4 py-6 text-center text-sm text-slate-500">Nobody found at {schoolName(fromSchool)}.</p>
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {people.map((p) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              role="radio"
                              aria-checked={person?.id === p.id}
                              onClick={() => setPerson(p)}
                              className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition ${person?.id === p.id ? "bg-kc-sky/70" : "hover:bg-slate-50"}`}
                            >
                              <span className="min-w-0">
                                <span className="block font-medium text-kc-ink">{p.name}</span>
                                <span className="block truncate text-xs capitalize text-slate-500">
                                  {[p.detail, p.parent && `Parent: ${p.parent}`].filter(Boolean).join(" · ")}
                                </span>
                              </span>
                              {person?.id === p.id && <CheckCircle2 className="h-4 w-4 shrink-0 text-kc-navy" aria-hidden="true" />}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Step 3 */}
            {person && (
              <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6">
                <StepHead n={3} title="Where to?" done={ready} active={step === 3} />
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="tr-to" className="mb-1.5 block text-sm font-medium text-slate-700">
                      New school
                    </label>
                    <select id="tr-to" value={toSchool} onChange={(e) => setToSchool(e.target.value)} className={inputClass}>
                      <option value="">Choose a school</option>
                      {toChoices.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {kind === "student" && toSchool && (
                    <div>
                      <label htmlFor="tr-class" className="mb-1.5 block text-sm font-medium text-slate-700">
                        Class at the new school
                      </label>
                      <select id="tr-class" value={toClass} onChange={(e) => setToClass(e.target.value)} className={inputClass}>
                        <option value="">{classes.length ? "Choose a class" : "No classes at this school yet"}</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {kind === "staff" && toSchool && (
                    <div>
                      <label htmlFor="tr-role" className="mb-1.5 block text-sm font-medium text-slate-700">
                        Role at the new school
                      </label>
                      <select id="tr-role" value={role || preview?.from?.role || ""} onChange={(e) => setRole(e.target.value)} className={inputClass}>
                        {STAFF_ROLES.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Staff: hand over classes and subjects at the old school */}
                {kind === "staff" && preview && (preview.classes.length > 0 || preview.subjects.length > 0) && (
                  <div className="mt-5">
                    <h3 className="text-sm font-semibold text-kc-ink">Who takes over at {preview.from.name}?</h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {person.name} leads these at {preview.from.name}. Choose who takes over, or leave them unassigned for the school to sort out.
                    </p>
                    <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {[
                        ...preview.classes.map((c) => ({ ...c, what: "Class teacher", set: setClassHandover, map: classHandover })),
                        ...preview.subjects.map((s) => ({ ...s, what: "Subject teacher", set: setSubjectHandover, map: subjectHandover })),
                      ].map((item) => (
                        <li key={`${item.what}-${item.id}`} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                          <span className="text-sm">
                            <span className="font-medium text-kc-ink">{item.name}</span>
                            <span className="ml-2 text-xs text-slate-500">{item.what}</span>
                          </span>
                          <label className="sr-only" htmlFor={`ho-${item.id}`}>
                            Who takes over {item.name}
                          </label>
                          <select
                            id={`ho-${item.id}`}
                            value={item.map[item.id] || ""}
                            onChange={(e) => item.set((m) => ({ ...m, [item.id]: e.target.value }))}
                            className={`${inputClass} sm:w-64`}
                          >
                            <option value="">Leave unassigned</option>
                            {colleagues.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.role.replace(/-/g, " ")})
                              </option>
                            ))}
                          </select>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {/* Step 4 */}
            {ready && (
              <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6" aria-live="polite">
                <StepHead n={4} title="Check and transfer" done={false} active={step === 4} />
                {previewing && !preview ? (
                  <p className="mt-4 flex items-center gap-2 text-sm text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking what will change…
                  </p>
                ) : previewError ? (
                  <p className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {previewError}
                  </p>
                ) : preview ? (
                  <div className={`mt-4 space-y-4 transition-opacity ${previewing ? "opacity-60" : ""}`}>
                    <div className="grid items-stretch gap-3 sm:grid-cols-[1fr_auto_1fr]">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">From</p>
                        <p className="mt-1 font-semibold text-kc-ink">{preview.from.name}</p>
                        <p className="mt-0.5 text-sm text-slate-600">
                          {kind === "student"
                            ? [preview.from.class, preview.from.enrolment].filter(Boolean).join(" · ")
                            : kind === "staff"
                              ? preview.from.role.replace(/-/g, " ")
                              : preview.from.access}
                        </p>
                      </div>
                      <ArrowRight className="hidden h-5 w-5 self-center text-slate-400 sm:block" aria-hidden="true" />
                      <div className="rounded-xl border border-kc-navy/20 bg-kc-sky/60 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-kc-navy">To</p>
                        <p className="mt-1 font-semibold text-kc-ink">{preview.to.name}</p>
                        <p className="mt-0.5 text-sm text-slate-600">
                          {kind === "student" ? `${preview.to.class} · new enrolment ${preview.to.enrolment}` : kind === "staff" ? `${preview.to.role.replace(/-/g, " ")} · ${preview.to.membership}` : preview.to.membership}
                        </p>
                      </div>
                    </div>

                    <ul className="space-y-1.5 text-sm text-slate-700">
                      {kind === "student" && (
                        <>
                          <li>
                            <span className="font-semibold text-kc-ink">{preview.name}</span> gets a new record at {preview.to.name}; their record at {preview.from.name} is kept, marked
                            &ldquo;Transferred out&rdquo;.
                          </li>
                          <li>
                            {preview.staysAtOldSchool.publishedReportCards + preview.staysAtOldSchool.assessments + preview.staysAtOldSchool.attendanceRecords === 0 ? (
                              <>No report cards, scores or attendance recorded at {preview.from.name} yet.</>
                            ) : (
                              <>
                                Stays with {preview.from.name}: {preview.staysAtOldSchool.publishedReportCards} published report card
                                {preview.staysAtOldSchool.publishedReportCards === 1 ? "" : "s"}, {preview.staysAtOldSchool.assessments} score
                                {preview.staysAtOldSchool.assessments === 1 ? "" : "s"} and {preview.staysAtOldSchool.attendanceRecords} attendance record
                                {preview.staysAtOldSchool.attendanceRecords === 1 ? "" : "s"}. {preview.to.name} can view them, read-only.
                              </>
                            )}
                          </li>
                          {preview.parent && (
                            <li>
                              Parent <span className="font-semibold text-kc-ink">{preview.parent.name}</span>: {preview.parent.newSchool} {preview.to.name}; at {preview.from.name}{" "}
                              {preview.parent.oldSchool}.
                            </li>
                          )}
                        </>
                      )}
                      {kind === "staff" &&
                        [...preview.classes, ...preview.subjects].map((x) => (
                          <li key={x.id}>
                            {x.name}: <span className="font-semibold text-kc-ink">{x.toName}</span>
                          </li>
                        ))}
                      {kind === "staff" && preview.classes.length + preview.subjects.length === 0 && <li>They don&apos;t lead any classes or subjects at {preview.from.name}.</li>}
                      {kind === "parent" && preview.childrenStaying.length > 0 && <li>Children staying at {preview.from.name}: {preview.childrenStaying.join(", ")}</li>}
                    </ul>

                    {preview.warnings?.length > 0 && (
                      <ul className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                        {preview.warnings.map((w: string) => (
                          <li key={w} className="flex items-start gap-2">
                            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {w}
                          </li>
                        ))}
                      </ul>
                    )}

                    <div>
                      <label htmlFor="tr-note" className="mb-1.5 block text-sm font-medium text-slate-700">
                        Note <span className="font-normal text-slate-400">(optional, kept in the transfer log)</span>
                      </label>
                      <input id="tr-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Family relocated to Abuja" className={inputClass} />
                    </div>

                    <div className="flex flex-wrap justify-end gap-2">
                      <button type="button" onClick={() => reset()} className={btn.secondary} disabled={running}>
                        Cancel
                      </button>
                      <button type="button" onClick={runTransfer} disabled={running || previewing} className={btn.primary}>
                        {running ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />}
                        Transfer {preview.name}
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            )}
          </div>
        )}

        {/* Log */}
        <section className="mt-8">
          <h2 className="mb-3 font-display text-lg font-semibold text-kc-ink">Recent transfers</h2>
          {history.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">No transfers yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200/70 bg-white shadow-sm">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-2.5 font-semibold">Person</th>
                    <th className="px-4 py-2.5 font-semibold">Moved</th>
                    <th className="px-4 py-2.5 font-semibold">By</th>
                    <th className="px-4 py-2.5 font-semibold">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-2.5">
                        <span className="block font-medium text-kc-ink">{t.name}</span>
                        <span className="block text-xs capitalize text-slate-500">
                          {t.type}
                          {t.details?.newEnrolment ? ` · ${t.details.newEnrolment}` : ""}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {t.from} <ArrowRight className="inline h-3.5 w-3.5 text-slate-400" aria-label="to" /> {t.to}
                        {t.note && <span className="block text-xs text-slate-500">{t.note}</span>}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{t.by || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{new Date(t.at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Transferred students keep their history at the old school. The new school sees it under{" "}
            <Link href="/dashboard/all-students" className="font-semibold text-kc-navy hover:underline">
              Students
            </Link>{" "}
            → <em>Previous school records</em>.
          </p>
        </section>
      </div>
    </ProtectedRoute>
  );
}
