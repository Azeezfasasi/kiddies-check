"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, BarChart3, CheckCircle2, ChevronLeft, ChevronRight, Filter, Loader2, Pencil, RotateCcw, Search, X } from "lucide-react";
import toast from "react-hot-toast";
import { type BankItem, DIFFICULTY, DifficultyPill, fmtDay } from "./bankUi";
import { cachedFetch } from "@/utils/clientCache";

type Facets = { topics: { name: string; count: number }[]; academicYears: string[]; terms: string[]; archived: number };
type Option = { _id: string; name: string; section?: string };

export type BrowserFilters = {
  q: string;
  subjectId: string;
  classId: string;
  difficulty: string;
  topic: string;
  term: string;
  academicYear: string;
  mine: boolean;
  from: string;
  to: string;
  sort: string;
  archived: boolean;
  // "", "objective" or "theory"
  kind: string;
};

const EMPTY: BrowserFilters = { q: "", subjectId: "", classId: "", difficulty: "", topic: "", term: "", academicYear: "", mine: false, from: "", to: "", sort: "newest", archived: false, kind: "" };
const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-kc-ink focus:border-kc-navy focus:outline-none focus:ring-2 focus:ring-kc-navy/15";

/**
 * Search and filter a school's question bank.
 *  - "pick": tick questions and add them to an exam (`onPick`)
 *  - "manage": edit or archive (`onEdit`), for the Question Bank page
 */
