/**
 * Подготовка фото на устройстве: строгая проверка типа/размера, поворот по EXIF, удаление метаданных
 * (EXIF/GPS) через перекодирование и уменьшение только больших снимков. Пропорции не меняются никогда.
 */
export const MIN_PHOTO_SIDE = 384;
export const MAX_PHOTO_SIDE = 2048;
const JPEG_QUALITY = 0.92;

export type PhotoErrorCode = "unsupported_media_type" | "file_too_large" | "invalid_image" | "photo_too_small";

export class PhotoError extends Error {
  constructor(readonly code: PhotoErrorCode) {
    super(code);
    this.name = "PhotoError";
  }
}

/** Сигнатуры JPEG / PNG / WEBP: тип проверяется по содержимому, а не по расширению. */
export function sniffImageType(head: Uint8Array): string | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "image/png";
  const riff = String.fromCharCode(...head.slice(0, 4));
  const webp = String.fromCharCode(...head.slice(8, 12));
  if (riff === "RIFF" && webp === "WEBP") return "image/webp";
  return null;
}

export async function validatePhotoFile(
  file: Blob,
  options: { acceptedTypes: readonly string[]; maxBytes: number },
): Promise<string> {
  if (!options.acceptedTypes.includes(file.type)) throw new PhotoError("unsupported_media_type");
  if (file.size > options.maxBytes) throw new PhotoError("file_too_large");
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const real = sniffImageType(head);
  if (!real || !options.acceptedTypes.includes(real)) throw new PhotoError("unsupported_media_type");
  return real;
}

/** Целевой размер: уменьшение только если длинная сторона больше MAX, соотношение сторон сохраняется. */
export function targetSize(width: number, height: number, maxSide = MAX_PHOTO_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Older Safari without ImageBitmap options: fall back to <img>, which also applies EXIF orientation.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new PhotoError("invalid_image");
  }
}

export async function preparePhoto(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const image = await decode(file);
  try {
    if (Math.min(image.width, image.height) < MIN_PHOTO_SIDE) throw new PhotoError("photo_too_small");
    const size = targetSize(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new PhotoError("invalid_image");
    context.imageSmoothingQuality = "high";
    context.drawImage(image.source, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    if (!blob) throw new PhotoError("invalid_image");
    return { blob, ...size };
  } finally {
    image.close();
  }
}
