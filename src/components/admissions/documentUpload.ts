import { FILE_MAX_BYTES, FILE_TYPES, type FileKey } from "@/utils/admissions";

/** Checked again by the server, from the file's content. This just saves a slow upload that would fail. */
export function quickFileProblem(kind: FileKey, file: File) {
  if (file.size > FILE_MAX_BYTES) return "Files can be up to 4 MB. Try a smaller photo or scan.";
  if (file.type && !FILE_TYPES[kind].includes(file.type)) return kind === "photo" ? "The photo must be a JPG, PNG or WebP picture" : "The birth certificate must be a PDF, JPG, PNG or WebP file";
  return null;
}

export const ACCEPT: Record<FileKey, string> = {
  birthCertificate: "application/pdf,image/jpeg,image/png,image/webp",
  photo: "image/jpeg,image/png,image/webp",
};

export async function uploadDocument(token: string, kind: FileKey, file: File) {
  const data = new FormData();
  data.append("kind", kind);
  data.append("file", file);
  const res = await fetch(`/api/admissions/track/${token}/documents`, { method: "POST", body: data });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.message || (res.status === 413 ? "Files can be up to 4 MB." : "The file couldn't be uploaded"));
  return d as { uploadedAt: string };
}
