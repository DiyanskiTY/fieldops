import sharp from 'sharp';

/*
 * Images made on the fly for the tests: photos with camera metadata, and signature-like
 * PNGs, so no binary fixtures live in the repository.
 */

/** A JPEG of the size, with an EXIF orientation and identifying metadata, as phones write them. */
export function cameraPhoto(width: number, height: number, orientation = 1): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 40, g: 120, b: 200 } } })
    .withMetadata({ orientation })
    .withExif({ IFD0: { Copyright: 'Owner of the phone', Make: 'TestPhone' } })
    .jpeg()
    .toBuffer();
}

/** A transparent PNG with a dark stroke, like a signature drawn on a Compose Canvas. */
export function signaturePng(width = 600, height = 200): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="M20 ${height - 40} C ${width / 3} 20, ${width / 2} ${height}, ${width - 20} 40" stroke="#111" stroke-width="6" fill="none"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
