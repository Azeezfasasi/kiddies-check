"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, Check, GitMerge, Loader2, Pencil, Plus, Tags, X } from "lucide-react";
import { toast } from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";
import { cleanTopicName, TOPIC_NAME_MAX } from "@/utils/topics";

type Subject = { _id: string; name: string };
type Topic = { _id: string; name: string; subject: string; archived: boolean; usage?: { assessments: number; questions: number } };
type Mode = { kind: "rename"; id: string; name: string } | { kind: "merge"; id: string; into: string } | null;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** School leaders keep each subject's topic list tidy: add, rename, merge and archive topics. */
export default function TopicManager({ schoolId, subjects, onClose }: { schoolId: string; subjects: Subject[]; onClose: () => void }) {
  const [subjectId, setSubjectId] = useState(subjects[0]?._id || "");
  const [showArchived, setShowArchived] = useState(false);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [mode, setMode] = useState<Mode>(null);
  const [newName, setNewName] = useState("");

  const load = useCallback(async () => {
    if (!subjectId) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/topics?schoolId=${schoolId}&subjectId=${subjectId}&usage=1${showArchived ? "&archived=1" : ""}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "Couldn't load topics");
      setTopics(data.topics || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load topics");
    } finally {
      setLoading(false);
    }
  }, [schoolId, subjectId, showArchived]);

  useEffect(() => {
    setMode(null);
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && (mode ? setMode(null) : onClose());
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, mode, onClose]);

  const call = async (key: string, url: string, method: string, body: Record<string, unknown>, done: string) => {
    setBusy(key);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ schoolId, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.message || "Couldn't save");
      toast.success(data.existed ? `"${data.topic?.name}" is already in the list` : data.message || done);
      setMode(null);
      await load();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
      return false;
    } finally {
      setBusy("");
    }
  };

  const add = async () => {
    const name = cleanTopicName(newName);
    if (!name) return;
    if (await call("add", "/api/topics", "POST", { subjectId, name }, "Topic added")) setNewName("");
  };

  const others = useMemo(() => (mode?.kind === "merge" ? topics.filter((t) => t._id !== mode.id && !t.archived) : []), [mode, topics]);
  const subjectName = subjects.find((s) => s._id === subjectId)?.name || "this subject";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="topics-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={() => !busy && onClose()} />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20">
                <Tags className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 id="topics-title" className="font-display text-xl font-semibold text-kc-ink">
                  Topics
                </h2>
                <p className="text-sm text-slate-500">One list per subject, shared by assessments and CBT questions.</p>
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={!!busy} className={btn.icon} aria-label="Close">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="topics-subject" className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Subject
              </label>
              <select id="topics-subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className={`${inputClass} mt-1`}>
                {subjects.map((s) => (
                  <option key={s._id} value={s._id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Which topics">
              {[
                { v: false, label: "In use" },
                { v: true, label: "Archived" },
              ].map((t) => (
                <button
                  key={t.label}
                  type="button"
                  role="tab"
                  aria-selected={showArchived === t.v}
                  onClick={() => setShowArchived(t.v)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${showArchived === t.v ? "bg-white text-kc-navy shadow-sm" : "text-slate-500 hover:text-kc-ink"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {!subjects.length ? (
            <p className="py-8 text-center text-sm text-slate-500">Add subjects to your school first.</p>
          ) : (
            <>
              {!showArchived && (
                <form
                  className="mb-3 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    add();
                  }}
                >
                  <label htmlFor="topics-new" className="sr-only">
                    New topic for {subjectName}
                  </label>
                  <input
                    id="topics-new"
                    value={newName}
                    maxLength={TOPIC_NAME_MAX}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={`Add a topic to ${subjectName}`}
                    className={`${inputClass} flex-1`}
                  />
                  <button type="submit" disabled={!cleanTopicName(newName) || busy === "add"} className={btn.secondary}>
                    {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />} Add
                  </button>
                </form>
              )}

              {loading ? (
                <p className="flex items-center gap-2 py-8 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading topics…
                </p>
              ) : error ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                  {error}{" "}
                  <button type="button" onClick={load} className="font-semibold underline">
                    Try again
                  </button>
                </div>
              ) : !topics.length ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  {showArchived ? `No archived topics in ${subjectName}.` : `No topics in ${subjectName} yet. Teachers can add them while recording, or add one above.`}
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {topics.map((t) => {
                    const used = t.usage ? [plural(t.usage.assessments, "assessment"), plural(t.usage.questions, "CBT question")].join(" · ") : "";
                    const editing = mode && mode.id === t._id ? mode : null;
                    return (
                      <li key={t._id} className="px-3 py-2.5">
                        {editing?.kind === "rename" ? (
                          <form
                            className="flex flex-wrap items-center gap-2"
                            onSubmit={(e) => {
                              e.preventDefault();
                              call(t._id, `/api/topics/${t._id}`, "PATCH", { name: editing.name }, "Topic renamed");
                            }}
                          >
                            <label htmlFor={`rename-${t._id}`} className="sr-only">
                              New name for {t.name}
                            </label>
                            <input
                              id={`rename-${t._id}`}
                              autoFocus
                              value={editing.name}
                              maxLength={TOPIC_NAME_MAX}
                              onChange={(e) => setMode({ ...editing, name: e.target.value })}
                              className={`${inputClass} min-w-0 flex-1`}
                            />
                            <button type="submit" disabled={!cleanTopicName(editing.name) || busy === t._id} className={btn.primary}>
                              {busy === t._id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />} Save
                            </button>
                            <button type="button" onClick={() => setMode(null)} className={btn.ghost}>
                              Cancel
                            </button>
                          </form>
                        ) : editing?.kind === "merge" ? (
                          <div className="space-y-2">
                            <label htmlFor={`merge-${t._id}`} className="block text-sm text-kc-ink">
                              Merge <span className="font-semibold">{t.name}</span> into
                            </label>
                            <div className="flex flex-wrap gap-2">
                              <select id={`merge-${t._id}`} value={editing.into} onChange={(e) => setMode({ ...editing, into: e.target.value })} className={`${inputClass} min-w-0 flex-1`}>
                                <option value="">Choose a topic…</option>
                                {others.map((o) => (
                                  <option key={o._id} value={o._id}>
                                    {o.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={!editing.into || busy === t._id}
                                onClick={() => call(t._id, `/api/topics/${t._id}`, "PATCH", { mergeInto: editing.into }, "Topics merged")}
                                className={btn.primary}
                              >
                                {busy === t._id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <GitMerge className="h-4 w-4" aria-hidden="true" />} Merge
                              </button>
                              <button type="button" onClick={() => setMode(null)} className={btn.ghost}>
                                Cancel
                              </button>
                            </div>
                            <p className="text-xs text-slate-500">
                              Its {used || "records"} move to the chosen topic, and typing &ldquo;{t.name}&rdquo; later finds that topic. Nothing is deleted.
                            </p>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-kc-ink">{t.name}</p>
                              {used && <p className="text-xs text-slate-500">{used}</p>}
                            </div>
                            {!t.archived && (
                              <>
                                <button type="button" onClick={() => setMode({ kind: "rename", id: t._id, name: t.name })} className={btn.icon} aria-label={`Rename ${t.name}`} title="Rename">
                                  <Pencil className="h-4 w-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMode({ kind: "merge", id: t._id, into: "" })}
                                  disabled={topics.length < 2}
                                  className={btn.icon}
                                  aria-label={`Merge ${t.name} into another topic`}
                                  title="Merge into another topic"
                                >
                                  <GitMerge className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              disabled={busy === t._id}
                              onClick={() => call(t._id, `/api/topics/${t._id}`, "PATCH", { archived: !t.archived }, t.archived ? "Topic restored" : "Topic archived")}
                              className={btn.icon}
                              aria-label={t.archived ? `Restore ${t.name}` : `Archive ${t.name}`}
                              title={t.archived ? "Restore" : "Archive (hide from the topic picker)"}
                            >
                              {busy === t._id ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                              ) : t.archived ? (
                                <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                              ) : (
                                <Archive className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-3 text-xs text-slate-500">Archived topics stay on the records that use them; they just can&apos;t be picked for new ones.</p>
            </>
          )}
        </div>

        <div className="flex justify-end border-t border-slate-100 bg-slate-50 px-5 py-3">
          <button type="button" onClick={onClose} disabled={!!busy} className={btn.secondary}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
