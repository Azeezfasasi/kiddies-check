"use client";

import { useState } from "react";
import { ChevronDown, Users, Loader, AlertCircle } from "lucide-react";
import toast from "react-hot-toast";
import { HealthBadge, useHealthFlags } from "@/components/health/HealthBadge";

export default function ClassStudentsList({ classId, schoolId, userId, onStudentClick }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const health = useHealthFlags({ schoolId, classId, enabled: isExpanded });

  const fetchStudents = async () => {
    if (loaded) return; // Already loaded

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/teacher/students?schoolId=${schoolId}&classId=${classId}`,
        {
          headers: {
            "x-user-id": userId,
          },
        }
      );

      if (!response.ok) {
        throw new Error("Failed to fetch students");
      }

      const data = await response.json();
      // The API returns { data: [...] } (older versions sent { students })
      setStudents(data.data || data.students || []);
      setLoaded(true);
    } catch (err) {
      console.error("Error fetching students:", err);
      setError(err.message);
      toast.error("Failed to load students");
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = () => {
    setIsExpanded(!isExpanded);
    if (!isExpanded && !loaded) {
      fetchStudents();
    }
  };

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isExpanded}
        className="flex w-full items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 transition-colors hover:bg-kc-sky/60"
      >
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-kc-navy" />
          <span className="text-sm font-medium text-slate-700">
            {isExpanded ? "Hide students" : "Show students"}
            {loaded && <span className="text-slate-400"> ({students.length})</span>}
          </span>
        </div>
        <ChevronDown
          className={`h-4 w-4 text-slate-500 transition-transform ${
            isExpanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {isExpanded && (
        <div className="mt-2 space-y-1">
          {loading ? (
            <div className="flex items-center justify-center py-4">
              <Loader className="h-5 w-5 animate-spin text-kc-navy" />
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 p-3 bg-red-50 rounded-lg">
              <AlertCircle className="w-4 h-4 text-red-600" />
              <p className="text-sm text-red-700">{error}</p>
            </div>
          ) : students.length === 0 ? (
            <p className="text-sm text-gray-500 py-3 text-center">No students in this class</p>
          ) : (
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {students.map((student) => (
                <button
                  key={student._id}
                  onClick={() => onStudentClick(student._id)}
                  type="button"
                  className="group w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-kc-sky/50"
                >
                  <div className="flex justify-between items-center">
                    <div className="flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-medium text-slate-700 group-hover:text-kc-navy">
                        <span>{student.firstName} {student.lastName}</span>
                        <HealthBadge flag={health.flags[student._id]} compact />
                      </p>
                      <p className="text-xs text-gray-500">
                        {student.enrollmentNo || "No ID"}
                      </p>
                    </div>
                    <div className="text-xs text-slate-400 group-hover:text-kc-navy">
                      View profile →
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
