import { PlatformLocation } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';

import type { JobDetail } from '../../core/api/models';
import { LIVE_CONNECTION } from '../../core/live/live-connection';
import { OPENED_FROM_MAP } from '../../shared/back-link';
import { FakeLiveConnection } from '../../testing/fake-live-connection';
import { jobDetail } from '../../testing/fixtures';
import { JobDetailPage } from './job-detail-page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const DISPATCHER = { id: 1, name: 'Desislava Petrova' };
const GEORGI = { id: 2, name: 'Georgi Ivanov' };

const DONE_JOB = jobDetail({
  id: 12,
  status: 'done',
  technician: GEORGI,
  allowedActions: [],
  updatedAt: '2026-03-10T10:40:00.000Z',
  events: [
    {
      id: 1,
      kind: 'create',
      fromStatus: null,
      toStatus: 'new',
      user: DISPATCHER,
      technician: null,
      note: null,
      createdAt: '2026-03-09T12:00:00.000Z',
    },
    {
      id: 2,
      kind: 'assign',
      fromStatus: 'new',
      toStatus: 'assigned',
      user: DISPATCHER,
      technician: GEORGI,
      note: null,
      createdAt: '2026-03-09T12:05:00.000Z',
    },
    {
      id: 3,
      kind: 'start',
      fromStatus: 'assigned',
      toStatus: 'en_route',
      user: GEORGI,
      technician: null,
      note: null,
      createdAt: '2026-03-10T07:40:00.000Z',
    },
    {
      id: 4,
      kind: 'complete',
      fromStatus: 'in_progress',
      toStatus: 'done',
      user: GEORGI,
      technician: null,
      note: 'Seal replaced',
      createdAt: '2026-03-10T10:40:00.000Z',
    },
  ],
  photos: [
    {
      id: 31,
      url: '/api/files/photos/12/a.jpg?exp=1773140400&sig=abc',
      takenAt: '2026-03-10T09:10:00.000Z',
    },
    {
      id: 32,
      url: '/api/files/photos/12/b.jpg?exp=1773140400&sig=def',
      takenAt: '2026-03-10T09:20:00.000Z',
    },
  ],
  report: {
    signerName: 'Ivelina Georgieva',
    notes: 'Replaced the seal and tested the pressure.',
    completedAt: '2026-03-10T10:40:00.000Z',
    signatureUrl: '/api/files/signatures/12/s.png?exp=1773140400&sig=ghi',
    pdfUrl: '/api/files/reports/12/r.pdf?exp=1773140400&sig=jkl',
    emailedAt: '2026-03-10T10:40:05.000Z',
    emailError: null,
  },
});

