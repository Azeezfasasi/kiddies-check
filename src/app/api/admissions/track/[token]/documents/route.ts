import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/app/server/db/connect";
import ProspectiveStudent from "@/app/server/models/ProspectiveStudent";
import { fail } from "@/app/server/lib/payroll";
import { admissionsLive, hashToken, isToken, NOT_LIVE } from "@/app/server/lib/admissions";
import { deletePrivateFile, uploadPrivateFile } from "@/app/server/lib/privateFiles";
import { FILE_LABELS, FILE_MAX_BYTES, fileProblem, isFileKey, MAX_UPLOADS, normalStatus, sniffType, TRACK_NOT_FOUND } from "@/utils/admissions";

type Ctx = { params: Promise<{ token: string }> };

type StoredFile = { publicId?: string; resourceType?: string } | null | undefined;

/**
 * POST /api/admissions/track/:token/documents (form data: kind = birthCertificate | photo, file)
 * The family adds or replaces a document from their private page, until the school decides.
 * Files are checked by their content, not by their name, and kept in private storage.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const { token } = await params;
    if (!isToken(token)) return fail(TRACK_NOT_FOUND, 404);
    // Refuse a big upload before reading it
    const length = Number(req.headers.get("content-length") || 0);
    if (length > FILE_MAX_BYTES + 64 * 1024) return fail("Files can be up to 4 MB. Try a smaller photo or scan.", 413);

    await connectDB();
    const app = await ProspectiveStudent.findOne({ trackTokenHash: hashToken(token) }).select("school status documents uploads").lean<{
      _id: unknown;
      school: unknown;
      status?: string;
      documents?: Record<string, StoredFile>;
      uploads?: number;
    }>();
    if (!app) return fail(TRACK_NOT_FOUND, 404);
    if (!(await admissionsLive(app.school))) return fail(NOT_LIVE, 409);
    if (!["applied", "interview", "interviewed", "waiting"].includes(normalStatus(app.status))) return fail("The school has decided on this application, so documents can't be changed now. Contact the school if something is wrong.", 409);
    if ((app.uploads || 0) >= MAX_UPLOADS) return fail("You've uploaded a lot of files to this application. Please contact the school to send any more.", 429);

    const form = await req.formData().catch(() => null);
    const kind = form?.get("kind");
    const file = form?.get("file");
    if (!isFileKey(kind)) return fail("Choose which document this is", 400);
    if (!file || typeof file === "string") return fail("Choose a file to upload", 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const problem = fileProblem(kind, bytes);
    if (problem) return fail(problem, 400);

    const stored = await uploadPrivateFile(Buffer.from(bytes), `kiddies-check/admissions/${String(app.school)}`);
    const now = new Date();
    const previous = app.documents?.[kind];
    const updated = await ProspectiveStudent.updateOne(
      { _id: app._id, uploads: app.uploads || { $in: [0, null] } },
      { $set: { [`documents.${kind}`]: { ...stored, contentType: sniffType(bytes), uploadedAt: now } }, $inc: { uploads: 1 } }
    );
    if (!updated.modifiedCount) {
      // Another upload to this application at the same moment: keep that one
      await deletePrivateFile(stored).catch(() => {});
      return fail("Another upload finished first. Refresh the page and try again.", 409);
    }
    if (previous?.publicId) await deletePrivateFile(previous).catch((error) => console.error("[Admissions] old file not deleted", (error as Error)?.message));
    return NextResponse.json({ ok: true, kind, label: FILE_LABELS[kind], uploadedAt: now });
  } catch (error) {
    console.error("[Admissions documents POST]", error);
    return fail("The file couldn't be uploaded. Please try again.", 500);
  }
}
