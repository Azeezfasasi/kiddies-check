"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Loader2, Plus, Tag, X } from "lucide-react";
import { cleanTopicName, MAX_TOPICS_PER_ASSESSMENT, TOPIC_HINT, TOPIC_NAME_MAX, topicKey } from "@/utils/topics";

export type TopicChip = { _id: string; name: string };
type Option = { kind: "topic"; topic: TopicChip } | { kind: "add"; name: string };

/**
 * Choose one or more topics of a subject, or add a new one (shared with CBT questions).
 * Names that only differ in capitals or spaces find the existing topic.
 * Keyboard: type to search, Up/Down to move, Enter to choose, Backspace on an empty box removes the last topic.
 */
export default function TopicPicker({
  schoolId,
  subjectId,
  classId,
  value,
  onChange,
  disabled,
  id,
  label = "Topics",
}: {
  schoolId: string;
  subjectId: string;
  classId?: string;
  value: TopicChip[];
  onChange: (next: TopicChip[]) => void;
  disabled?: boolean;
  id?: string;
  label?: string;
}) {
  const autoId = useId();
  const inputId = id || `topic-${autoId}`;
  const listId = `${inputId}-list`;
  const [all, setAll] = useState<TopicChip[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAll([]);
    setLoadError("");
    if (!schoolId || !subjectId) return;
    let live = true;
    setLoading(true);
    fetch(`/api/topics?schoolId=${schoolId}&subjectId=${subjectId}${classId ? `&classId=${classId}` : ""}&limit=500`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (!live) return;
        if (!ok || !d.success) throw new Error(d.message || "Couldn't load topics");
        setAll((d.topics || []).map((t: TopicChip) => ({ _id: t._id, name: t.name })));
      })
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : "Couldn't load topics"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [schoolId, subjectId, classId]);

  // Close the list when clicking elsewhere
  useEffect(() => {
    const onDown = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const chosen = useMemo(() => new Set(value.map((t) => t._id)), [value]);
  const full = value.length >= MAX_TOPICS_PER_ASSESSMENT;
  const options = useMemo<Option[]>(() => {
    const q = topicKey(query);
    const matches = all.filter((t) => !chosen.has(t._id) && (!q || t.name.toLowerCase().includes(q))).slice(0, 30);
    const exact = all.some((t) => t.name.toLowerCase() === q) || value.some((t) => t.name.toLowerCase() === q);
    return [...matches.map((topic) => ({ kind: "topic" as const, topic })), ...(q && !exact ? [{ kind: "add" as const, name: cleanTopicName(query) }] : [])];
  }, [all, chosen, query, value]);

  useEffect(() => setActive(0), [query, open]);

  const pick = (topic: TopicChip) => {
    if (chosen.has(topic._id) || full) return;
    onChange([...value, topic]);
    setQuery("");
    setError("");
  };

  const add = async (name: string) => {
    if (!name || full) return;
    setAdding(true);
    setError("");
    try {
      const res = await fetch("/api/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ schoolId, subjectId, name, classIds: classId ? [classId] : [] }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.message || "Couldn't add the topic");
      const topic = { _id: d.topic._id, name: d.topic.name };
      setAll((list) => (list.some((t) => t._id === topic._id) ? list : [...list, topic].sort((a, b) => a.name.localeCompare(b.name))));
      pick(topic);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add the topic");
    } finally {
      setAdding(false);
    }
  };

  const choose = (o: Option | undefined) => {
    if (!o) return;
    if (o.kind === "topic") pick(o.topic);
    else add(o.name);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(options.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      // Never submit the surrounding form from here
      e.preventDefault();
      if (open || query) choose(options[active]);
    } else if (e.key === "Escape") {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      }
    } else if (e.key === "Backspace" && !query && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const noSubject = !subjectId;
  const off = disabled || noSubject;
  const showList = open && !off && !full && (options.length > 0 || loading);

  return (
    <div ref={wrap} className="relative">
      <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label} <span className="font-normal text-slate-400">(optional)</span>
      </label>
      <div
        className={`flex min-h-[2.75rem] flex-wrap items-center gap-1.5 rounded-xl border bg-white px-2 py-1.5 transition focus-within:border-kc-navy focus-within:ring-2 focus-within:ring-kc-navy/15 ${
          off ? "border-slate-200 bg-slate-50" : "border-slate-200"
        }`}
        onClick={() => !off && document.getElementById(inputId)?.focus()}
      >
        {value.map((t) => (
          <span key={t._id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-kc-sky px-2.5 py-1 text-xs font-semibold text-kc-navy">
            <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t.name}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(value.filter((x) => x._id !== t._id));
              }}
              disabled={disabled}
              className="-mr-1 rounded-full p-0.5 hover:bg-kc-navy/10 focus:outline-none focus:ring-2 focus:ring-kc-navy/30"
              aria-label={`Remove topic ${t.name}`}
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && options[active] ? `${listId}-${active}` : undefined}
          aria-describedby={`${inputId}-hint`}
          value={query}
          maxLength={TOPIC_NAME_MAX}
          disabled={off || full}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder={noSubject ? "Choose a subject first" : full ? `Up to ${MAX_TOPICS_PER_ASSESSMENT} topics` : value.length ? "Add another…" : "Search or add a topic"}
          className="min-w-[8rem] flex-1 border-0 bg-transparent px-1 py-1 text-sm text-kc-ink placeholder:text-slate-400 focus:outline-none focus:ring-0 disabled:cursor-not-allowed"
          autoComplete="off"
        />
        {(loading || adding) && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" aria-hidden="true" />}
      </div>

      {showList && (
        <ul id={listId} role="listbox" aria-label={`${label} for this subject`} className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {loading && !options.length ? (
            <li className="px-3 py-2 text-sm text-slate-500">Loading topics…</li>
          ) : (
            options.map((o, i) => (
              <li
                key={o.kind === "topic" ? o.topic._id : `add-${o.name}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-sm ${i === active ? "bg-kc-sky/70 text-kc-navy" : "text-kc-ink"}`}
              >
                {o.kind === "topic" ? (
                  <>
                    <Tag className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" /> <span className="truncate">{o.topic.name}</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">Add &ldquo;{o.name}&rdquo; as a new topic</span>
                  </>
                )}
              </li>
            ))
          )}
        </ul>
      )}

      <p id={`${inputId}-hint`} className={`mt-1 text-xs ${error || loadError ? "text-red-600" : "text-slate-500"}`} role={error ? "alert" : undefined}>
        {error || loadError || TOPIC_HINT}
      </p>
    </div>
  );
}