describe('JobDetailPage', () => {
  let fixture: ComponentFixture<JobDetailPage>;
  let http: HttpTestingController;
  let live: FakeLiveConnection;

  beforeEach(() => {
    live = new FakeLiveConnection();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        MessageService,
        ConfirmationService,
        { provide: LIVE_CONNECTION, useValue: live },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open(job: JobDetail): Promise<HTMLElement> {
    fixture = TestBed.createComponent(JobDetailPage);
    fixture.componentRef.setInput('id', job.id);
    await fixture.whenStable();
    http.expectOne(`/api/jobs/${job.id}`).flush(job);
    await settle();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const byTestId = (page: HTMLElement, id: string) => page.querySelector(`[data-testid="${id}"]`);

  it("shows where the work is, and the customer's address when that is elsewhere", async () => {
    const atCustomer = await open(jobDetail({ id: 7 }));
    expect(byTestId(atCustomer, 'site-address')?.textContent?.trim()).toBe(
      'bul. Ruski 7, Stara Zagora',
    );
    fixture.destroy();

    const elsewhere = await open(
      jobDetail({
        id: 8,
        site: {
          address: 'ul. Han Asparuh 12, Stara Zagora',
          lat: 42.4311,
          lng: 25.6187,
          locatedBy: 'address',
          atCustomerAddress: false,
        },
      }),
    );
    const text = byTestId(elsewhere, 'site-address')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(text).toBe(
      'ul. Han Asparuh 12, Stara Zagora For this job only. The customer is at bul. Ruski 7, Stara Zagora.',
    );
  });

  it('shows the history, oldest first, with who made each change', async () => {
    const page = await open(DONE_JOB);
    const items = [...page.querySelectorAll('[data-testid="history"] li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(items).toHaveLength(4);
    expect(items[0]).toContain('Created');
    expect(items[0]).toContain('Desislava Petrova');
    expect(items[1]).toContain('Assigned to Georgi Ivanov');
    expect(items[2]).toContain('On the way');
    expect(items[3]).toContain('Completed');
    expect(items[3]).toContain('Seal replaced');
  });

  it('shows the photos through their signed links', async () => {
    const page = await open(DONE_JOB);
    const images = [...page.querySelectorAll<HTMLImageElement>('[data-testid="photos"] img')];
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      '/api/files/photos/12/a.jpg?exp=1773140400&sig=abc',
      '/api/files/photos/12/b.jpg?exp=1773140400&sig=def',
    ]);
    expect(images.every((img) => img.alt.length > 0)).toBe(true);
  });

  it('shows the report: signer, signature, the PDF link and the email', async () => {
    const page = await open(DONE_JOB);
    const report = byTestId(page, 'report');
    expect(report?.textContent).toContain('Ivelina Georgieva');
    expect(report?.textContent).toContain('Replaced the seal and tested the pressure.');
    expect(byTestId(page, 'signature')?.getAttribute('src')).toBe(
      '/api/files/signatures/12/s.png?exp=1773140400&sig=ghi',
    );
    expect(byTestId(page, 'report-pdf')?.getAttribute('href')).toBe(
      '/api/files/reports/12/r.pdf?exp=1773140400&sig=jkl',
    );
    expect(byTestId(page, 'report-email')?.textContent).toContain('Emailed to the customer');
  });

  it('says why the email failed and sends it again on request', async () => {
    const failed = jobDetail({
      ...DONE_JOB,
      report: {
        ...DONE_JOB.report!,
        emailedAt: null,
        emailError: 'The customer has no email address',
      },
    });
    const page = await open(failed);
    expect(byTestId(page, 'report-email')?.textContent).toContain(
      'The customer has no email address',
    );

    (byTestId(page, 'resend-report')?.querySelector('button') as HTMLButtonElement).click();
    const request = http.expectOne('/api/jobs/12/report/resend');
    expect(request.request.method).toBe('POST');
    request.flush(DONE_JOB);
    await settle();
    await fixture.whenStable();
    expect(byTestId(page, 'report-email')?.textContent).toContain('Emailed to the customer');
  });

  it('offers exactly the actions the API allows', async () => {
    const page = await open(jobDetail({ id: 7, allowedActions: ['assign', 'cancel', 'edit'] }));
    expect(byTestId(page, 'action-assign')).not.toBeNull();
    expect(byTestId(page, 'action-cancel')).not.toBeNull();
    expect(byTestId(page, 'action-edit')).not.toBeNull();
    expect(byTestId(page, 'action-unassign')).toBeNull();
  });

  it('links back to the board, or to the map when the job was opened from it', async () => {
    let page = await open(jobDetail({ id: 7 }));
    expect(byTestId(page, 'back')?.getAttribute('href')).toBe('/board');
    expect(byTestId(page, 'back')?.textContent).toContain('Board');
    fixture.destroy();

    // What the map's link leaves in the history (specs run on Angular's mock PlatformLocation).
    TestBed.inject(PlatformLocation).replaceState(OPENED_FROM_MAP, '', '/jobs/7');
    page = await open(jobDetail({ id: 7 }));
    expect(byTestId(page, 'back')?.getAttribute('href')).toBe('/map');
    expect(byTestId(page, 'back')?.textContent).toContain('Map');
  });

  it('offers no actions on a done job', async () => {
    const page = await open(DONE_JOB);
    expect(page.querySelector('[data-testid^="action-"]')).toBeNull();
  });

  it('loads the job again when it changes live', async () => {
    await open(jobDetail({ id: 7, updatedAt: '2026-03-10T07:00:00.000Z' }));
    live.send({ type: 'job.changed', job: jobDetail({ id: 8 }) });
    live.send({
      type: 'job.changed',
      job: jobDetail({ id: 7, status: 'assigned', updatedAt: '2026-03-10T07:05:00.000Z' }),
    });
    await settle();
    http.expectOne('/api/jobs/7').flush(jobDetail({ id: 7, status: 'assigned' }));
    await settle();
    await fixture.whenStable();
    expect(byTestId(fixture.nativeElement as HTMLElement, 'status')?.textContent).toContain(
      'Assigned',
    );
  });
});
