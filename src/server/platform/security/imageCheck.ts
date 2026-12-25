import "server-only";

/**
 * Photo check: what kind of image a file REALLY is, from its first bytes.
 *
 * In simple words: a file's name and its "type" label are written by the
 * sender, so a hacker can call anything "photo.jpg". The first few bytes of a
 * real JPEG, PNG or WebP are always the same ("magic numbers"), so we read
 * those instead and refuse everything else (OWASP A05, A06).
 *
 * Must never: trust the file name or the Content-Type the browser sent.
 */

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

/** The file ending we store each type under. */
export const IMAGE_EXTENSION: Record<ImageType, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const startsWith = (bytes: Uint8Array, expected: number[], offset = 0) =>
  bytes.length >= offset + expected.length && expected.every((byte, index) => bytes[offset + index] === byte);

/** The real image type, or null if it isn't a JPEG, PNG or WebP. */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF" .... "WEBP"
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}
