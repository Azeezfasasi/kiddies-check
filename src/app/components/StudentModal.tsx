"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, GraduationCap, ImagePlus, Loader2, RefreshCw, Trash2, UserRound, UserRoundPlus, X } from "lucide-react";
import toast from "react-hot-toast";
import { btn, inputClass } from "@/components/dashboard-ui";

const MAX_BYTES = 5 * 1024 * 1024;

type Upload =
  | { state: "idle" }
  | { state: "uploading"; pct: number }
  | { state: "finishing" }
  | { state: "done" }
  | { state: "error"; message: string };

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Couldn't read that file"));
    reader.readAsDataURL(file);
  });

/**
 * Sends the picture with XMLHttpRequest (fetch can't report upload progress).
 * The fetch wrapper adds the sign-in token for fetch only, so it's added here.
 */
function uploadPicture(fileData: string, onProgress: (sentPct: number) => void, xhrRef: { current: XMLHttpRequest | null }) {
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("POST", "/api/cloudinary");
    xhr.setRequestHeader("Content-Type", "application/json");
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let data: { url?: string; error?: string; message?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && data.url) resolve(data.url);
      else reject(new Error(data.error || data.message || "Upload failed"));
    };
    xhr.onerror = () => reject(new Error("Network problem: check your connection and try again"));
    xhr.onabort = () => reject(new Error("aborted"));
    xhr.send(JSON.stringify({ fileData, folderName: "rayob/students" }));
  });
}

