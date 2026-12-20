/**
 * Pictures are kept in Cloudinary and only their URL is saved in MongoDB. A base64 data URL stored in
 * a document is read again by every query that loads it, so one avatar slowed down every request
 * made by its owner.
 */

export const isDataImage = (value: unknown): value is string => typeof value === "string" && value.startsWith("data:image/");

/**
 * The value to save for a picture field: a data URL is uploaded to Cloudinary and its URL returned;
 * anything else (a URL already, empty, null) is returned as it is.
 */
export async function storedImageUrl<T>(value: T, folder: string): Promise<T | string> {
  if (!isDataImage(value)) return value;
  // Loaded only when there is something to upload, so routes that never do don't load the SDK
  const { uploadToCloudinary } = await import("@/app/server/utils/cloudinaryService");
  const result = await uploadToCloudinary(value, folder);
  return result.url as string;
}