export default function QuestionBankBrowser({
  schoolId,
  mode,
  initial,
  exclude = [],
  onPick,
  onEdit,
  refreshKey = 0,
  fixedKind,
}: {
  schoolId: string;
  mode: "pick" | "manage";
  initial?: Partial<BrowserFilters>;
  exclude?: string[];
  onPick?: (items: BankItem[]) => void;
  onEdit?: (item: BankItem) => void;
  refreshKey?: number;
  /** Always limit to this kind (e.g. an objective-only exam can't take theory questions) */
  fixedKind?: "objective" | "theory";
}) {
  const [filters, setFilters] = useState<BrowserFilters>({ ...EMPTY, ...initial });
  const [query, setQuery] = useState(initial?.q || "");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: BankItem[]; total: number; pages: number; facets: Facets } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [subjects, setSubjects] = useState<Option[]>([]);
  const [classes, setClasses] = useState<Option[]>([]);
  const [picked, setPicked] = useState<Map<string, BankItem>>(new Map());
  const [moreOpen, setMoreOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/teacher/subjects?schoolId=${schoolId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSubjects(d?.subjects || []))
      .catch(() => {});
    cachedFetch(`/api/teacher/classes?schoolId=${schoolId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setClasses(d?.classes || []))
      .catch(() => {});
  }, [schoolId]);

  // Search as you type, after a short pause
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === query ? f : { ...f, q: query })), 350);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => setPage(1), [filters]);

  const excludeKey = exclude.join(",");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ schoolId, page: String(page), limit: "15", sort: filters.sort });
      for (const k of ["q", "subjectId", "classId", "difficulty", "topic", "term", "academicYear", "from", "to"] as const) if (filters[k]) qs.set(k, filters[k]);
      if (filters.mine) qs.set("mine", "1");
      if (filters.archived) qs.set("archived", "1");
      if (excludeKey) qs.set("exclude", excludeKey);
      const kind = fixedKind || filters.kind;
      if (kind) qs.set("kind", kind);
      const res = await fetch(`/api/question-bank?${qs}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't load the question bank");
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the question bank");
    } finally {
      setLoading(false);
    }
  }, [schoolId, page, filters, excludeKey, fixedKind]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const set = (patch: Partial<BrowserFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const activeCount = useMemo(
    () => ["subjectId", "classId", "difficulty", "topic", "term", "academicYear", "from", "to"].filter((k) => filters[k as keyof BrowserFilters]).length + (filters.mine ? 1 : 0),
    [filters]
  );
  const toggle = (item: BankItem) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(item._id)) next.delete(item._id);
      else next.set(item._id, item);
      return next;
    });

  const archive = async (item: BankItem, action: "archive" | "restore") => {
    setBusy(item._id);
    try {
      const res = await fetch(`/api/question-bank/${item._id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.message || "Couldn't update the question");
      toast.success(action === "archive" ? "Question archived" : "Question restored");
      load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't update the question");
    } finally {
      setBusy(null);
    }
  };

  const facets = data?.facets;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Search and filters */}
      <div className="space-y-3 border-b border-slate-100 pb-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">Search questions</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search question text, answers or topics" className={`${field} pl-9`} />
          </label>
          <select value={filters.subjectId} onChange={(e) => set({ subjectId: e.target.value })} aria-label="Subject" className={`${field} sm:w-48`}>
            <option value="">All subjects</option>
            {subjects.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition ${moreOpen || activeCount ? "border-kc-navy/30 bg-kc-sky text-kc-navy" : "border-slate-200 text-slate-600 hover:border-kc-navy/30"}`}
          >
            <Filter className="h-4 w-4" aria-hidden="true" /> Filters{activeCount ? ` · ${activeCount}` : ""}
          </button>
        </div>

        {/* Quick chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(DIFFICULTY) as (keyof typeof DIFFICULTY)[]).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={filters.difficulty === d}
              onClick={() => set({ difficulty: filters.difficulty === d ? "" : d })}
              className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${filters.difficulty === d ? DIFFICULTY[d].className : "bg-white text-slate-500 ring-slate-200 hover:ring-slate-300"}`}
            >
              {DIFFICULTY[d].label}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
          <button
            type="button"
            aria-pressed={filters.mine}
            onClick={() => set({ mine: !filters.mine })}
            className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${filters.mine ? "bg-kc-navy text-white ring-kc-navy" : "bg-white text-slate-500 ring-slate-200 hover:ring-slate-300"}`}
          >
            Only my questions
          </button>
          {(facets?.topics || []).slice(0, 8).map((t) => (
            <button
              key={t.name}
              type="button"
              aria-pressed={filters.topic === t.name}
              onClick={() => set({ topic: filters.topic === t.name ? "" : t.name })}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 transition ${filters.topic === t.name ? "bg-kc-sky text-kc-navy ring-kc-navy/30" : "bg-white text-slate-500 ring-slate-200 hover:ring-slate-300"}`}
            >
              # {t.name} <span className="text-slate-400">{t.count}</span>
            </button>
          ))}
        </div>

        {moreOpen && (
          <div className="kc-anim-drop grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4">
            {!fixedKind && (
              <label className="text-xs font-medium text-slate-600">
                Question type
                <select value={filters.kind} onChange={(e) => set({ kind: e.target.value })} className={`${field} mt-1`}>
                  <option value="">Objective and theory</option>
                  <option value="objective">Objective only</option>
                  <option value="theory">Theory only</option>
                </select>
              </label>
            )}
            <label className="text-xs font-medium text-slate-600">
              Class
              <select value={filters.classId} onChange={(e) => set({ classId: e.target.value })} className={`${field} mt-1`}>
                <option value="">Any class</option>
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                    {c.section ? ` ${c.section}` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">
              Topic
              <select value={filters.topic} onChange={(e) => set({ topic: e.target.value })} className={`${field} mt-1`}>
                <option value="">Any topic</option>
                {(facets?.topics || []).map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({t.count})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">
              Term
              <select value={filters.term} onChange={(e) => set({ term: e.target.value })} className={`${field} mt-1`}>
                <option value="">Any term</option>
                {(facets?.terms || []).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">
              Session
              <select value={filters.academicYear} onChange={(e) => set({ academicYear: e.target.value })} className={`${field} mt-1`}>
                <option value="">Any session</option>
                {(facets?.academicYears || []).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-600">
              Added from
              <input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} className={`${field} mt-1`} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Added to
              <input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} className={`${field} mt-1`} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Sort
              <select value={filters.sort} onChange={(e) => set({ sort: e.target.value })} className={`${field} mt-1`}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="most-used">Most used</option>
              </select>
            </label>
            <div className="flex items-end gap-2">
              {mode === "manage" && (
                <label className="mb-2 inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                  <input type="checkbox" checked={filters.archived} onChange={(e) => set({ archived: e.target.checked })} className="h-4 w-4 accent-kc-navy" />
                  Archived ({facets?.archived ?? 0})
                </label>
              )}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setFilters({ ...EMPTY, archived: filters.archived });
                }}
                className="mb-1 ml-auto text-xs font-semibold text-kc-navy hover:underline"
              >
                Clear filters
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      <div className="flex items-center justify-between py-3 text-sm text-slate-500" aria-live="polite">
        <span>{data ? `${data.total} question${data.total === 1 ? "" : "s"}${filters.archived ? " archived" : ""}` : " "}</span>
        {loading && data && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      </div>
      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {!data && loading ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-16 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Loading the question bank…
        </div>
      ) : data && data.items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
          <p className="font-medium text-kc-ink">{filters.archived ? "No archived questions." : "No questions match."}</p>
          <p className="mt-1 text-sm text-slate-500">
            {filters.archived ? "Archived questions show up here." : "Questions are added automatically whenever an exam is saved. Try fewer filters."}
          </p>
        </div>
      ) : (
        <ul className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
          {data?.items.map((item) => {
            const on = picked.has(item._id);
            return (
              <li key={item._id}>
                <article
                  className={`rounded-2xl border bg-white p-4 shadow-sm transition ${on ? "border-kc-navy ring-2 ring-kc-navy/20" : "border-slate-200/70"} ${mode === "pick" ? "cursor-pointer hover:border-kc-navy/40" : ""}`}
                  onClick={mode === "pick" ? () => toggle(item) : undefined}
                >
                  <div className="flex items-start gap-3">
                    {mode === "pick" && (
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => toggle(item)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Select: ${item.text}`}
                        className="mt-1 h-4 w-4 shrink-0 accent-kc-navy"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {item.subject && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{item.subject.name}</span>}
                        {item.class && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{item.class.name}</span>}
                        <DifficultyPill value={item.difficulty} />
                        {item.topics.map((t) => (
                          <span key={t} className="rounded-full bg-kc-sky px-2 py-0.5 font-medium text-kc-navy">
                            # {t}
                          </span>
                        ))}
                        <span className="ml-auto text-slate-400">
                          {item.marks} mark{item.marks === 1 ? "" : "s"}
                          {item.type === "true-false" ? " · True/False" : item.type === "theory" ? " · Theory" : ""}
                        </span>
                      </div>
                      <p className="mt-2 whitespace-pre-line font-medium text-kc-ink">{item.text}</p>
                      {item.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.imageUrl} alt="Question diagram" className="mt-2 max-h-36 rounded-lg border border-slate-200" />
                      )}
                      {item.type === "theory" && (
                        <div className="mt-2 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900">
                          <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">Theory · marked by a teacher</p>
                          {item.markingGuide ? <p className="mt-1 line-clamp-3 whitespace-pre-line">Guide: {item.markingGuide}</p> : <p className="mt-1 text-violet-700/80">No marking guide yet</p>}
                        </div>
                      )}
                      <ol className={`mt-2 grid gap-1 sm:grid-cols-2 ${item.type === "theory" ? "hidden" : ""}`}>
                        {item.options.map((o, i) => (
                          <li key={i} className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm ${o.isCorrect ? "bg-emerald-50 font-medium text-emerald-800" : "text-slate-600"}`}>
                            {o.isCorrect ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-label="Correct answer" /> : <span className="w-4 shrink-0 text-center text-xs text-slate-400">{String.fromCharCode(65 + i)}</span>}
                            {o.text}
                          </li>
                        ))}
                      </ol>
                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span>
                          Added {fmtDay(item.createdAt)}
                          {item.createdBy ? ` by ${item.createdBy.name}` : ""}
                        </span>
                        {(item.term || item.academicYear) && <span>{[item.term, item.academicYear].filter(Boolean).join(" · ")}</span>}
                        <span>
                          Used in {item.usedInCount} exam{item.usedInCount === 1 ? "" : "s"}
                        </span>
                        {item.stats.answered > 0 && (
                          <span className="inline-flex items-center gap-1 font-medium text-slate-600" title={`${item.stats.correct} of ${item.stats.answered} answers were correct`}>
                            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" /> {item.stats.rate}% answered correctly ({item.stats.answered} student{item.stats.answered === 1 ? "" : "s"})
                          </span>
                        )}
                        {mode === "manage" && item.canEdit && (
                          <span className="ml-auto flex gap-1">
                            {!item.archived && (
                              <button type="button" onClick={() => onEdit?.(item)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-kc-navy hover:bg-kc-sky">
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy === item._id}
                              onClick={() => archive(item, item.archived ? "restore" : "archive")}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-slate-600 hover:bg-slate-100"
                            >
                              {item.archived ? <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> : <Archive className="h-3.5 w-3.5" aria-hidden="true" />}
                              {item.archived ? "Restore" : "Archive"}
                            </button>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      {data && data.pages > 1 && (
        <nav className="mt-4 flex items-center justify-center gap-3 text-sm" aria-label="Pages">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium text-kc-navy hover:bg-kc-sky disabled:opacity-40">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
          </button>
          <span className="text-slate-500">
            Page {page} of {data.pages}
          </span>
          <button type="button" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium text-kc-navy hover:bg-kc-sky disabled:opacity-40">
            Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      )}

      {mode === "pick" && (
        <div className="sticky bottom-0 -mx-5 mt-4 flex items-center justify-between gap-3 border-t border-slate-100 bg-white/95 px-5 py-3 backdrop-blur">
          <span className="text-sm text-slate-600">
            {picked.size ? `${picked.size} selected · ${[...picked.values()].reduce((n, i) => n + i.marks, 0)} marks` : "Tick the questions you want"}
          </span>
          <div className="flex gap-2">
            {picked.size > 0 && (
              <button type="button" onClick={() => setPicked(new Map())} className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" aria-hidden="true" /> Clear
              </button>
            )}
            <button
              type="button"
              disabled={!picked.size}
              onClick={() => onPick?.([...picked.values()])}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-kc-navy px-5 py-2 text-sm font-semibold text-white shadow-md shadow-kc-navy/20 transition hover:bg-kc-ink disabled:opacity-50"
            >
              Add {picked.size || ""} question{picked.size === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
