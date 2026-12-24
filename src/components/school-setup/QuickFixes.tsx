"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Send, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, ConfirmDialog, inputClass } from "@/components/dashboard-ui";

/**
 * Quick fixes inside the setup checklist's "what's missing" lists:
 *  - choose a class teacher (saved through the class update used by Class Assignment, so the
 *    change history and Logs entry are the same);
 *  - resend pending invitations, one, selected or all, after confirming how many will be sent.
 * Nothing here is sent without a person pressing the button.
 */

export const RESEND_GAP_DAYS = 3;
export const sentRecently = (iso?: string | null) => !!iso && Date.now() - new Date(iso).getTime() < RESEND_GAP_DAYS * 864e5;

type Staff = { _id: string; firstName?: string; lastName?: string; email?: string; role?: string };
const staffName = (s: Staff) => [s.firstName, s.lastName].filter(Boolean).join(" ") || s.email || "Staff member";

/** Active teachers and school leaders of the school, the same list Class Assignment uses. */
export function useStaff(schoolId: string, enabled: boolean) {
  const [state, setState] = useState<{ loading: boolean; error: string; staff: Staff[] }>({ loading: enabled, error: "", staff: [] });
  useEffect(() => {
    if (!enabled || !schoolId) return;
    let live = true;
    fetch(`/api/teacher/staff?schoolId=${schoolId}`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || json.message || "The staff list couldn't be loaded.");
        const staff = ((json.staff || []) as Staff[]).slice().sort((a, b) => staffName(a).localeCompare(staffName(b)));
        if (live) setState({ loading: false, error: "", staff });
      })
      .catch((e) => live && setState({ loading: false, error: e.message, staff: [] }));
    return () => {
      live = false;
    };
  }, [schoolId, enabled]);
  return state;
}

export function AssignTeacher({ schoolId, classId, className, staff, onAssigned }: { schoolId: string; classId: string; className: string; staff: Staff[]; onAssigned: (name: string) => void }) {
  const [teacher, setTeacher] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const selectId = `assign-${classId}`;

  const save = async () => {
    if (!teacher || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      const res = await fetch(`/api/teacher/classes/${classId}?schoolId=${schoolId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classTeacher: teacher }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || json.message || "The class teacher couldn't be saved.");
      const name = staffName(staff.find((s) => s._id === teacher) || ({} as Staff));
      toast.success(`${name} is now the class teacher of ${className}`);
      onAssigned(name);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
      <label htmlFor={selectId} className="sr-only">
        Class teacher for {className}
      </label>
      <select id={selectId} value={teacher} onChange={(e) => setTeacher(e.target.value)} disabled={saving} className={`${inputClass} py-2 sm:w-56`}>
        <option value="">Choose a teacher</option>
        {staff.map((s) => (
          <option key={s._id} value={s._id}>
            {staffName(s)}
            {s.role === "school-leader" ? " (school leader)" : ""}
          </option>
        ))}
      </select>
      <button type="button" onClick={save} disabled={!teacher || saving} className={`${btn.primary} px-4 py-2`}>
        {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
        {saving ? "Saving…" : "Assign"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Resending invitations

type SkipCount = { reason: string; count: number; text: string };
type Preview = { target: string[] | "all"; willSend: number; skipped: SkipCount[]; max: number };
export type ResendOutcome = { sent: number; skipped: number; failed: number; skippedReasons: SkipCount[]; failures: { name: string; reason: string }[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function post(body: object) {
  const res = await fetch("/api/school-setup/resend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.message || json.error || "The invitations couldn't be sent.");
  return json;
}

/**
 * Asks the server who would get a reminder, shows that number for confirmation, then sends.
 * One request at a time: the button is disabled while it runs, and the server also refuses to
 * email anyone sent an invitation in the last 3 days, so a double click can't send twice.
 */
export function useResend(schoolId: string, role: "teacher" | "parent", onSent: (o: ResendOutcome) => void) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  const ask = async (target: string[] | "all") => {
    if (busy.current) return;
    busy.current = true;
    setChecking(true);
    try {
      const json = await post({ schoolId, role, memberIds: target, preview: true });
      if (json.willSend === 0) {
        onSent({ sent: 0, skipped: json.skipped.reduce((n: number, s: SkipCount) => n + s.count, 0), failed: 0, skippedReasons: json.skipped, failures: [] });
      } else setPreview({ target, willSend: json.willSend, skipped: json.skipped, max: json.max });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
      setChecking(false);
    }
  };

  const confirm = async () => {
    if (!preview || busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      const json = await post({ schoolId, role, memberIds: preview.target });
      setPreview(null);
      onSent(json);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  const dialog = preview && (
    <ConfirmDialog
      title={`Send ${plural(preview.willSend, "reminder")}?`}
      tone="primary"
      busy={sending}
      confirmLabel={sending ? "Sending…" : `Send ${plural(preview.willSend, "email")}`}
      onCancel={() => !sending && setPreview(null)}
      onConfirm={confirm}
      message={
        <div className="space-y-2">
          <p>
            {preview.willSend === 1 ? "1 person" : `${preview.willSend} people`} will get their invitation email again, with the same link as before.
          </p>
          {preview.skipped.length > 0 && (
            <div>
              <p className="font-medium text-slate-700">Skipped:</p>
              <ul className="list-disc pl-5">
                {preview.skipped.map((s) => (
                  <li key={s.reason}>
                    {s.count} · {s.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      }
    />
  );

  return { ask, dialog, working: checking || sending };
}

export function ResendResult({ outcome, onClose }: { outcome: ResendOutcome; onClose: () => void }) {
  const ok = outcome.failed === 0;
  return (
    <div role="status" className={`mb-3 rounded-xl border p-3 text-sm ${ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">
          {plural(outcome.sent, "sent", "sent")} · {plural(outcome.skipped, "skipped", "skipped")} · {plural(outcome.failed, "failed", "failed")}
        </p>
        <button type="button" onClick={onClose} className="-m-1 rounded p-1 hover:bg-black/5" aria-label="Close the result">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {outcome.skippedReasons.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {outcome.skippedReasons.map((s) => (
            <li key={s.reason}>
              Skipped {s.count}: {s.text}
            </li>
          ))}
        </ul>
      )}
      {outcome.failures.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {outcome.failures.slice(0, 10).map((f, i) => (
            <li key={i}>
              Not sent to {f.name}: {f.reason}
            </li>
          ))}
          {outcome.failures.length > 10 && <li>and {outcome.failures.length - 10} more</li>}
        </ul>
      )}
    </div>
  );
}

export function ResendButton({ onClick, disabled, label = "Resend" }: { onClick: () => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`${btn.secondary} px-3 py-1.5 text-xs`}>
      <Send className="h-3.5 w-3.5" aria-hidden="true" /> {label}
    </button>
  );
}
