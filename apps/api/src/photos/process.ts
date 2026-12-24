import sharp from "sharp";
import { detectImageType, type DetectedImageType } from "./detect-type.js";

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const DISPLAY_MAX_PX = 1600;
export const THUMB_MAX_PX = 400;

export type ProcessedPhoto = {
  sourceType: DetectedImageType;
  display: Buffer;
  thumb: Buffer;
  mimeType: "image/jpeg";
};

export class PhotoProcessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PhotoProcessError";
  }
}

async function resizeJpeg(input: Buffer, maxPx: number): Promise<Buffer> {
  return sharp(input, { failOn: "error" })
    .rotate()
    .resize({
      width: maxPx,
      height: maxPx,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
}

/** Validate type and size, strip metadata, and write display plus thumbnail JPEGs. */
export async function processRoomPhoto(input: Buffer): Promise<ProcessedPhoto> {
  if (input.length === 0) {
    throw new PhotoProcessError("Photo file is empty");
  }
  if (input.length > MAX_PHOTO_BYTES) {
    throw new PhotoProcessError("Photo must be 8 MB or smaller");
  }

  const sourceType = detectImageType(input);
  if (!sourceType) {
    throw new PhotoProcessError("Photo must be a JPEG, PNG, or WebP image");
  }

  try {
    const [display, thumb] = await Promise.all([
      resizeJpeg(input, DISPLAY_MAX_PX),
      resizeJpeg(input, THUMB_MAX_PX),
    ]);
    return { sourceType, display, thumb, mimeType: "image/jpeg" };
  } catch {
    throw new PhotoProcessError("Photo could not be read as an image");
  }
}