export default function StudentModal({ studentData, schoolId, userId, classes, onClose, onSave }) {
  const editing = !!studentData;
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    enrollmentNo: "",
    gender: "male",
    class: "",
    phone: "",
    dateOfBirth: "",
    schoolType: "",
    picture: "",
  });
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState("");
  const [upload, setUpload] = useState<Upload>({ state: "idle" });
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const objectUrl = useRef<string | null>(null);

  useEffect(() => {
    if (studentData) {
      const picture = studentData.picture || studentData.profilePicture || "";
      setFormData({
        firstName: studentData.firstName,
        lastName: studentData.lastName,
        email: studentData.email || "",
        enrollmentNo: studentData.enrollmentNo || "",
        gender: studentData.gender || "male",
        class: studentData.class?._id || "",
        phone: studentData.phone || "",
        dateOfBirth: studentData.dateOfBirth ? studentData.dateOfBirth.split("T")[0] : "",
        schoolType: studentData.schoolType || studentData.school?.schoolType || "",
        picture,
      });
      if (picture) setPreview(picture);
    }
  }, [studentData]);

  // Stop an upload and free the local preview if the window closes
  useEffect(
    () => () => {
      xhrRef.current?.abort();
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    []
  );

  const uploading = upload.state === "uploading" || upload.state === "finishing";

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const startUpload = async (file?: File | null) => {
    if (!file || uploading) return;
    if (!file.type.startsWith("image/")) return toast.error("Please choose an image (JPG, PNG or GIF)");
    if (file.size > MAX_BYTES) return toast.error("That image is over 5MB. Please choose a smaller one");

    // Show the picture straight away; the upload runs underneath it
    const previous = formData.picture;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = URL.createObjectURL(file);
    setPreview(objectUrl.current);
    setUpload({ state: "uploading", pct: 0 });

    try {
      const dataUrl = await readAsDataUrl(file);
      const url = await uploadPicture(
        dataUrl,
        (sent) => setUpload(sent >= 100 ? { state: "finishing" } : { state: "uploading", pct: sent }),
        xhrRef
      );
      setFormData((prev) => ({ ...prev, picture: url }));
      setUpload({ state: "done" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload failed";
      setPreview(previous);
      if (message === "aborted") {
        setUpload({ state: "idle" });
      } else {
        setUpload({ state: "error", message });
        toast.error(message);
      }
    } finally {
      xhrRef.current = null;
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const removePicture = () => {
    setFormData((prev) => ({ ...prev, picture: "" }));
    setPreview("");
    setUpload({ state: "idle" });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (uploading) return toast.error("Please wait for the picture to finish uploading");
    if (!formData.firstName.trim() || !formData.lastName.trim()) return toast.error("First and last name are required");
    if (!formData.class) return toast.error("Please select a class");

    setLoading(true);
    try {
      const response = await fetch(editing ? `/api/teacher/students/${studentData._id}?schoolId=${schoolId}` : `/api/teacher/students`, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", "x-user-id": userId },
        body: JSON.stringify({
          schoolId,
          classId: formData.class,
          firstName: formData.firstName,
          lastName: formData.lastName,
          email: formData.email,
          enrollmentNo: formData.enrollmentNo,
          gender: formData.gender,
          phone: formData.phone,
          dateOfBirth: formData.dateOfBirth || undefined,
          class: formData.class,
          schoolType: formData.schoolType,
          picture: formData.picture || null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || data.message || "Failed to save student");
      toast.success(editing ? "Student updated" : "Student added");
      onSave();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save student");
    } finally {
      setLoading(false);
    }
  };

  const close = () => {
    if (loading) return;
    xhrRef.current?.abort();
    onClose();
  };

  // Ring and status line for the photo
  const ringPct = upload.state === "uploading" ? upload.pct : upload.state === "finishing" || upload.state === "done" ? 100 : 0;
  const R = 46;
  const C = 2 * Math.PI * R;
  const initials = `${formData.firstName.trim()[0] || ""}${formData.lastName.trim()[0] || ""}`.toUpperCase();
  const label = "mb-1.5 block text-sm font-medium text-slate-700";
  const section = "flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-kc-navy/70";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="student-title">
      <div className="kc-anim-fade absolute inset-0 bg-kc-ink/50 backdrop-blur-[2px]" onClick={close} />
      <div className="kc-anim-drop relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-br from-kc-sky/70 via-white to-kc-cream/60 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-kc-navy text-white shadow-md shadow-kc-navy/20">
              <UserRoundPlus className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="student-title" className="font-display text-xl font-semibold text-kc-ink">
                {editing ? "Edit student" : "Add a new student"}
              </h2>
              <p className="text-sm text-slate-500">{editing ? "Update their details and photo." : "A photo, their name and class are all you need to start."}</p>
            </div>
          </div>
          <button type="button" onClick={close} disabled={loading} className={btn.icon} aria-label="Close">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form id="student-form" onSubmit={handleSubmit} className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Photo */}
          <div
            className={`flex items-center gap-4 rounded-2xl border-2 border-dashed p-4 transition ${
              dragging ? "border-kc-navy bg-kc-sky/60" : "border-kc-navy/15 bg-gradient-to-br from-white to-kc-sky/30"
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              startUpload(e.dataTransfer.files?.[0]);
            }}
          >
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              className="group relative h-24 w-24 shrink-0 rounded-full focus:outline-none focus-visible:ring-4 focus-visible:ring-kc-navy/20"
              aria-label={preview ? "Change photo" : "Choose a photo"}
            >
              <span className="absolute inset-[6px] flex items-center justify-center overflow-hidden rounded-full bg-kc-sky text-kc-navy shadow-inner">
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local preview or uploaded URL
                  <img src={preview} alt="" className={`h-full w-full object-cover transition ${uploading ? "opacity-60 blur-[1px]" : ""}`} />
                ) : initials ? (
                  <span className="font-display text-2xl font-semibold">{initials}</span>
                ) : (
                  <UserRound className="h-9 w-9 text-kc-navy/50" aria-hidden="true" />
                )}
                {uploading && (
                  <span className="absolute inset-0 flex items-center justify-center bg-kc-ink/30 text-sm font-bold tabular-nums text-white drop-shadow">
                    {upload.state === "uploading" ? `${upload.pct}%` : <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
                  </span>
                )}
              </span>
              {/* Progress ring */}
              <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" aria-hidden="true">
                <circle cx="50" cy="50" r={R} fill="none" stroke="#e2e8f0" strokeWidth="4" />
                {(uploading || upload.state === "done") && (
                  <circle
                    cx="50"
                    cy="50"
                    r={R}
                    fill="none"
                    stroke={upload.state === "done" ? "#0aac23" : "#1e3a8a"}
                    strokeWidth="4"
                    strokeLinecap="round"
                    strokeDasharray={C}
                    strokeDashoffset={C - (ringPct / 100) * C}
                    className="transition-[stroke-dashoffset,stroke] duration-300"
                  />
                )}
              </svg>
              {!uploading && (
                <span className="absolute -bottom-0.5 -right-0.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-kc-navy text-white shadow transition group-hover:scale-110">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                </span>
              )}
            </button>

            <div className="min-w-0 flex-1">
              <input ref={fileInput} type="file" accept="image/*" onChange={(e) => startUpload(e.target.files?.[0])} className="hidden" />
              <div aria-live="polite">
                {upload.state === "uploading" && (
                  <>
                    <p className="text-sm font-semibold text-kc-ink">Uploading photo… {upload.pct}%</p>
                    <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200">
                      <span className="block h-full rounded-full bg-kc-navy transition-[width] duration-200" style={{ width: `${upload.pct}%` }} />
                    </span>
                  </>
                )}
                {upload.state === "finishing" && (
                  <>
                    <p className="text-sm font-semibold text-kc-ink">Almost done… saving the photo</p>
                    <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200">
                      <span className="block h-full w-full animate-pulse rounded-full bg-kc-navy" />
                    </span>
                  </>
                )}
                {upload.state === "done" && (
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Photo uploaded
                  </p>
                )}
                {upload.state === "error" && <p className="text-sm font-semibold text-red-600">Upload didn&apos;t finish: {upload.message}</p>}
                {upload.state === "idle" && (
                  <>
                    <p className="text-sm font-semibold text-kc-ink">{preview ? "Student photo" : "Add a photo"}</p>
                    <p className="text-xs text-slate-500">Tap the circle or drop an image here</p>
                  </>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-400">JPG, PNG or GIF · up to 5MB</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {uploading ? (
                  <button type="button" onClick={() => xhrRef.current?.abort()} className="text-xs font-semibold text-slate-500 hover:text-red-600">
                    Cancel upload
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-kc-navy ring-1 ring-kc-navy/20 hover:bg-kc-sky/60">
                      {preview ? <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> : <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />}
                      {preview ? "Change" : upload.state === "error" ? "Try again" : "Choose image"}
                    </button>
                    {preview && (
                      <button type="button" onClick={removePicture} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* About */}
          <div className="space-y-4">
            <p className={section}>
              <UserRound className="h-4 w-4" aria-hidden="true" /> About the student
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="st-first" className={label}>
                  First name <span className="text-red-500">*</span>
                </label>
                <input id="st-first" name="firstName" value={formData.firstName} onChange={handleChange} placeholder="e.g. Ada" className={inputClass} autoComplete="off" required />
              </div>
              <div>
                <label htmlFor="st-last" className={label}>
                  Last name <span className="text-red-500">*</span>
                </label>
                <input id="st-last" name="lastName" value={formData.lastName} onChange={handleChange} placeholder="e.g. Okafor" className={inputClass} autoComplete="off" required />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <span id="st-gender" className={label}>
                  Gender
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup" aria-labelledby="st-gender">
                  {[
                    ["male", "Male"],
                    ["female", "Female"],
                    ["other", "Other"],
                  ].map(([value, text]) => {
                    const on = formData.gender === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setFormData((p) => ({ ...p, gender: value }))}
                        className={`rounded-lg py-2 text-sm transition ${on ? "bg-white font-semibold text-kc-navy shadow-sm" : "text-slate-600 hover:text-kc-ink"}`}
                      >
                        {text}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label htmlFor="st-dob" className={label}>
                  Date of birth
                </label>
                <input id="st-dob" type="date" name="dateOfBirth" value={formData.dateOfBirth} onChange={handleChange} className={inputClass} />
              </div>
            </div>
          </div>

          {/* School */}
          <div className="space-y-4">
            <p className={section}>
              <GraduationCap className="h-4 w-4" aria-hidden="true" /> School and class
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="st-class" className={label}>
                  Class <span className="text-red-500">*</span>
                </label>
                <select id="st-class" name="class" value={formData.class} onChange={handleChange} className={inputClass} required>
                  <option value="">Select a class</option>
                  {classes.map((cls) => (
                    <option key={cls._id} value={cls._id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="st-type" className={label}>
                  School type
                </label>
                <select id="st-type" name="schoolType" value={formData.schoolType} onChange={handleChange} className={inputClass}>
                  <option value="">Select school type</option>
                  <option value="my-childs-school">My Child&apos;s School</option>
                  <option value="home-school">Home School</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="st-enrol" className={label}>
                Enrolment number
              </label>
              <input id="st-enrol" value={formData.enrollmentNo} disabled placeholder="Created automatically when you save" className={`${inputClass} cursor-not-allowed bg-slate-50 text-slate-500`} />
            </div>
          </div>

          {/* Contact */}
          <div className="space-y-4">
            <p className={section}>Contact (optional)</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="st-email" className={label}>
                  Email
                </label>
                <input id="st-email" type="email" name="email" value={formData.email} onChange={handleChange} placeholder="student@example.com" className={inputClass} />
              </div>
              <div>
                <label htmlFor="st-phone" className={label}>
                  Phone
                </label>
                <input id="st-phone" type="tel" name="phone" value={formData.phone} onChange={handleChange} placeholder="+234 800 000 0000" className={inputClass} />
              </div>
            </div>
          </div>
        </form>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          {uploading && <span className="mr-auto text-xs text-slate-500">Waiting for the photo…</span>}
          <button type="button" onClick={close} disabled={loading} className={btn.secondary}>
            Cancel
          </button>
          <button type="submit" form="student-form" disabled={loading || uploading} className={btn.primary}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {editing ? "Save changes" : "Add student"}
          </button>
        </div>
      </div>
    </div>
  );
}
