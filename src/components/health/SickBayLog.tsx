"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, HomeIcon, Pill, Stethoscope, Users } from "lucide-react";
import { EmptyState, LoadingBlock, StatTile, btn, inputClass } from "@/components/dashboard-ui";
import { api } from "@/components/payroll/PayrollUi";
import SickBayModal, { type SickBayEntryView } from "./SickBayModal";
import SickBayList from "./SickBayList";
import type { EntryKind } from "@/utils/sickBay";

type Data = { canLog: boolean; entries: SickBayEntryView[]; counts: { visits: number; doses: number; sentHome: number; pupils: number } };

const localDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const shift = (day: string, by: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + by);
  return localDay(d);
};

/** The school's sick bay log for one day: who came in, what was given, who went home. */
export default function SickBayLog({
  schoolId,
  classes,
  pupils,
  onOpenPupil,
}: {
  schoolId: string;
  classes: { id: string; name: string }[];
  pupils: { id: string; name: string; className: string }[];
  onOpenPupil: (id: string) => void;
}) {
  const [day, setDay] = useState(localDay);
  const [classId, setClassId] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [logging, setLogging] = useState<{ kind: EntryKind; entry?: SickBayEntryView } | null>(null);
  const today = localDay();

  const load = useCallback(async () => {
    const from = new Date(`${day}T00:00:00`).toISOString();
    const to = new Date(`${day}T23:59:59.999`).toISOString();
    try {
      const d = (await api(`/api/health/log?schoolId=${encodeURIComponent(schoolId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${classId ? `&classId=${classId}` : ""}`, "GET")) as Data;
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [schoolId, day, classId]);
  useEffect(() => {
    load();
  }, [load]);

  const label = day === today ? "Today" : day === shift(today, -1) ? "Yesterday" : new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const c = data?.counts;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-1">
          <button type="button" className={btn.icon} onClick={() => setDay((d) => shift(d, -1))} aria-label="Previous day">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <input type="date" className={`${inputClass} w-auto`} value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" />
          <button type="button" className={btn.icon} onClick={() => setDay((d) => shift(d, 1))} disabled={day >= today} aria-label="Next day">
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
          <span className="ml-2 text-sm font-semibold text-kc-ink">{label}</span>
        </div>
        {classes.length > 1 && (
          <select className={`${inputClass} sm:w-48`} value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class for the log">
            <option value="">All classes</option>
            {classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
        )}
        {data?.canLog && (
          <div className="flex gap-2 sm:ml-auto">
            <button type="button" className={btn.secondary} onClick={() => setLogging({ kind: "medicine" })}>
              <Pill className="h-4 w-4" aria-hidden="true" /> Give medicine
            </button>
            <button type="button" className={btn.primary} onClick={() => setLogging({ kind: "visit" })}>
              <Stethoscope className="h-4 w-4" aria-hidden="true" /> Log a visit
            </button>
          </div>
        )}
      </div>

      {error ? (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      ) : !data || !c ? (
        <LoadingBlock label="Loading the sick bay log…" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile icon={Stethoscope} label="Sick bay visits" value={c.visits} tone="teal" index={0} />
            <StatTile icon={Pill} label="Medicine doses" value={c.doses} tone="violet" index={1} />
            <StatTile icon={HomeIcon} label="Sent home or to a clinic" value={c.sentHome} tone="coral" index={2} />
            <StatTile icon={Users} label="Pupils seen" value={c.pupils} tone="slate" index={3} />
          </div>
          {data.entries.length ? (
            <SickBayList entries={data.entries} showPupil withDay={false} onEdit={(e) => setLogging({ kind: e.kind, entry: e })} onChanged={load} onOpenPupil={onOpenPupil} />
          ) : (
            <EmptyState icon={Stethoscope} title={day === today ? "No sick bay visits yet today" : "No sick bay visits that day"} text={data.canLog ? "Log a visit when a pupil comes in unwell or hurt, or when you give medicine." : "Visits and medicine logged by staff show here."} />
          )}
        </>
      )}

      {logging && <SickBayModal kind={logging.kind} entry={logging.entry} pupils={pupils} onClose={() => setLogging(null)} onSaved={load} />}
    </div>
  );
}
