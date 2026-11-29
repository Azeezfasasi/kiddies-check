"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Edit2,
  Trash2,
  Loader,
  Calendar,
  CheckCircle,
  XCircle,
  Sun,
  Snowflake,
  Leaf,
  Clock,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/context/AuthContext";
import { can } from "@/utils/roles";

const TERM_ICONS = {
  first: Sun,
  second: Leaf,
  third: Snowflake,
};

const TERM_LABELS = {
  first: "First Term",
  second: "Second Term",
  third: "Third Term",
};

export default function AcademicCalendarPage() {
  const router = useRouter();
  const { user } = useAuth();
  // IT Support can view the calendar but not change it.
  const canEdit = ["admin"].includes(user?.role) || can(user?.role, "calendar", "edit");
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingTerm, setEditingTerm] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [token, setToken] = useState("");

  const [formData, setFormData] = useState({
    session: "",
    term: "first",
    startDate: "",
    endDate: "",
    isCurrent: false,
    holidays: [],
  });

  const [holidayForm, setHolidayForm] = useState({
    name: "",
    date: "",
    type: "public",
    description: "",
  });

  useEffect(() => {
    const t = localStorage.getItem("token");
    if (!t) {
      router.push("/login");
      return;
    }
    setToken(t);
    fetchTerms(t);
  }, [router]);

  const fetchTerms = async (t) => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/academic-calendar", {
        headers: { Authorization: `Bearer ${t}` },
      });
      const data = await res.json();
      if (data.success) {
        setTerms(data.terms || []);
      } else {
        toast.error(data.message || "Failed to load terms");
      }
    } catch (error) {
      console.error(error);
      toast.error("Failed to load academic calendar");
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setFormData({
      session: "",
      term: "first",
      startDate: "",
      endDate: "",
      isCurrent: false,
      holidays: [],
    });
    setHolidayForm({ name: "", date: "", type: "public", description: "" });
  };

  const handleOpenModal = (term = null) => {
    if (term) {
      setEditingTerm(term);
      setFormData({
        session: term.session,
        term: term.term,
        startDate: term.startDate
          ? new Date(term.startDate).toISOString().split("T")[0]
          : "",
        endDate: term.endDate
          ? new Date(term.endDate).toISOString().split("T")[0]
          : "",
        isCurrent: term.isCurrent,
        holidays: term.holidays || [],
      });
    } else {
      setEditingTerm(null);
      resetForm();
    }
    setShowModal(true);
  };

  const handleAddHoliday = () => {
    if (!holidayForm.name || !holidayForm.date) {
      toast.error("Holiday name and date are required");
      return;
    }
    setFormData((prev) => ({
      ...prev,
      holidays: [...prev.holidays, { ...holidayForm }],
    }));
    setHolidayForm({ name: "", date: "", type: "public", description: "" });
  };

  const handleRemoveHoliday = (index) => {
    setFormData((prev) => ({
      ...prev,
      holidays: prev.holidays.filter((_, i) => i !== index),
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Catch mistakes before they reach every school's calendar
    if (!/^\d{4}\/\d{4}$/.test(formData.session.trim())) {
      toast.error("Write the session like 2026/2027");
      return;
    }
    if (formData.startDate && formData.endDate && formData.endDate <= formData.startDate) {
      toast.error("The term must end after it starts");
      return;
    }
    const outside = formData.holidays.filter((h) => h.date && formData.startDate && formData.endDate && (String(h.date).slice(0, 10) < formData.startDate || String(h.date).slice(0, 10) > formData.endDate));
    if (outside.length) {
      toast.error(`${outside.map((h) => h.name).join(", ")} ${outside.length === 1 ? "falls" : "fall"} outside the term dates`);
      return;
    }
    try {
      const url = editingTerm
        ? `/api/admin/academic-calendar/${editingTerm._id}`
        : "/api/admin/academic-calendar";
      const method = editingTerm ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(formData),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(data.message);
        setShowModal(false);
        resetForm();
        fetchTerms(token);
      } else {
        toast.error(data.message || "Failed to save term");
      }
    } catch (error) {
      console.error(error);
      toast.error("An error occurred");
    }
  };

  const handleDelete = async (id) => {
    try {
      const res = await fetch(`/api/admin/academic-calendar/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Term deleted");
        setDeleteConfirm(null);
        fetchTerms(token);
      } else {
        toast.error(data.message || "Failed to delete");
      }
    } catch (error) {
      console.error(error);
      toast.error("An error occurred");
    }
  };

  const handleSetCurrent = async (id) => {
    try {
      const res = await fetch(`/api/admin/academic-calendar/${id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Term set as current");
        fetchTerms(token);
      } else {
        toast.error(data.message || "Failed to set current term");
      }
    } catch (error) {
      console.error(error);
      toast.error("An error occurred");
    }
  };

  const sessionsMap = terms.reduce((acc, term) => {
    if (!acc[term.session]) acc[term.session] = [];
    acc[term.session].push(term);
    return acc;
  }, {});

  const sortedSessions = Object.keys(sessionsMap).sort().reverse();

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="flex flex-col items-center gap-4">
          <Loader className="w-8 h-8 text-kc-navy animate-spin" />
          <p className="text-slate-600">Loading academic calendar...</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-4 mb-8">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-kc-ink sm:text-3xl">
              Academic Calendar
            </h1>
            <p className="text-slate-600 mt-1">
              Manage academic sessions, terms, and public holidays globally
            </p>
          </div>
          {canEdit && (
            <button
              onClick={() => handleOpenModal()}
              className="flex justify-center items-center gap-2 bg-kc-navy hover:bg-kc-navy text-white px-5 py-2.5 rounded-full font-semibold transition-colors shadow-md"
            >
              <Plus className="w-5 h-5" />
              Add Term
            </button>
          )}
        </div>

        {sortedSessions.length === 0 ? (
          <div className="bg-white rounded-lg shadow-md p-12 text-center">
            <Calendar className="w-16 h-16 text-slate-300 mx-auto mb-4" />
            <h2 className="text-xl font-semibold text-slate-700 mb-2">
              No academic terms yet
            </h2>
            <p className="text-slate-600 mb-6">
              Create your first academic term to get started
            </p>
            {canEdit && (
              <button
                onClick={() => handleOpenModal()}
                className="bg-kc-navy hover:bg-kc-navy text-white px-6 py-2 rounded-full inline-flex items-center gap-2 transition-colors font-semibold"
              >
                <Plus className="w-5 h-5" />
                Add Term
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            {sortedSessions.map((session) => (
              <div
                key={session}
                className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden"
              >
                <div className="bg-kc-sky/60 px-6 py-4 border-b border-kc-navy/20">
                  <h2 className="text-lg font-bold text-kc-navy flex items-center gap-2">
                    <Calendar className="w-5 h-5" />
                    Academic Session: {session}
                  </h2>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {sessionsMap[session]
                    .sort((a, b) => {
                      const order = { first: 1, second: 2, third: 3 };
                      return order[a.term] - order[b.term];
                    })
                    .map((term) => {
                      const TermIcon = TERM_ICONS[term.term] || Clock;
                      const isCurrent = term.isCurrent;
                      const cardBorder = isCurrent
                        ? "border-kc-navy/20 bg-kc-sky/60/50 ring-1 ring-blue-200"
                        : "border-slate-200 bg-white";
                      const iconBg = isCurrent
                        ? "bg-kc-sky text-kc-navy"
                        : "bg-slate-100 text-slate-600";
                      return (
                        <div
                          key={term._id}
                          className={`rounded-lg border p-5 transition-shadow hover:shadow-md ${cardBorder}`}
                        >
                          <div className="flex items-start justify-between mb-3">
                            <div className="flex items-center gap-3">
                              <div className={`p-2 rounded-lg ${iconBg}`}>
                                <TermIcon className="w-5 h-5" />
                              </div>
                              <div>
                                <h3 className="font-bold text-kc-ink">
                                  {TERM_LABELS[term.term]}
                                </h3>
                                {isCurrent && (
                                  <span className="inline-flex items-center gap-1 text-xs font-medium text-kc-navy bg-kc-sky px-2 py-0.5 rounded-full mt-1">
                                    <CheckCircle className="w-3 h-3" />
                                    Current Term
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className={`flex gap-1 ${canEdit ? "" : "hidden"}`}>
                              {!isCurrent && (
                                <button
                                  onClick={() => handleSetCurrent(term._id)}
                                  title="Set as current term"
                                  className="p-1.5 text-slate-500 hover:text-kc-navy hover:bg-kc-sky/60 rounded transition-colors"
                                >
                                  <CheckCircle className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                onClick={() => handleOpenModal(term)}
                                title="Edit"
                                className="p-1.5 text-slate-500 hover:text-kc-navy hover:bg-kc-sky/60 rounded transition-colors"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setDeleteConfirm(term._id)}
                                title="Delete"
                                className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                              <span className="text-slate-500">Start Date:</span>
                              <span className="font-medium text-kc-ink">
                                {new Date(term.startDate).toLocaleDateString()}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">End Date:</span>
                              <span className="font-medium text-kc-ink">
                                {new Date(term.endDate).toLocaleDateString()}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Duration:</span>
                              <span className="font-medium text-kc-ink">
                                {Math.ceil(
                                  (new Date(term.endDate).getTime() -
                                    new Date(term.startDate).getTime()) /
                                    (1000 * 60 * 60 * 24)
                                )}{" "}
                                days
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-slate-500">Status:</span>
                              <span
                                className={`font-medium ${
                                  term.isActive
                                    ? "text-emerald-600"
                                    : "text-red-600"
                                }`}
                              >
                                {term.isActive ? "Active" : "Inactive"}
                              </span>
                            </div>
                          </div>

                          {term.holidays && term.holidays.length > 0 && (
                            <div className="mt-4 pt-4 border-t border-slate-100">
                              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                                Holidays ({term.holidays.length})
                              </p>
                              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                                {term.holidays.map((h, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center justify-between text-xs bg-slate-50 rounded px-2 py-1.5"
                                  >
                                    <span className="font-medium text-slate-700">
                                      {h.name}
                                    </span>
                                    <span className="text-slate-500">
                                      {new Date(h.date).toLocaleDateString()}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold text-kc-ink mb-4">
              {editingTerm ? "Edit Term" : "Add Academic Term"}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Session <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., 2026/2027"
                    value={formData.session}
                    onChange={(e) =>
                      setFormData({ ...formData, session: e.target.value })
                    }
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Term <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={formData.term}
                    onChange={(e) =>
                      setFormData({ ...formData, term: e.target.value })
                    }
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 bg-white"
                  >
                    <option value="first">First Term</option>
                    <option value="second">Second Term</option>
                    <option value="third">Third Term</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Start Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.startDate}
                    onChange={(e) =>
                      setFormData({ ...formData, startDate: e.target.value })
                    }
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    End Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.endDate}
                    onChange={(e) =>
                      setFormData({ ...formData, endDate: e.target.value })
                    }
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isCurrent"
                  checked={formData.isCurrent}
                  onChange={(e) =>
                    setFormData({ ...formData, isCurrent: e.target.checked })
                  }
                  className="w-4 h-4 text-kc-navy border-slate-200 rounded focus:ring-kc-navy/20"
                />
                <label
                  htmlFor="isCurrent"
                  className="text-sm font-medium text-slate-700"
                >
                  Set as current term
                </label>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <h3 className="text-sm font-semibold text-kc-ink mb-3">
                  Public Holidays
                </h3>

                <div className="grid grid-cols-2 gap-3 mb-3">
                  <input
                    type="text"
                    placeholder="Holiday name"
                    value={holidayForm.name}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, name: e.target.value })
                    }
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 text-sm"
                  />
                  <input
                    type="date"
                    value={holidayForm.date}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, date: e.target.value })
                    }
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 text-sm"
                  />
                </div>
                <div className="flex gap-3 mb-3">
                  <select
                    value={holidayForm.type}
                    onChange={(e) =>
                      setHolidayForm({ ...holidayForm, type: e.target.value })
                    }
                    className="border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 text-sm bg-white"
                  >
                    <option value="public">Public</option>
                    <option value="school">School</option>
                    <option value="religious">Religious</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Description (optional)"
                    value={holidayForm.description}
                    onChange={(e) =>
                      setHolidayForm({
                        ...holidayForm,
                        description: e.target.value,
                      })
                    }
                    className="flex-1 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-kc-navy/20 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleAddHoliday}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-2 rounded-lg text-sm font-medium transition-colors"
                  >
                    Add
                  </button>
                </div>

                {formData.holidays.length > 0 && (
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {formData.holidays.map((h, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2 text-sm"
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-medium text-slate-700">
                            {h.name}
                          </span>
                          <span className="text-slate-500">
                            {new Date(h.date).toLocaleDateString()}
                          </span>
                          <span className="text-xs bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded capitalize">
                            {h.type}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveHoliday(idx)}
                          className="text-red-500 hover:text-red-700"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 px-4 py-2 bg-slate-200 hover:bg-slate-300 text-kc-ink rounded-lg font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-2 bg-kc-navy hover:bg-kc-navy text-white rounded-full font-medium transition-colors"
                >
                  {editingTerm ? "Update Term" : "Create Term"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 max-w-sm w-full">
            <h2 className="text-lg font-bold text-kc-ink mb-2">
              Confirm Delete
            </h2>
            <p className="text-slate-600 mb-6">
              Are you sure you want to delete this term? This action cannot be
              undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteConfirm(null)}
                className="flex-1 px-4 py-2 bg-slate-200 hover:bg-slate-300 text-kc-ink rounded-lg font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(deleteConfirm)}
                className="flex-1 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

