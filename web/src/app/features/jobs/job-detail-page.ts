import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  numberAttribute,
  signal,
  untracked,
} from '@angular/core';
import { Location } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { TagModule } from 'primeng/tag';
import { TextareaModule } from 'primeng/textarea';
import { filter, finalize, type Observable, type Subscription } from 'rxjs';

import { ApiError, changeErrorMessage, toApiError } from '../../core/api/api-error';
import { JobsApi, TechniciansApi, type JobChange } from '../../core/api/fieldops-api';
import { NOTE_LIMIT } from '../../core/api/limits';
import type { JobDetail, Technician } from '../../core/api/models';
import { LIVE_CONNECTION } from '../../core/live/live-connection';
import { isOpenedFromMap } from '../../shared/back-link';
import { formatDateTime, formatWindowWithDay } from '../../shared/format';
import {
  describeEvent,
  PRIORITY_LABELS,
  PRIORITY_SEVERITY,
  STATUS_LABELS,
  STATUS_SEVERITY,
} from '../../shared/job-labels';

/**
 * One job: its details, the actions the API allows the dispatcher now, its history, and once
 * it is done, the photos and the signed report. It loads the job again whenever it changes
 * live, so it never shows a stale status.
 */
@Component({
  selector: 'app-job-detail-page',
  imports: [
    FormsModule,
    RouterLink,
    ButtonModule,
    DialogModule,
    MessageModule,
    SelectModule,
    TagModule,
    TextareaModule,
  ],
  templateUrl: './job-detail-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JobDetailPage {
  private readonly jobsApi = inject(JobsApi);
  private readonly techniciansApi = inject(TechniciansApi);
  private readonly messages = inject(MessageService);

  /** Back to the map when the job was opened from it, otherwise to the board (back-link.ts). */
  protected readonly back = isOpenedFromMap(inject(Location).getState())
    ? { label: 'Map', path: '/map' }
    : { label: 'Board', path: '/board' };
  private loading: Subscription | undefined;

  readonly id = input.required({ transform: numberAttribute });

  protected readonly job = signal<JobDetail | null>(null);
  protected readonly loadError = signal<ApiError | null>(null);
  protected readonly busy = signal(false);

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusSeverity = STATUS_SEVERITY;
  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly prioritySeverity = PRIORITY_SEVERITY;
  protected readonly describeEvent = describeEvent;
  protected readonly formatDateTime = formatDateTime;
  protected readonly noteLimit = NOTE_LIMIT;

  protected readonly allowed = computed(() => new Set(this.job()?.allowedActions ?? []));
  protected readonly window = computed(() => {
    const job = this.job();
    return job ? formatWindowWithDay(job.windowStart, job.windowEnd) : '';
  });

  protected readonly assignOpen = signal(false);
  protected readonly technicians = signal<Technician[]>([]);
  protected readonly technicianOptions = computed(() =>
    this.technicians().map((technician) => ({
      id: technician.id,
      label: technician.onShift ? `${technician.name} · on shift` : technician.name,
    })),
  );
  protected readonly assignTo = signal<number | null>(null);
  protected readonly cancelOpen = signal(false);
  protected readonly cancelNote = signal('');

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => this.load(id));
    });
    inject(LIVE_CONNECTION)
      .events.pipe(
        filter(
          (event) =>
            event.type === 'job.changed' &&
            event.job.id === this.id() &&
            event.job.updatedAt !== this.job()?.updatedAt,
        ),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.load(this.id()));
    inject(DestroyRef).onDestroy(() => this.loading?.unsubscribe());
  }

  protected openAssign(): void {
    this.assignTo.set(this.job()?.technician?.id ?? null);
    this.assignOpen.set(true);
    this.techniciansApi.list().subscribe({
      next: (technicians) => this.technicians.set(technicians),
      error: (error: unknown) => this.toastError('Technicians could not be loaded', error),
    });
  }

  protected confirmAssign(): void {
    const technicianId = this.assignTo();
    if (technicianId === null) return;
    this.act({ action: 'assign', technicianId }, () => this.assignOpen.set(false));
  }

  protected unassign(): void {
    this.act({ action: 'unassign' });
  }

  protected openCancel(): void {
    this.cancelNote.set('');
    this.cancelOpen.set(true);
  }

  protected confirmCancel(): void {
    const note = this.cancelNote().trim() || null;
    this.act({ action: 'cancel', note }, () => this.cancelOpen.set(false));
  }

  protected resendReport(): void {
    const job = this.job();
    if (!job) return;
    this.run(this.jobsApi.resendReport(job.id), (updated) => {
      const report = updated.report;
      this.messages.add(
        report?.emailedAt
          ? { severity: 'success', summary: 'The report was emailed to the customer' }
          : {
              severity: 'warn',
              summary: 'The report was not emailed',
              detail: report?.emailError ?? undefined,
            },
      );
    });
  }

  private load(id: number): void {
    this.loading?.unsubscribe();
    this.loading = this.jobsApi.get(id).subscribe({
      next: (job) => {
        this.job.set(job);
        this.loadError.set(null);
      },
      error: (error: unknown) => this.loadError.set(toApiError(error)),
    });
  }

  /** Sends the change made on the job as shown; a 409 means someone else was first. */
  private act(change: JobChange, done?: () => void): void {
    const job = this.job();
    if (job) this.run(this.jobsApi.change(job, change), () => done?.());
  }

  private run(request: Observable<JobDetail>, then: (job: JobDetail) => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    request.pipe(finalize(() => this.busy.set(false))).subscribe({
      next: (job) => {
        this.job.set(job);
        then(job);
      },
      error: (error: unknown) => {
        const apiError = this.toastError('The job was not changed', error);
        if (apiError.status === 409) this.load(this.id());
      },
    });
  }

  private toastError(summary: string, error: unknown): ApiError {
    const apiError = toApiError(error);
    this.messages.add({ severity: 'error', summary, detail: changeErrorMessage(apiError) });
    return apiError;
  }
}
