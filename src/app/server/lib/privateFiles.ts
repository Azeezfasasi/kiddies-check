import { v2 as cloudinary } from "cloudinary";
import { Readable } from "stream";

/**
 * Files only the school's staff may see (a child's birth certificate). They're kept in Cloudinary's
 * "authenticated" storage, so they have no public web address; staff open them through a signed
 * link that expires after a few minutes.
 */

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export type PrivateFile = { publicId: string; resourceType: string; format: string; bytes: number };

export function uploadPrivateFile(bytes: Buffer, folder: string): Promise<PrivateFile> {
  if (!process.env.CLOUDINARY_CLOUD_NAME) return Promise.reject(new Error("File storage is not configured"));
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder, type: "authenticated", resource_type: "image" }, (error, result) => {
      if (error || !result) return reject(error || new Error("Upload failed"));
      resolve({ publicId: result.public_id, resourceType: result.resource_type, format: result.format, bytes: result.bytes });
    });
    Readable.from(bytes).pipe(stream);
  });
}

/** A link to the file that stops working after `seconds`. */
export function privateFileUrl(file: { publicId?: string | null; format?: string | null; resourceType?: string | null }, seconds = 300) {
  if (!file.publicId || !file.format) return null;
  return cloudinary.utils.private_download_url(file.publicId, file.format, {
    type: "authenticated",
    resource_type: file.resourceType || "image",
    expires_at: Math.floor(Date.now() / 1000) + seconds,
  });
}

export async function deletePrivateFile(file: { publicId?: string | null; resourceType?: string | null } | null | undefined) {
  if (!file?.publicId) return;
  await cloudinary.uploader.destroy(file.publicId, { type: "authenticated", resource_type: file.resourceType || "image", invalidate: true });
}
