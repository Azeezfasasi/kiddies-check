"use client";

import { useCallback, useEffect, useState } from "react";
import { BriefcaseMedical, CalendarOff, CheckCircle2, Clock, Loader2, LogOut, MapPin, Plane, Sun, Sunrise, Sunset, Undo2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { useSchoolFeatures } from "@/context/SchoolFeaturesContext";

type DayRecord = {
  status: "present" | "late" | "away";
  signInAt: string | null;
  signOutAt: string | null;
  minutesLate: number;
  awayReason: "sick" | "leave" | "official" | "other" | null;
  note: string;
  source: "self" | "leader";
};
type Me = {
  isStaff: boolean;
  settings?: { startTime: string; graceMinutes: number; locationCheck: boolean; timezone: string };
  today?: { day: string; isSchoolDay: boolean; record: DayRecord | null };
  week?: { day: string; weekday: number; status: DayRecord["status"] | null; future: boolean; tracked: boolean }[];
};

const REASONS = [
  { value: "sick", label: "Sick", icon: BriefcaseMedical },
  { value: "leave", label: "On leave", icon: Plane },
  { value: "official", label: "Official duty", icon: CalendarOff },
  { value: "other", label: "Other", icon: CalendarOff },
] as const;
const reasonLabel = (r?: string | null) => REASONS.find((x) => x.value === r)?.label || "Away";
const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

const fmt12 = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
const timeIn = (iso: string, tz?: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz });
const hoursBetween = (a: string, b: Date | string) => {
  const mins = Math.max(0, Math.round((+new Date(b) - +new Date(a)) / 60000));
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, "0")} min`;
};

const lateBy = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim());

/** Asks the phone where it is (only when the school checks location). */
function getFix(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("This device can't share its location"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? "Location is blocked. Allow location for KiddiesCheck in your browser settings, then try again." : "Couldn't get your location. Move near a window and try again.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

/** Staff sign in when they arrive, out when they leave, or tell the school they're away. */
export default function StaffSignInCard() {
  const { user } = useAuth();
  const features = useSchoolFeatures();
  const [schoolId, setSchoolId] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [awayOpen, setAwayOpen] = useState(false);
  const [reason, setReason] = useState<string>("sick");
  const [note, setNote] = useState("");
  const [, tick] = useState(0);

  useEffect(() => {
    setSchoolId(localStorage.getItem("activeSchoolId") || localStorage.getItem("schoolId"));
  }, []);

  const load = useCallback(() => {
    if (!schoolId) return;
    fetch(`/api/staff-attendance/me?schoolId=${schoolId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMe(d))
      .catch(() => {});
  }, [schoolId]);
  useEffect(load, [load]);

  // Keep "time on site" fresh
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  // Hidden while KiddiesCheck has staff attendance paused for the school
  if (features.levelFor("staff-attendance") !== "on") return null;
  if (!me?.isStaff || !me.today || !me.settings) return null;
  const { today, settings, week = [] } = me;
  const rec = today.record;
  const tz = settings.timezone;

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    try {
      let location;
      if (settings.locationCheck && (action === "sign-in" || action === "sign-out")) {
        try {
          location = await getFix();
        } catch (e) {
          if (action === "sign-in") throw e;
        }
      }
      const res = await fetch("/api/staff-attendance/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId, action, location, ...extra }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Something went wrong");
      if (action === "sign-in") toast.success(d.record?.status === "late" ? "Signed in. You're a little late today." : "Signed in. Have a great day!");
      if (action === "sign-out") toast.success("Signed out. See you tomorrow!");
      if (action === "away") toast.success("Your school has been told you're away today");
      setAwayOpen(false);
      setNote("");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  };

  const hour = Number(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: tz }));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const GreetIcon = hour < 12 ? Sunrise : hour < 17 ? Sun : Sunset;
  const dateLabel = new Date(`${today.day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const daysIn = week.filter((w) => w.status === "present" || w.status === "late").length;
  const daysSoFar = week.filter((w) => !w.future && w.tracked).length;

  const tone =
    rec?.status === "away"
      ? "from-amber-50 via-white to-white border-amber-200"
      : rec?.signOutAt
        ? "from-slate-50 via-white to-white border-slate-200"
        : rec
          ? "from-emerald-50 via-white to-white border-emerald-200"
          : "from-kc-sky via-white to-kc-cream/60 border-kc-navy/15";

  return (
    <section className={`mt-6 overflow-hidden rounded-2xl border bg-gradient-to-br p-5 shadow-sm sm:p-6 ${tone}`} aria-labelledby="signin-title">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-kc-navy/70">
            <GreetIcon className="h-4 w-4" aria-hidden="true" /> Staff sign-in
          </p>
          <h2 id="signin-title" className="mt-1 font-display text-xl font-semibold text-kc-ink sm:text-2xl">
            {!rec ? `${greet}, ${user?.firstName || "there"}` : rec.status === "away" ? `Away today · ${reasonLabel(rec.awayReason)}` : rec.signOutAt ? "You've signed out" : "You're signed in"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {!rec && (
              <>
                {dateLabel}
                {today.isSchoolDay ? ` · School starts ${fmt12(settings.startTime)}` : " · Not a school day"}
              </>
            )}
            {rec && rec.status !== "away" && rec.signInAt && (
              <>
                In at <strong className="font-semibold text-kc-ink">{timeIn(rec.signInAt, tz)}</strong>
                {rec.status === "late" ? (
                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Late · {lateBy(rec.minutesLate)}</span>
                ) : (
                  <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">On time</span>
                )}
                {rec.signOutAt ? (
                  <>
                    {" "}
                    · Out at <strong className="font-semibold text-kc-ink">{timeIn(rec.signOutAt, tz)}</strong> · {hoursBetween(rec.signInAt, rec.signOutAt)} at school
                  </>
                ) : (
                  <> · {hoursBetween(rec.signInAt, new Date())} so far</>
                )}
              </>
            )}
            {rec?.status === "away" && (
              <>
                {rec.note ? `“${rec.note}”` : "Your school leaders can see this."}
                {rec.source === "leader" && " Recorded by a school leader."}
              </>
            )}
          </p>
          {settings.locationCheck && !rec && (
            <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> Your school checks you&apos;re on site, so your phone will ask to share its location.
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
          {!rec && (
            <>
              <button
                type="button"
                onClick={() => act("sign-in")}
                disabled={!!busy}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-kc-navy px-6 py-3.5 text-base font-semibold text-white shadow-lg shadow-kc-navy/25 transition hover:-translate-y-0.5 hover:bg-kc-ink disabled:translate-y-0 disabled:opacity-70"
              >
                {busy === "sign-in" ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-5 w-5" aria-hidden="true" />}
                {busy === "sign-in" ? (settings.locationCheck ? "Checking location…" : "Signing in…") : "I'm here, sign in"}
              </button>
              <button type="button" onClick={() => setAwayOpen((v) => !v)} className="text-sm font-semibold text-slate-600 hover:text-kc-navy" aria-expanded={awayOpen}>
                I&apos;m away today
              </button>
            </>
          )}
          {rec && rec.status !== "away" && !rec.signOutAt && (
            <button
              type="button"
              onClick={() => act("sign-out")}
              disabled={!!busy}
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3 font-semibold text-kc-ink shadow-sm transition hover:border-kc-navy/40 hover:text-kc-navy disabled:opacity-70"
            >
              {busy === "sign-out" ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <LogOut className="h-5 w-5" aria-hidden="true" />}
              Sign out for the day
            </button>
          )}
          {rec?.status === "away" && (
            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              <button type="button" onClick={() => act("sign-in")} disabled={!!busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-kc-navy px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-70">
                {busy === "sign-in" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />} I came in after all
              </button>
              {rec.source === "self" && (
                <button type="button" onClick={() => act("undo-away")} disabled={!!busy} className="inline-flex items-center justify-center gap-1 text-sm font-semibold text-slate-600 hover:text-kc-navy">
                  <Undo2 className="h-4 w-4" aria-hidden="true" /> Undo
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {awayOpen && !rec && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
          <p id="away-reason" className="text-sm font-medium text-kc-ink">
            Why are you away today?
          </p>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-labelledby="away-reason">
            {REASONS.map((r) => {
              const on = reason === r.value;
              const Icon = r.icon;
              return (
                <button
                  key={r.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setReason(r.value)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${on ? "border-kc-navy bg-kc-navy text-white" : "border-slate-200 text-slate-600 hover:border-kc-navy/30"}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" /> {r.label}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
              placeholder="A short note for your school leader (optional)"
              aria-label="Note (optional)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-kc-navy/40 focus:outline-none focus:ring-2 focus:ring-kc-navy/15"
            />
            <button type="button" onClick={() => act("away", { reason, note })} disabled={!!busy} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-kc-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-70">
              {busy === "away" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Tell my school
            </button>
          </div>
        </div>
      )}

      {week.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-200/70 pt-4 text-sm text-slate-600">
          <span className="flex items-center gap-1.5 font-medium">
            <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" /> This week
          </span>
          <ol className="flex gap-1.5" aria-label="This week's attendance">
            {week.map((w) => {
              const cls =
                w.status === "present"
                  ? "bg-emerald-500 text-white"
                  : w.status === "late"
                    ? "bg-amber-400 text-kc-ink"
                    : w.status === "away"
                      ? "bg-slate-300 text-slate-700"
                      : w.future || !w.tracked
                        ? "border border-dashed border-slate-300 text-slate-400"
                        : w.day === today.day
                          ? "border-2 border-kc-navy text-kc-navy"
                          : "bg-red-100 text-red-700";
              const word = w.status === "present" ? "on time" : w.status === "late" ? "late" : w.status === "away" ? "away" : w.future ? "coming up" : !w.tracked ? "before sign-in started" : w.day === today.day ? "today" : "not signed in";
              return (
                <li key={w.day} className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${cls}`} title={`${w.day}: ${word}`} aria-label={`${w.day}: ${word}`}>
                  {DAY_LETTERS[w.weekday]}
                </li>
              );
            })}
          </ol>
          <span>
            {daysIn} of {daysSoFar} day{daysSoFar === 1 ? "" : "s"} in
          </span>
        </div>
      )}
    </section>
  );
}
