import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';

import type { JobSummary } from '../../core/api/models';
import { NOW } from '../../core/clock';
import { DispatchStore } from '../../core/dispatch/dispatch-store';
import { LIVE_CONNECTION } from '../../core/live/live-connection';
import { FakeLiveConnection } from '../../testing/fake-live-connection';
import { answerOutstanding, isDayJobsRequest } from '../../testing/dispatch-requests';
import { jobDetail, jobSummary, technician } from '../../testing/fixtures';
import { BoardPage } from './board-page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const NEW_JOB = jobSummary({
  id: 1,
  title: 'Boiler annual service',
  updatedAt: '2026-03-10T07:00:00.000Z',
});
const ASSIGNED_JOB = jobSummary({
  id: 2,
  title: 'Install split AC unit',
  status: 'assigned',
  technician: { id: 2, name: 'Georgi Ivanov' },
  allowedActions: ['assign', 'unassign', 'cancel', 'edit'],
  updatedAt: '2026-03-10T07:00:00.000Z',
});

describe('BoardPage', () => {
  let fixture: ComponentFixture<BoardPage>;
  let http: HttpTestingController;
  let toasts: { severity?: string; summary?: string; detail?: string }[];

  beforeEach(async () => {
    toasts = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        DispatchStore,
        { provide: LIVE_CONNECTION, useValue: new FakeLiveConnection() },
        { provide: NOW, useValue: () => new Date(2026, 2, 10, 9, 0) },
        {
          provide: MessageService,
          useValue: { add: (message: (typeof toasts)[number]) => toasts.push(message) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(BoardPage);
    http.expectOne(isDayJobsRequest).flush({ data: [NEW_JOB, ASSIGNED_JOB] });
    http.expectOne('/api/technicians').flush({
      data: [technician({ id: 2, onShift: true }), technician({ id: 4, name: 'Nikolay Dimitrov' })],
    });
    answerOutstanding(http);
    await settle();
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  const text = (testId: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${testId}"]`)
      ?.textContent ?? '';

  function dropList(testId: string): CdkDropList {
    return fixture.debugElement
      .query(By.css(`[data-testid="${testId}"]`))
      .injector.get(CdkDropList);
  }

  /** What the CDK emits when a job card is dropped on the list. */
  function drop(job: JobSummary, onto: string, from = 'column-new'): void {
    const container = dropList(onto);
    const event: CdkDragDrop<unknown, unknown, JobSummary> = {
      item: { data: job } as CdkDrag<JobSummary>,
      container,
      previousContainer: dropList(from),
      currentIndex: 0,
      previousIndex: 0,
      isPointerOverContainer: true,
      distance: { x: 40, y: 120 },
      dropPoint: { x: 200, y: 100 },
      event: new MouseEvent('mouseup'),
    };
    container.dropped.emit(event);
  }

  it('shows the jobs in their status columns and the technicians with their open jobs', () => {
    expect(text('column-new')).toContain('Boiler annual service');
    expect(text('column-assigned')).toContain('Install split AC unit');
    expect(text('technician-2')).toContain('Georgi Ivanov');
    expect(text('technician-2')).toContain('On shift');
    expect(text('technician-2')).toContain('1 open job');
    expect(text('technician-4')).toContain('Off shift');
  });

  it('assigns a job dropped on a technician, showing it there at once', async () => {
    drop(NEW_JOB, 'technician-4');
    await fixture.whenStable();
    expect(text('column-assigned')).toContain('Boiler annual service');

    const request = http.expectOne('/api/jobs/1/actions');
    expect(request.request.body).toMatchObject({
      action: 'assign',
      technicianId: 4,
      expectedUpdatedAt: '2026-03-10T07:00:00.000Z',
    });
    request.flush(
      jobDetail({
        ...NEW_JOB,
        status: 'assigned',
        technician: { id: 4, name: 'Nikolay Dimitrov' },
        updatedAt: '2026-03-10T07:01:00.000Z',
        allowedActions: ['assign', 'unassign', 'cancel', 'edit'],
      }),
    );
    await settle();
    await fixture.whenStable();
    expect(text('column-assigned')).toContain('Boiler annual service');
    expect(text('technician-4')).toContain('1 open job');
    expect(toasts).toEqual([]);
  });

  it('puts the job back and says why when the API refuses', async () => {
    drop(NEW_JOB, 'technician-4');
    http
      .expectOne('/api/jobs/1/actions')
      .flush(
        { error: { code: 'STALE_JOB', message: 'The job was changed by someone else' } },
        { status: 409, statusText: 'Conflict' },
      );
    await settle();
    http.expectOne('/api/jobs/1').flush(jobDetail({ ...NEW_JOB }));
    await settle();
    await fixture.whenStable();

    expect(text('column-new')).toContain('Boiler annual service');
    expect(text('column-assigned')).not.toContain('Boiler annual service');
    expect(toasts).toEqual([
      expect.objectContaining({
        severity: 'error',
        summary: 'Boiler annual service was not changed',
      }),
    ]);
    expect(toasts[0]?.detail).toContain('Someone else changed this job first');
  });

  it('unassigns a job dropped back on the New column', async () => {
    drop(ASSIGNED_JOB, 'column-new', 'column-assigned');
    const request = http.expectOne('/api/jobs/2/actions');
    expect(request.request.body).toMatchObject({ action: 'unassign' });
    request.flush(
      jobDetail({
        ...ASSIGNED_JOB,
        status: 'new',
        technician: null,
        updatedAt: '2026-03-10T07:02:00.000Z',
      }),
    );
    await settle();
    await fixture.whenStable();
    expect(text('column-new')).toContain('Install split AC unit');
  });

  it('does nothing when a job is dropped on its own technician or its own column', () => {
    drop(ASSIGNED_JOB, 'technician-2', 'column-assigned');
    drop(NEW_JOB, 'column-new', 'column-new');
    http.expectNone('/api/jobs/1/actions');
    http.expectNone('/api/jobs/2/actions');
  });
});
