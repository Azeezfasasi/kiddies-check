"use client";

import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { BookOpen, CalendarCheck, CornerDownRight, HeartPulse, Loader2, MessageCircle, MessagesSquare, Pencil, Send, Smile, Sparkles, X } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { btn, inputClass } from "@/components/dashboard-ui";
import { can, roleLabel } from "@/utils/roles";

type Person = { _id?: string; firstName?: string; lastName?: string; avatar?: string };
type Reply = { _id: string; author?: Person; authorRole?: string; comment: string; createdAt: string; editedAt?: string; canEdit?: boolean };
type Note = {
  _id: string;
  author?: Person;
  authorRole?: string;
  category?: string;
  title: string;
  comment: string;
  rating?: number;
  createdAt: string;
  editedAt?: string;
  replies?: Reply[];
  canEdit?: boolean;
};

const TOPICS: { value: string; label: string; title: string; icon: ComponentType<{ className?: string }>; chip: string }[] = [
  { value: "general", label: "General", title: "General note", icon: MessageCircle, chip: "bg-slate-100 text-slate-700" },
  { value: "academic", label: "Learning", title: "Learning update", icon: BookOpen, chip: "bg-sky-100 text-sky-800" },
  { value: "behavior", label: "Behaviour", title: "Behaviour", icon: Smile, chip: "bg-amber-100 text-amber-800" },
  { value: "attendance", label: "Attendance", title: "Attendance", icon: CalendarCheck, chip: "bg-rose-100 text-rose-800" },
  { value: "personal", label: "Wellbeing", title: "Wellbeing", icon: Sparkles, chip: "bg-violet-100 text-violet-800" },
  { value: "health", label: "Health", title: "Health", icon: HeartPulse, chip: "bg-emerald-100 text-emerald-800" },
];
const topicOf = (v?: string) => TOPICS.find((t) => t.value === v) || TOPICS[0];

// Parents in warm tones, staff in cool ones
const avatarTone = (role?: string) =>
  role === "parent" ? "from-kc-sun to-orange-400 text-kc-ink" : role === "teacher" ? "from-sky-400 to-kc-navy text-white" : "from-indigo-400 to-violet-600 text-white";

const nameOf = (p?: Person) => (p ? `${p.firstName || ""} ${p.lastName || ""}`.trim() : "") || "Someone";
const initialsOf = (p?: Person) => (p ? `${p.firstName?.[0] || ""}${p.lastName?.[0] || ""}`.toUpperCase() : "") || "?";

