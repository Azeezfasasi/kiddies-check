"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { Loader, RotateCcw, Save, Eye, PenLine, ShieldCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { withFeature } from "@/utils/roles";
import { btn, ConfirmDialog } from "@/components/dashboard-ui";
import { cleanSignoff, EMPTY_SIGNOFF, signoffProblems, type ReportCardSignoff } from "@/utils/reportCardSignoff";
import SignoffEditor from "./SignoffEditor";
import NurseryReportCard from "@/components/dashboard-components/report-cards/NurseryReportCard";
import PrimaryReportCard from "@/components/dashboard-components/report-cards/PrimaryReportCard";
import {
  CARD_TYPES,
  CARD_TYPE_LABELS,
  FIELD_GROUPS,
  NURSERY_QUESTIONS,
  type CardType,
  type TypeConfig,
} from "@/utils/reportCardConfig";

type AllSettings = Record<CardType, TypeConfig>;

// Sample nursery data for the preview, so every question appears with a rating
const NURSERY_PREVIEW = {
  ratingData: NURSERY_QUESTIONS.map((q, i) => ({ ...q, rating: q.type === "question" ? i % 4 : 0 })),
  generalComments: [
    "A calm and cooperative child who continues to improve steadily across the term.",
    "Shows good confidence and participates well in classroom activities.",
  ],
  teacher: "Class teacher",
};

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
        checked ? "bg-kc-leaf" : "bg-slate-300"
      }`}
    >
      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  );
}

export default function ReportCardSettingsPage() {
  const { token } = useAuth();
  const [schoolId, setSchoolId] = useState("");
  const [saved, setSaved] = useState<AllSettings | null>(null);
  const [draft, setDraft] = useState<AllSettings | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [activeType, setActiveType] = useState<CardType>("primary");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [school, setSchool] = useState<{ name: string; logo: string }>({ name: "", logo: "" });
  const [signoffSaved, setSignoffSaved] = useState<ReportCardSignoff>(EMPTY_SIGNOFF);
  const [signoff, setSignoff] = useState<ReportCardSignoff>(EMPTY_SIGNOFF);
  const [unsignedCount, setUnsignedCount] = useState(0);
  const [confirmApply, setConfirmApply] = useState(false);
  const [applying, setApplying] = useState(false);
  const [uploading, setUploading] = useState(false);
  // "Leaders approve report cards" (only a school leader turns it on or off)
  const [requireApproval, setRequireApproval] = useState(false);
  const [canSetApproval, setCanSetApproval] = useState(false);
  const [awaitingApproval, setAwaitingApproval] = useState(0);
  const [confirmApproval, setConfirmApproval] = useState(false);
  const [savingApproval, setSavingApproval] = useState(false);

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId") || "");
  }, []);

  useEffect(() => {
    if (!schoolId || !token) return;
    const load = async () => {
      try {
        const [res, schoolRes] = await Promise.all([
          fetch(`/api/report-cards/settings?schoolId=${schoolId}`, { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`/api/schools/${schoolId}`, { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        const schoolData = await schoolRes.json().catch(() => null);
        if (schoolData?.school) {
          setSchool({
            name: schoolData.school.name || "",
            logo: schoolData.school.logo || schoolData.school.principal?.schoolLogo || "",
          });
        }
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || "Failed to load report card settings");
        setSaved(data.settings);
        setDraft(data.settings);
        setCanEdit(Boolean(data.canEdit));
        setUpdatedAt(data.updatedAt);
        setSignoffSaved(cleanSignoff(data.signoff));
        setSignoff(cleanSignoff(data.signoff));
        setUnsignedCount(data.publishedWithoutSignoff || 0);
        setRequireApproval(Boolean(data.requireApproval));
        setCanSetApproval(Boolean(data.canSetApproval));
        setAwaitingApproval(data.awaitingApproval || 0);
      } catch (error) {
        toast.error(error.message);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [schoolId, token]);

  const dirty = useMemo(
    () => JSON.stringify(saved) !== JSON.stringify(draft) || JSON.stringify(signoffSaved) !== JSON.stringify(signoff),
    [saved, draft, signoffSaved, signoff]
  );
  const signoffBlocked = signoffProblems(signoff).length > 0;

  // Warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const config = draft?.[activeType];
  const groups = FIELD_GROUPS[activeType];

  const updateType = (next: TypeConfig) => setDraft((prev) => (prev ? { ...prev, [activeType]: next } : prev));

  const setGroup = (groupKey: string, enabled: boolean) => {
    if (!config) return;
    updateType({ ...config, [groupKey]: { ...config[groupKey], enabled } });
  };

  const setField = (groupKey: string, fieldKey: string, value: boolean) => {
    if (!config) return;
    const group = config[groupKey];
    updateType({ ...config, [groupKey]: { ...group, fields: { ...group.fields, [fieldKey]: value } } });
  };

  const setAll = (value: boolean) => {
    if (!config) return;
    const next: TypeConfig = {};
    for (const [key, group] of Object.entries(config)) {
      next[key] = { enabled: value, fields: Object.fromEntries(Object.keys(group.fields).map((f) => [f, value])) };
    }
    updateType(next);
  };

  const applySaved = (data) => {
    setSaved(data.settings);
    setDraft(data.settings);
    setSignoffSaved(cleanSignoff(data.signoff));
    setSignoff(cleanSignoff(data.signoff));
    setUnsignedCount(data.publishedWithoutSignoff || 0);
    setUpdatedAt(data.updatedAt);
  };

  const save = async () => {
    if (!draft) return;
    if (signoffBlocked) {
      toast.error(`Add ${signoffProblems(signoff).join(" and ")} to the sign-off first`);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/report-cards/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ schoolId, settings: draft, signoff }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Failed to save settings");
      applySaved(data);
      toast.success("Report card settings saved. New report cards will use them.");
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  // Sign the cards that were published before the sign-off was set up
  const applyToPublished = async () => {
    setApplying(true);
    try {
      const res = await fetch("/api/report-cards/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ schoolId, applyToPublished: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Couldn't sign the published cards");
      applySaved(data);
      toast.success(`Signed ${data.signedCards} published report card${data.signedCards === 1 ? "" : "s"}`);
      setConfirmApply(false);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setApplying(false);
    }
  };

  const toggleApproval = async () => {
    setSavingApproval(true);
    try {
      const res = await fetch("/api/report-cards/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ schoolId, requireApproval: !requireApproval }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || "Couldn't save");
      setRequireApproval(Boolean(data.requireApproval));
      toast.success(data.requireApproval ? "Report cards now need a leader's approval" : "Teachers can publish report cards again");
      setConfirmApproval(false);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSavingApproval(false);
    }
  };

  const enabledCount = (type: CardType) => {
    const c = draft?.[type];
    if (!c) return { on: 0, total: 0 };
    let on = 0;
    let total = 0;
    for (const g of FIELD_GROUPS[type]) {
      const fields = g.fields.length ? g.fields.map((f) => c[g.key]?.enabled && c[g.key]?.fields[f.key]) : [c[g.key]?.enabled];
      total += fields.length;
      on += fields.filter(Boolean).length;
    }
    return { on, total };
  };

  const schoolName = school.name;
  const schoolLogo = school.logo;

  return (
    <ProtectedRoute allowedRoles={withFeature(["admin", "school-leader", "learning-specialist"], "report-cards", "edit")}>
      <div className="overflow-x-hidden">
        <div className="mx-auto max-w-7xl">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-kc-leaf">Report cards</p>
              <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-kc-ink sm:text-3xl">Report card settings</h1>
              <p className="mt-1 max-w-2xl text-sm text-slate-500">
                Choose which sections and fields your teachers fill in, for each type of report card. Turned-off items are hidden
                from the form and the printed card. Report cards that already exist keep the layout they were created with.
              </p>
            </div>
            {canEdit && (
              <div className="flex shrink-0 flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(saved);
                    setSignoff(signoffSaved);
                  }}
                  disabled={!dirty || saving}
                  className={btn.secondary}
                >
                  <RotateCcw className="h-4 w-4" /> Discard changes
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={!dirty || saving || signoffBlocked || uploading}
                  title={uploading ? "Waiting for the image to finish uploading" : undefined}
                  className={btn.primary}
                >
                  {saving ? <Loader className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Save settings
                </button>
              </div>
            )}
          </div>

          {loading || !draft || !config ? (
            <div className="flex justify-center py-24">
              <Loader className="h-8 w-8 animate-spin text-kc-navy" />
            </div>
          ) : (
            <>
              {!canEdit && (
                <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  You can view these settings, but only school leaders can change them.
                </p>
              )}
              {updatedAt && <p className="mb-4 text-xs text-slate-500">Last saved {new Date(updatedAt).toLocaleString()}</p>}

              <section className="mb-6 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="approval-title">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-kc-sky text-kc-navy">
                      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 id="approval-title" className="font-semibold text-kc-ink">
                        Leaders approve report cards{" "}
                        <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium ${requireApproval ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                          {requireApproval ? "On" : "Off"}
                        </span>
                      </h2>
                      <p className="mt-1 max-w-2xl text-sm text-slate-500">
                        When this is on, teachers submit report cards for approval instead of publishing them. A school leader or learning specialist
                        approves each one (parents see it straight away) or sends it back with a reason. Changes to an approved card also need approval,
                        and parents keep seeing the approved version until then.
                      </p>
                      {awaitingApproval > 0 && (
                        <p className="mt-1 text-sm text-amber-800">
                          {awaitingApproval} report card{awaitingApproval === 1 ? " is" : "s are"} awaiting approval.
                        </p>
                      )}
                      {!canSetApproval && <p className="mt-1 text-xs text-slate-500">Only a school leader can turn this on or off.</p>}
                    </div>
                  </div>
                  {canSetApproval && (
                    <button type="button" onClick={() => setConfirmApproval(true)} className={`${requireApproval ? btn.secondary : btn.primary} shrink-0`}>
                      {requireApproval ? "Turn off" : "Turn on"}
                    </button>
                  )}
                </div>
              </section>

              <SignoffEditor value={signoff} onChange={setSignoff} canEdit={canEdit} schoolId={schoolId} onUploadingChange={setUploading} />

              {canEdit && signoffSaved.enabled && !dirty && unsignedCount > 0 && (
                <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-kc-sun/40 bg-kc-sun/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-kc-ink">
                    <span className="font-semibold">
                      {unsignedCount} published report card{unsignedCount === 1 ? "" : "s"}
                    </span>{" "}
                    went out before the sign-off was set up, so {unsignedCount === 1 ? "it still has" : "they still have"} blank signature lines.
                  </p>
                  <button type="button" onClick={() => setConfirmApply(true)} className={`${btn.secondary} shrink-0`}>
                    <PenLine className="h-4 w-4" aria-hidden="true" /> Add the sign-off to them
                  </button>
                </div>
              )}

              <div className="mb-3">
                <h2 className="font-display text-lg font-semibold text-kc-ink">Sections and fields</h2>
                <p className="text-sm text-slate-500">Choose what teachers fill in for each type of card.</p>
              </div>
              <div className="mb-4 flex gap-2 overflow-x-auto border-b border-slate-200" role="tablist" aria-label="Report card type">
                {CARD_TYPES.map((type) => {
                  const { on, total } = enabledCount(type);
                  const selected = type === activeType;
                  return (
                    <button
                      key={type}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveType(type)}
                      className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${
                        selected ? "border-kc-navy text-kc-navy" : "border-transparent text-slate-500 hover:text-kc-ink"
                      }`}
                    >
                      {CARD_TYPE_LABELS[type]}
                      <span className="ml-2 rounded-full bg-kc-sky px-2 py-0.5 text-xs text-kc-navy tabular-nums">
                        {on}/{total}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-6 lg:grid-cols-5">
                {/* Switches */}
                <div className="min-w-0 space-y-4 lg:col-span-2">
                  {canEdit && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setAll(true)}
                        className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-kc-navy transition hover:border-kc-navy/30"
                      >
                        Turn all on
                      </button>
                      <button
                        type="button"
                        onClick={() => setAll(false)}
                        className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-kc-navy transition hover:border-kc-navy/30"
                      >
                        Turn all off
                      </button>
                    </div>
                  )}

                  {groups.map((group) => {
                    const groupConfig = config[group.key];
                    let lastHeading = "";
                    return (
                      <div key={group.key} className="rounded-2xl border border-slate-200/70 bg-white shadow-sm">
                        <div className="flex items-start justify-between gap-4 p-4">
                          <div>
                            <h2 className="font-semibold text-kc-ink">{group.label}</h2>
                            {group.description && <p className="text-xs text-slate-500">{group.description}</p>}
                          </div>
                          <Switch
                            checked={groupConfig.enabled}
                            onChange={(v) => canEdit && setGroup(group.key, v)}
                            label={`${group.label} section`}
                          />
                        </div>
                        {group.fields.length > 0 && groupConfig.enabled && (
                          <ul className="space-y-1 border-t border-slate-100 px-4 py-3">
                            {group.fields.map((field) => {
                              const heading = field.heading && field.heading !== lastHeading ? field.heading : null;
                              if (field.heading) lastHeading = field.heading;
                              return (
                                <li key={field.key}>
                                  {heading && (
                                    <p className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wide text-kc-leaf">{heading}</p>
                                  )}
                                  <label className="flex cursor-pointer items-start gap-3 rounded-lg px-1.5 py-1 text-sm text-slate-700 hover:bg-kc-cream/60">
                                    <input
                                      type="checkbox"
                                      checked={groupConfig.fields[field.key]}
                                      disabled={!canEdit}
                                      onChange={(e) => setField(group.key, field.key, e.target.checked)}
                                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-[#1e3a8a]"
                                    />
                                    <span>{field.label}</span>
                                  </label>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Live preview */}
                <div className="min-w-0 lg:col-span-3">
                  <div className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm lg:sticky lg:top-4">
                    <div className="mb-3 flex items-center gap-2">
                      <Eye className="h-4 w-4 text-kc-navy" aria-hidden="true" />
                      <h2 className="font-display text-lg font-semibold text-kc-ink">Preview: {CARD_TYPE_LABELS[activeType]} report card</h2>
                    </div>
                    <p className="mb-3 text-xs text-slate-500">Sample data, showing only the sections and fields that are switched on, with the sign-off as it will print.</p>
                    <div className="max-h-[75vh] overflow-auto rounded-xl border border-slate-100 bg-kc-cream/50">
                      <div style={{ zoom: 0.68 }} className="min-w-[850px]">
                        {activeType === "nursery" ? (
                          <NurseryReportCard
                            data={NURSERY_PREVIEW}
                            studentName="Sample Pupil"
                            className="Nursery 1"
                            term="First Term"
                            academicYear="2026/2027"
                            schoolName={schoolName}
                            schoolLogo={schoolLogo}
                            config={config}
                            signoff={signoff.enabled ? signoff : null}
                          />
                        ) : (
                          <PrimaryReportCard
                            data={{ teacher: "Class teacher" }}
                            studentName="Sample Pupil"
                            className={activeType === "secondary" ? "JSS 1" : "Primary 3"}
                            term="First Term"
                            academicYear="2026/2027"
                            schoolName={schoolName}
                            schoolLogo={schoolLogo}
                            config={config}
                            signoff={signoff.enabled ? signoff : null}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {confirmApply && (
        <ConfirmDialog
          tone="primary"
          title="Sign the published report cards?"
          message={`The current sign-off (${signoffSaved.name}, ${signoffSaved.title}) will be printed on the ${unsignedCount} published report card${unsignedCount === 1 ? "" : "s"} that don't have one yet. Parents will see it straight away.`}
          confirmLabel="Add the sign-off"
          busy={applying}
          onConfirm={applyToPublished}
          onCancel={() => setConfirmApply(false)}
        />
      )}
      {confirmApproval && (
        <ConfirmDialog
          tone="primary"
          title={requireApproval ? "Turn off report card approval?" : "Turn on report card approval?"}
          message={
            requireApproval
              ? `Teachers will be able to publish report cards themselves again.${awaitingApproval ? ` The ${awaitingApproval} waiting for approval stay waiting until a leader approves them; none are published automatically.` : ""}`
              : "From now on, teachers submit report cards for approval. Report cards that parents can already see stay exactly as they are."
          }
          confirmLabel={requireApproval ? "Turn off" : "Turn on"}
          busy={savingApproval}
          onConfirm={toggleApproval}
          onCancel={() => setConfirmApproval(false)}
        />
      )}
    </ProtectedRoute>
  );
}
