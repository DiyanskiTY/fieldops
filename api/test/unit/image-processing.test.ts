import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  InvalidImageError,
  PHOTO_MAX_EDGE,
  preparePhoto,
  prepareSignature,
  SIGNATURE_MAX_WIDTH,
} from '../../src/modules/photos/image-processing.js';
import { cameraPhoto, signaturePng } from '../support/images.js';

describe('preparePhoto', () => {
  it('shrinks a large photo to 1600 px on its longer side, as a JPEG', async () => {
    const output = await preparePhoto(await cameraPhoto(4000, 3000));
    const meta = await sharp(output).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([PHOTO_MAX_EDGE, 1200]);
  });

  it('turns a photo upright by its EXIF orientation', async () => {
    // Orientation 6: the camera was turned 90°, the pixels are stored landscape.
    const output = await preparePhoto(await cameraPhoto(800, 600, 6));
    const meta = await sharp(output).metadata();
    expect([meta.width, meta.height]).toEqual([600, 800]);
    expect(meta.orientation).toBeUndefined();
  });

  it('keeps no metadata (camera, owner, GPS)', async () => {
    const input = await cameraPhoto(800, 600);
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const output = await preparePhoto(input);
    expect((await sharp(output).metadata()).exif).toBeUndefined();
    expect(output.includes(Buffer.from('Owner of the phone'))).toBe(false);
  });

  it('does not enlarge a small photo', async () => {
    const meta = await sharp(await preparePhoto(await cameraPhoto(640, 480))).metadata();
    expect([meta.width, meta.height]).toEqual([640, 480]);
  });

  it('accepts a PNG photo and stores it as JPEG', async () => {
    const png = await sharp({
      create: { width: 300, height: 200, channels: 4, background: '#fff0' },
    })
      .png()
      .toBuffer();
    expect((await sharp(await preparePhoto(png)).metadata()).format).toBe('jpeg');
  });

  it('refuses bytes that are not an image', async () => {
    await expect(preparePhoto(Buffer.from('not an image at all'))).rejects.toBeInstanceOf(
      InvalidImageError,
    );
  });
});

describe('prepareSignature', () => {
  it('keeps a PNG signature as PNG, transparent, without metadata', async () => {
    const output = await prepareSignature(await signaturePng(600, 200));
    const meta = await sharp(output).metadata();
    expect(meta.format).toBe('png');
    expect([meta.width, meta.height]).toEqual([600, 200]);
    expect(meta.hasAlpha).toBe(true);
    expect(meta.exif).toBeUndefined();
  });

  it('shrinks a very wide signature', async () => {
    const meta = await sharp(await prepareSignature(await signaturePng(3000, 900))).metadata();
    expect(meta.width).toBe(SIGNATURE_MAX_WIDTH);
  });

  it('refuses a JPEG, and bytes that are not an image', async () => {
    for (const input of [await cameraPhoto(600, 200), Buffer.from('<svg/>')]) {
      await expect(prepareSignature(input)).rejects.toBeInstanceOf(InvalidImageError);
    }
  });
});