function when(date: string) {
  const d = new Date(date);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

function Avatar({ person, role, size = "md" }: { person?: Person; role?: string; size?: "md" | "sm" }) {
  const cls = size === "md" ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs";
  if (person?.avatar) {
    // eslint-disable-next-line @next/next/no-img-element -- profile photo URL
    return <img src={person.avatar} alt="" className={`${cls} shrink-0 rounded-full object-cover`} />;
  }
  return <span className={`${cls} flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold ${avatarTone(role)}`}>{initialsOf(person)}</span>;
}

export default function StudentFeedbackPanel({ studentId, studentName, schoolId, userId, initialFeedback = [], feedbackLoading = false, onClose }) {
  const [feedback, setFeedback] = useState<Note[]>(initialFeedback);
  const [loading, setLoading] = useState(feedbackLoading);
  const { user, isAdmin, isSchoolLeader, isLearningSpecialist, isTeacher, isParent } = useAuth();
  // Staff and parents add feedback and replies; view-only roles (e.g. Viewer) can only read
  const canComment = isAdmin || isSchoolLeader || isLearningSpecialist || isTeacher || isParent || can(user?.role, "academics", "edit");

  // The server marks each note and reply with canEdit: authors edit their own; teachers edit
  // anything on their own students; school leaders, learning specialists and admins edit
  // anything at their school. Fall back to "I wrote it" for data without the flag.
  const currentUserId = String(user?._id || userId || "");
  const canEdit = (entry) => {
    if (typeof entry?.canEdit === "boolean") return entry.canEdit;
    const authorId = String(entry?.author?._id || entry?.author || "");
    return canComment && authorId !== "" && authorId === currentUserId;
  };

  // New note
  const [topic, setTopic] = useState("general");
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);

  // Threads
  const [filter, setFilter] = useState("all");
  const [replyOpen, setReplyOpen] = useState<Record<string, boolean>>({});
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replying, setReplying] = useState<string | null>(null);
  const [editingFeedback, setEditingFeedback] = useState<{ id: string; title: string; comment: string } | null>(null);
  const [editingReply, setEditingReply] = useState<{ feedbackId: string; replyId: string; comment: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (!feedbackLoading && initialFeedback.length === 0) fetchFeedback();
    else setFeedback(initialFeedback);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once when opened
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const fetchFeedback = async () => {
    try {
      setLoading(true);
      const response = await fetch(`/api/teacher/feedback?studentId=${studentId}&schoolId=${schoolId}`, { headers: { "x-user-id": userId } });
      if (response.ok) setFeedback((await response.json()).feedback || []);
    } catch {
      toast.error("Failed to load feedback");
    } finally {
      setLoading(false);
    }
  };

  const post = async () => {
    if (!comment.trim()) {
      composer.current?.focus();
      return toast.error("Write your note first");
    }
    setSubmitting(true);
    try {
      const response = await fetch(`/api/teacher/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": userId },
        body: JSON.stringify({ schoolId, studentId, title: title.trim() || topicOf(topic).title, comment: comment.trim(), category: topic }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Couldn't post your note");
      // A refresh may already have brought it in
      setFeedback((prev) => [data.feedback, ...prev.filter((f) => f._id !== data.feedback._id)]);
      setComment("");
      setTitle("");
      setFilter("all");
      toast.success("Note posted");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't post your note");
    } finally {
      setSubmitting(false);
    }
  };

  const reply = async (id: string) => {
    const text = replyText[id]?.trim();
    if (!text) return;
    setReplying(id);
    try {
      const response = await fetch(`/api/teacher/feedback/${id}?schoolId=${schoolId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-user-id": userId },
        body: JSON.stringify({ action: "add-reply", reply: { comment: text } }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Couldn't send your reply");
      setFeedback((prev) => prev.map((f) => (f._id === id ? data.feedback : f)));
      setReplyText((r) => ({ ...r, [id]: "" }));
      setReplyOpen((r) => ({ ...r, [id]: false }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't send your reply");
    } finally {
      setReplying(null);
    }
  };

  const saveFeedbackEdit = async () => {
    if (!editingFeedback) return;
    if (!editingFeedback.title.trim() || !editingFeedback.comment.trim()) return toast.error("Title and note can't be empty");
    setSavingEdit(true);
    try {
      const response = await fetch(`/api/teacher/feedback/${editingFeedback.id}?schoolId=${schoolId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: editingFeedback.title, comment: editingFeedback.comment }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Failed to update the note");
      setFeedback((prev) => prev.map((f) => (f._id === editingFeedback.id ? data.feedback : f)));
      setEditingFeedback(null);
      toast.success("Note updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update the note");
    } finally {
      setSavingEdit(false);
    }
  };

  const saveReplyEdit = async () => {
    if (!editingReply) return;
    if (!editingReply.comment.trim()) return toast.error("Reply can't be empty");
    setSavingEdit(true);
    try {
      const response = await fetch(`/api/teacher/feedback/${editingReply.feedbackId}?schoolId=${schoolId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "edit-reply", reply: { id: editingReply.replyId, comment: editingReply.comment } }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Failed to update the reply");
      setFeedback((prev) => prev.map((f) => (f._id === editingReply.feedbackId ? data.feedback : f)));
      setEditingReply(null);
      toast.success("Reply updated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update the reply");
    } finally {
      setSavingEdit(false);
    }
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of feedback) c[f.category || "general"] = (c[f.category || "general"] || 0) + 1;
    return c;
  }, [feedback]);
  const shown = filter === "all" ? feedback : feedback.filter((f) => (f.category || "general") === filter);
  const replyCount = feedback.reduce((n, f) => n + (f.replies?.length || 0), 0);
  const firstName = String(studentName || "").split(" ")[0] || "this student";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="kc-anim-drop relative flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-slate-50 shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20">
              <MessagesSquare className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="feedback-title" className="font-display text-xl font-semibold text-kc-ink">
                Notes about {firstName}
              </h2>
              <p className="text-sm text-slate-500">
                {studentName}
                {feedback.length > 0 && (
                  <>
                    {" "}
                    · {feedback.length} note{feedback.length === 1 ? "" : "s"}
                    {replyCount > 0 && `, ${replyCount} repl${replyCount === 1 ? "y" : "ies"}`}
                  </>
                )}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Composer */}
          {canComment && (
            <div className="rounded-2xl border border-kc-navy/10 bg-white p-4 shadow-sm">
              <div className="flex gap-3">
                <Avatar person={user || undefined} role={user?.role} />
                <div className="min-w-0 flex-1 space-y-3">
                  <textarea
                    ref={composer}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) post();
                    }}
                    rows={3}
                    aria-label="Your note"
                    placeholder={isParent ? `Share a question or something the school should know about ${firstName}…` : `Share an update about ${firstName} with their parent and teachers…`}
                    className={`${inputClass} resize-none`}
                  />
                  <div>
                    <p id="fb-topic" className="mb-1.5 text-xs font-medium text-slate-500">
                      What is it about?
                    </p>
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby="fb-topic">
                      {TOPICS.map((t) => {
                        const on = topic === t.value;
                        const Icon = t.icon;
                        return (
                          <button
                            key={t.value}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => setTopic(t.value)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                              on ? "border-kc-navy bg-kc-navy text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-kc-navy/30 hover:text-kc-ink"
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={`Title (optional): ${topicOf(topic).title}`}
                      aria-label="Title (optional)"
                      maxLength={120}
                      className={`${inputClass} sm:flex-1`}
                    />
                    <button type="button" onClick={post} disabled={submitting || !comment.trim()} className={`${btn.primary} justify-center`}>
                      {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                      Post note
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Topic filter */}
          {Object.keys(counts).length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show notes about">
              {[{ value: "all", label: "All", n: feedback.length }, ...TOPICS.filter((t) => counts[t.value]).map((t) => ({ value: t.value, label: t.label, n: counts[t.value] }))].map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${filter === f.value ? "bg-kc-ink text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-kc-ink"}`}
                >
                  {f.label} <span className="tabular-nums opacity-70">{f.n}</span>
                </button>
              ))}
            </div>
          )}

          {/* Threads */}
          {loading ? (
            <div className="flex items-center justify-center py-14">
              <Loader2 className="h-6 w-6 animate-spin text-kc-navy" aria-hidden="true" />
            </div>
          ) : feedback.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-kc-sky text-kc-navy">
                <MessagesSquare className="h-7 w-7" aria-hidden="true" />
              </span>
              <p className="mt-3 font-display text-lg font-semibold text-kc-ink">No notes yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                Notes between {firstName}&apos;s teachers, school leaders and parent will appear here.{canComment ? " Start the conversation above." : ""}
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {shown.map((item) => {
                const t = topicOf(item.category);
                const TopicIcon = t.icon;
                const editing = editingFeedback?.id === item._id;
                return (
                  <li key={item._id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                    <div className="flex items-start gap-3">
                      <Avatar person={item.author} role={item.authorRole} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-semibold text-kc-ink">{nameOf(item.author)}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{roleLabel(item.authorRole)}</span>
                          <span className="text-xs text-slate-400" title={new Date(item.createdAt).toLocaleString()}>
                            {when(item.createdAt)}
                            {item.editedAt && " · edited"}
                          </span>
                        </div>

                        {editing ? (
                          <div className="mt-3 space-y-2">
                            <input value={editingFeedback.title} onChange={(e) => setEditingFeedback({ ...editingFeedback, title: e.target.value })} aria-label="Title" className={inputClass} />
                            <textarea value={editingFeedback.comment} onChange={(e) => setEditingFeedback({ ...editingFeedback, comment: e.target.value })} rows={4} aria-label="Note" className={`${inputClass} resize-none`} />
                            <div className="flex justify-end gap-2">
                              <button type="button" onClick={() => setEditingFeedback(null)} disabled={savingEdit} className={btn.secondary}>
                                Cancel
                              </button>
                              <button type="button" onClick={saveFeedbackEdit} disabled={savingEdit} className={btn.primary}>
                                {savingEdit && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save changes
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${t.chip}`}>
                                <TopicIcon className="h-3 w-3" aria-hidden="true" /> {t.label}
                              </span>
                              <h3 className="font-semibold text-kc-ink">{item.title}</h3>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{item.comment}</p>
                            {item.rating ? (
                              <p className="mt-1 text-sm text-amber-500" aria-label={`Rated ${item.rating} out of 5`}>
                                {"★".repeat(item.rating)}
                                <span className="text-slate-300">{"★".repeat(5 - item.rating)}</span>
                              </p>
                            ) : null}
                            <div className="mt-2 flex items-center gap-1">
                              {canComment && (
                                <button
                                  type="button"
                                  onClick={() => setReplyOpen((r) => ({ ...r, [item._id]: !r[item._id] }))}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-kc-navy hover:bg-kc-sky/60"
                                >
                                  <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" /> Reply
                                </button>
                              )}
                              {canEdit(item) && (
                                <button
                                  type="button"
                                  onClick={() => setEditingFeedback({ id: item._id, title: item.title, comment: item.comment })}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-kc-ink"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
                                </button>
                              )}
                            </div>
                          </>
                        )}

                        {/* Replies */}
                        {(item.replies?.length || replyOpen[item._id]) && (
                          <div className="mt-3 space-y-3 border-l-2 border-kc-sky pl-3 sm:pl-4">
                            {item.replies?.map((r) => (
                              <div key={r._id} className="flex items-start gap-2.5">
                                <Avatar person={r.author} role={r.authorRole} size="sm" />
                                <div className="min-w-0 flex-1 rounded-xl bg-slate-50 px-3 py-2">
                                  <div className="flex flex-wrap items-center gap-x-2">
                                    <span className="text-sm font-semibold text-kc-ink">{nameOf(r.author)}</span>
                                    <span className="text-[11px] text-slate-500">{roleLabel(r.authorRole)}</span>
                                    <span className="text-[11px] text-slate-400" title={new Date(r.createdAt).toLocaleString()}>
                                      · {when(r.createdAt)}
                                      {r.editedAt && " · edited"}
                                    </span>
                                    {canEdit(r) && editingReply?.replyId !== r._id && (
                                      <button
                                        type="button"
                                        onClick={() => setEditingReply({ feedbackId: item._id, replyId: r._id, comment: r.comment || "" })}
                                        className="ml-auto rounded p-1 text-slate-400 hover:bg-white hover:text-kc-navy"
                                        aria-label="Edit reply"
                                      >
                                        <Pencil className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                  {editingReply?.replyId === r._id ? (
                                    <div className="mt-1.5 space-y-2">
                                      <textarea value={editingReply.comment} onChange={(e) => setEditingReply({ ...editingReply, comment: e.target.value })} rows={2} aria-label="Edit reply" className={`${inputClass} resize-none`} />
                                      <div className="flex justify-end gap-2">
                                        <button type="button" onClick={() => setEditingReply(null)} disabled={savingEdit} className={btn.secondary}>
                                          Cancel
                                        </button>
                                        <button type="button" onClick={saveReplyEdit} disabled={savingEdit} className={btn.primary}>
                                          {savingEdit && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />} Save
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-700">{r.comment}</p>
                                  )}
                                </div>
                              </div>
                            ))}
                            {replyOpen[item._id] && canComment && (
                              <div className="flex items-start gap-2.5">
                                <Avatar person={user || undefined} role={user?.role} size="sm" />
                                <div className="flex min-w-0 flex-1 items-end gap-2">
                                  <textarea
                                    autoFocus
                                    value={replyText[item._id] || ""}
                                    onChange={(e) => setReplyText((x) => ({ ...x, [item._id]: e.target.value }))}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) reply(item._id);
                                    }}
                                    rows={2}
                                    aria-label={`Reply to ${nameOf(item.author)}`}
                                    placeholder={`Reply to ${nameOf(item.author).split(" ")[0]}…`}
                                    className={`${inputClass} resize-none`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => reply(item._id)}
                                    disabled={replying === item._id || !replyText[item._id]?.trim()}
                                    className={`${btn.primary} shrink-0 px-3`}
                                    aria-label="Send reply"
                                  >
                                    {replying === item._id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
