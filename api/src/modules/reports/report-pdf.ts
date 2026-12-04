import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';

/*
 * The PDF a customer gets when a job is done: what was done, where and when, the notes,
 * the customer's signature and the photos. Text is set in DejaVu Sans, which covers Latin
 * and Cyrillic (PDF's standard fonts cannot print Bulgarian names).
 */

export interface ReportData {
  companyName: string;
  jobId: number;
  title: string;
  description: string | null;
  customer: { name: string; address: string; phone: string | null };
  /** Where the work was done, when not at the customer's address. */
  siteAddress: string | null;
  technicianName: string | null;
  windowStart: Date;
  windowEnd: Date;
  completedAt: Date;
  notes: string | null;
  signerName: string;
  /** PNG */
  signature: Buffer;
  /** JPEGs, in the order they were taken. */
  photos: Buffer[];
  /** Dates are printed in this zone, e.g. Europe/Sofia. */
  timeZone: string;
}

const require = createRequire(import.meta.url);
const FONT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');

const MARGIN = 50;
const LABEL_WIDTH = 110;
const PHOTO_SIZE: [number, number] = [235, 176];
const SIGNATURE_SIZE: [number, number] = [220, 80];
const MUTED = '#555555';

/**
 * No ligatures: some PDF readers cannot map a ligature glyph back to its letters, and
 * "filters" would be found, copied and read aloud as "flters". fontkit, which shapes the
 * text, turns a feature off only when given { tag: false } (an array only adds features to
 * its defaults, which include liga); @types/pdfkit knows the array form only, hence the cast.
 */
const NO_LIGATURES = { liga: false, clig: false, dlig: false, hlig: false };
const PLAIN: PDFKit.Mixins.TextOptions = {
  features: NO_LIGATURES as unknown as PDFKit.Mixins.OpenTypeFeatures[],
};

function formats(timeZone: string) {
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return {
    dateTime: (value: Date) => `${date.format(value)}, ${time.format(value)}`,
    window: (start: Date, end: Date) =>
      date.format(start) === date.format(end)
        ? `${date.format(start)}, ${time.format(start)}–${time.format(end)}`
        : `${date.format(start)}, ${time.format(start)} – ${date.format(end)}, ${time.format(end)}`,
  };
}

/** Collects the PDF stream into one Buffer. */
function toBuffer(document: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    document.on('data', (chunk: Buffer) => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
    document.end();
  });
}

export function renderReport(data: ReportData): Promise<Buffer> {
  const { dateTime, window } = formats(data.timeZone);
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    info: { Title: `Job #${data.jobId} report: ${data.title}`, Author: data.companyName },
  });
  doc.registerFont('body', FONT);
  doc.registerFont('bold', FONT_BOLD);
  const contentWidth = doc.page.width - 2 * MARGIN;
  const bottom = () => doc.page.height - MARGIN;

  /** Starts a new page when the next block (of the height) would not fit. */
  const ensureRoom = (height: number) => {
    if (doc.y + height > bottom()) doc.addPage();
  };

  const heading = (text: string) => {
    ensureRoom(40);
    doc.moveDown(0.8).font('bold').fontSize(12).fillColor('black').text(text, PLAIN);
    doc.moveDown(0.3);
  };

  const row = (label: string, value: string) => {
    const y = doc.y;
    doc
      .font('body')
      .fontSize(10)
      .fillColor(MUTED)
      .text(label, MARGIN, y, { ...PLAIN, width: LABEL_WIDTH });
    doc
      .fillColor('black')
      .text(value, MARGIN + LABEL_WIDTH, y, { ...PLAIN, width: contentWidth - LABEL_WIDTH });
    doc.x = MARGIN;
    doc.moveDown(0.2);
  };

  const paragraph = (text: string) => {
    doc
      .font('body')
      .fontSize(10)
      .fillColor('black')
      .text(text, { ...PLAIN, width: contentWidth });
  };

  // Header
  doc.font('bold').fontSize(18).text(data.companyName, PLAIN);
  doc.font('body').fontSize(11).fillColor(MUTED).text(`Service report · Job #${data.jobId}`, PLAIN);
  doc.moveDown(0.8);

  row('Job', data.title);
  row('Customer', data.customer.name);
  if (data.siteAddress === null) {
    row('Address', data.customer.address);
  } else {
    row('Work done at', data.siteAddress);
    row("Customer's address", data.customer.address);
  }
  if (data.customer.phone) row('Phone', data.customer.phone);
  if (data.technicianName) row('Technician', data.technicianName);
  row('Time window', window(data.windowStart, data.windowEnd));
  row('Completed', dateTime(data.completedAt));

  if (data.description) {
    heading('The job');
    paragraph(data.description);
  }
  if (data.notes) {
    heading('Work done');
    paragraph(data.notes);
  }

  heading('Signature');
  ensureRoom(SIGNATURE_SIZE[1] + 30);
  doc.image(data.signature, MARGIN, doc.y, { fit: SIGNATURE_SIZE });
  doc.y += SIGNATURE_SIZE[1] + 4;
  doc
    .font('body')
    .fontSize(10)
    .fillColor(MUTED)
    .text(`Signed by ${data.signerName}`, MARGIN, undefined, PLAIN);

  if (data.photos.length > 0) {
    heading(`Photos (${data.photos.length})`);
    const gap = contentWidth - 2 * PHOTO_SIZE[0];
    data.photos.forEach((photo, index) => {
      const column = index % 2;
      if (column === 0) ensureRoom(PHOTO_SIZE[1]);
      const x = MARGIN + column * (PHOTO_SIZE[0] + gap);
      doc.image(photo, x, doc.y, { fit: PHOTO_SIZE, align: 'center', valign: 'center' });
      if (column === 1 || index === data.photos.length - 1) doc.y += PHOTO_SIZE[1] + 10;
    });
  }

  return toBuffer(doc);
}
