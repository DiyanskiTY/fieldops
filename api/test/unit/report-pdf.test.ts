import { extractText, getDocumentProxy } from 'unpdf';
import { beforeAll, describe, expect, it } from 'vitest';
import { preparePhoto } from '../../src/modules/photos/image-processing.js';
import { renderReport, type ReportData } from '../../src/modules/reports/report-pdf.js';
import { cameraPhoto, signaturePng } from '../support/images.js';

let base: ReportData;

beforeAll(async () => {
  base = {
    companyName: 'Demo Service Co.',
    jobId: 42,
    title: 'Boiler annual service',
    description: 'Yearly service of the gas boiler.',
    customer: {
      name: 'Ивелина Георгиева',
      address: 'ул. Христо Ботев 87, Стара Загора',
      phone: '+359 88 600 104',
    },
    siteAddress: null,
    technicianName: 'Georgi Ivanov',
    windowStart: new Date('2026-12-03T07:00:00Z'),
    windowEnd: new Date('2026-12-03T09:00:00Z'),
    completedAt: new Date('2026-12-03T08:47:00Z'),
    notes: 'Replaced the burner seal. Pressure 1.5 bar.',
    signerName: 'Ивелина Георгиева',
    signature: await signaturePng(),
    photos: [
      await preparePhoto(await cameraPhoto(1200, 900)),
      await preparePhoto(await cameraPhoto(900, 1200)),
    ],
    timeZone: 'Europe/Sofia',
  };
});

async function read(pdf: Buffer): Promise<{ pages: number; text: string }> {
  const document = await getDocumentProxy(new Uint8Array(pdf));
  const { totalPages, text } = await extractText(document, { mergePages: true });
  return { pages: totalPages, text: text.replace(/\s+/g, ' ') };
}

/*
 * Images in the PDF, read from the object dictionaries (which are not compressed): photos are
 * JPEG (DCTDecode) images; the signature is a PNG, stored as an image plus a soft mask for
 * its transparency.
 */
const count = (pdf: Buffer, pattern: RegExp) =>
  (pdf.toString('latin1').match(pattern) ?? []).length;
const jpegImages = (pdf: Buffer) => count(pdf, /\/Filter \/DCTDecode/g);
const transparentImages = (pdf: Buffer) => count(pdf, /\/SMask \d+ 0 R/g);

describe('renderReport', () => {
  it('is a PDF with the job, the customer, the work done and the signer', async () => {
    const pdf = await renderReport(base);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const { text } = await read(pdf);
    for (const expected of [
      'Demo Service Co.',
      'Job #42',
      'Boiler annual service',
      'Yearly service of the gas boiler.',
      'Ивелина Георгиева',
      'ул. Христо Ботев 87, Стара Загора',
      'Georgi Ivanov',
      'Replaced the burner seal. Pressure 1.5 bar.',
    ]) {
      expect(text).toContain(expected);
    }
  });

  it("names the place of the work when it is not the customer's address", async () => {
    const { text } = await read(
      await renderReport({ ...base, siteAddress: 'бул. Цар Симеон Велики 120, Стара Загора' }),
    );
    expect(text).toContain('Work done at бул. Цар Симеон Велики 120, Стара Загора');
    expect(text).toContain("Customer's address ул. Христо Ботев 87, Стара Загора");
  });

  it('keeps words searchable and copyable (no fi or ffi ligatures)', async () => {
    const { text } = await read(
      await renderReport({
        ...base,
        notes: 'Cleaned the filters in the offices; fitted a new fuse.',
      }),
    );
    expect(text).toContain('Cleaned the filters in the offices; fitted a new fuse.');
  });

  it('prints the times in the given time zone', async () => {
    const { text } = await read(await renderReport(base));
    expect(text).toContain('3 Dec 2026, 10:47'); // 08:47 UTC is 10:47 in Sofia
    expect(text).toContain('09:00–11:00');
  });

  it('embeds the signature and every photo', async () => {
    const pdf = await renderReport(base);
    expect(jpegImages(pdf)).toBe(2);
    expect(transparentImages(pdf)).toBe(1);
  });

  it('works without photos, notes, description, phone or technician', async () => {
    const pdf = await renderReport({
      ...base,
      photos: [],
      notes: null,
      description: null,
      customer: { ...base.customer, phone: null },
      technicianName: null,
    });
    const { pages, text } = await read(pdf);
    expect(pages).toBe(1);
    expect(jpegImages(pdf)).toBe(0);
    expect(transparentImages(pdf)).toBe(1);
    expect(text).toContain('Ивелина Георгиева');
  });

  it('runs onto more pages when there are many photos', async () => {
    const photos = Array.from({ length: 8 }, () => base.photos[0]!);
    const { pages } = await read(await renderReport({ ...base, photos }));
    expect(pages).toBeGreaterThan(1);
  });
});
