import sharp, { type Sharp } from 'sharp';

/*
 * Images technicians upload, made safe to store and show: photos become upright JPEGs at
 * most PHOTO_MAX_EDGE pixels on their longer side, signatures stay PNG. Every result is
 * re-encoded without metadata, so no EXIF (camera, owner, GPS position) is kept.
 */

export const PHOTO_MAX_EDGE = 1600;
export const SIGNATURE_MAX_WIDTH = 1200;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_SIGNATURE_BYTES = 1024 * 1024;

export class InvalidImageError extends Error {
  override readonly name = 'InvalidImageError';
}

const PHOTO_FORMATS = new Set(['jpeg', 'png', 'webp', 'heif']);
/** Guards against decompression bombs: a 10 MB file can claim a huge pixel area. */
const MAX_INPUT_PIXELS = 50_000_000;

/** The image's format, or InvalidImageError when the bytes are not an image sharp can read. */
async function formatOf(input: Buffer): Promise<string | undefined> {
  try {
    return (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
  } catch (error) {
    throw new InvalidImageError('The file is not an image that can be read', { cause: error });
  }
}

async function encode(pipeline: Sharp): Promise<Buffer> {
  try {
    return await pipeline.toBuffer();
  } catch (error) {
    throw new InvalidImageError('The image could not be processed', { cause: error });
  }
}

/** A JPEG, PNG, WebP or HEIC photo as an upright JPEG of at most 1600 px. */
export async function preparePhoto(input: Buffer): Promise<Buffer> {
  const format = await formatOf(input);
  if (format === undefined || !PHOTO_FORMATS.has(format)) {
    throw new InvalidImageError('A photo must be a JPEG, PNG, WebP or HEIC image');
  }
  return encode(
    sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate() // upright by the EXIF orientation
      .resize({
        width: PHOTO_MAX_EDGE,
        height: PHOTO_MAX_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' }) // JPEG has no transparency
      .jpeg({ quality: 82, mozjpeg: true }),
  );
}

/** A PNG signature as a PNG of at most 1200 px wide. Anything else is refused. */
export async function prepareSignature(input: Buffer): Promise<Buffer> {
  if ((await formatOf(input)) !== 'png') {
    throw new InvalidImageError('The signature must be a PNG image');
  }
  return encode(
    sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .resize({ width: SIGNATURE_MAX_WIDTH, withoutEnlargement: true })
      .png({ compressionLevel: 9 }),
  );
}
