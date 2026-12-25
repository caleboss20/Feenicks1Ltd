/**
 * Shrinks a photo before it is sent to our server (demo mode off).
 *
 * In simple words: phone cameras make photos of 3–10 MB. An ID card or a
 * selfie stays perfectly readable at 1600 pixels on its longest side, which is
 * about 0.3–1 MB as a JPEG. Smaller uploads are faster on mobile data, fit
 * under Vercel's 4.5 MB request limit, and re-drawing the photo also drops
 * its hidden details (EXIF), such as the GPS location where it was taken.
 *
 *   shrinkPhoto(file)                → longest side at most 1600 px, JPEG
 *   squarePicture(file)              → 256 × 256 centre crop, JPEG (profile picture)
 *
 * If the browser can't read the image (e.g. some HEIC files), the original is
 * returned; the server then refuses it with a clear message if it isn't a
 * JPEG, PNG or WebP.
 */

const MAX_SIDE = 1600;
const QUALITY = 0.85;

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
}

export async function shrinkPhoto(photo: Blob, maxSide = MAX_SIDE): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(photo);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return photo;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return (await toJpeg(canvas)) ?? photo;
  } catch {
    return photo;
  }
}

export async function squarePicture(photo: Blob, size = 256): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(photo);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    bitmap.close();
    return await toJpeg(canvas);
  } catch {
    return null;
  }
}
