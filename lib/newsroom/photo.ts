/** Addresses of photos uploaded from the dashboard. */

/** Public path prefix the photo route (app/media/[file]) is served under. */
export const MEDIA_PREFIX = "/media/";

/** Upload file names are a random UUID plus the detected type. */
export const UPLOAD_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/** The file name in an upload's address, or null for anything that isn't one of our uploads. */
export function uploadName(src: string | null): string | null {
  if (!src?.startsWith(MEDIA_PREFIX)) return null;
  const name = src.slice(MEDIA_PREFIX.length);
  return UPLOAD_NAME.test(name) ? name : null;
}
