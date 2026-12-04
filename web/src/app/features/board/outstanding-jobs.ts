import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { DialogModule } from 'primeng/dialog';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';

import { changeErrorMessage, type ApiError } from '../../core/api/api-error';
import type { JobSummary } from '../../core/api/models';
import { NOW } from '../../core/clock';
import { DispatchStore } from '../../core/dispatch/dispatch-store';
import { formatWindowWithDay } from '../../shared/format';
import { STATUS_LABELS, STATUS_SEVERITY } from '../../shared/job-labels';
import { dueAgo, suggestedWindow } from './outstanding';

/**
 * The jobs outstanding from earlier days, above the board: missed, put off or not finished on
 * their day, whichever day the board shows, so none is forgotten. Each can be moved to a new
 * time window (by default the same hours on the day shown) or opened. Hidden when there are none.
 */
@Component({
  selector: 'app-outstanding-jobs',
  imports: [
    FormsModule,
    RouterLink,
    ButtonModule,
    DatePickerModule,
    DialogModule,
    MessageModule,
    TagModule,
  ],
  template: `
    @if (jobs().length > 0) {
      <section
        aria-labelledby="outstanding-heading"
        class="rounded-border border border-amber-300 bg-amber-50 p-3"
        data-testid="outstanding"
      >
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2
            id="outstanding-heading"
            class="flex items-center gap-2 text-sm font-semibold text-amber-900"
          >
            <i class="pi pi-exclamation-triangle" aria-hidden="true"></i>
            Outstanding from earlier days
            <span class="rounded-full bg-amber-200 px-2 text-xs" data-testid="outstanding-count">{{
              jobs().length
            }}</span>
          </h2>
          <span class="text-xs text-amber-900">
            Not finished on their day: move them to a new day, or open them.
          </span>
          <p-button
            styleClass="ml-auto"
            [label]="expanded() ? 'Hide' : 'Show'"
            [text]="true"
            size="small"
            [ariaLabel]="(expanded() ? 'Hide' : 'Show') + ' the outstanding jobs'"
            (onClick)="expanded.set(!expanded())"
          />
        </div>

        @if (expanded()) {
          <ul class="mt-3 grid gap-2 xl:grid-cols-2">
            @for (job of jobs(); track job.id) {
              <li
                class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-border border border-surface bg-surface-0 px-3 py-2.5"
                [attr.data-testid]="'outstanding-' + job.id"
              >
                <div class="min-w-0 flex-1 basis-64">
                  <a
                    [routerLink]="['/jobs', job.id]"
                    class="font-medium text-color hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                    >{{ job.title }}</a
                  >
                  <p class="truncate text-sm text-muted-color">
                    {{ job.customer.name }} · {{ job.site.address }}
                  </p>
                  <p class="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-color">
                    <i class="pi pi-calendar text-xs" aria-hidden="true"></i>
                    Was {{ when(job) }}
                    <span class="font-medium text-amber-800">· {{ ago(job) }}</span>
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <p-tag
                    [value]="statusLabels[job.status]"
                    [severity]="statusSeverity[job.status]"
                  />
                  <span class="text-xs text-color">{{
                    job.technician?.name ?? 'Not assigned'
                  }}</span>
                  <p-button
                    label="Reschedule"
                    icon="pi pi-calendar-plus"
                    size="small"
                    [outlined]="true"
                    [disabled]="!job.allowedActions.includes('edit')"
                    [ariaLabel]="'Reschedule ' + job.title"
                    (onClick)="open(job)"
                    [attr.data-testid]="'reschedule-' + job.id"
                  />
                </div>
              </li>
            }
          </ul>
        }
      </section>
    } @else if (store.outstandingError(); as error) {
      <p-message severity="warn" data-testid="outstanding-error">
        <span class="flex flex-wrap items-center gap-3">
          The jobs outstanding from earlier days could not be loaded: {{ error.message }}
          <p-button label="Try again" size="small" [text]="true" (onClick)="store.reload()" />
        </span>
      </p-message>
    }

    <p-dialog
      header="Reschedule job"
      [visible]="rescheduling() !== null"
      (visibleChange)="$event || close()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: '30rem' }"
      [breakpoints]="{ '640px': '95vw' }"
    >
      <ng-template #content>
        @if (rescheduling(); as job) {
          <form
            id="reschedule-form"
            class="flex flex-col gap-4"
            novalidate
            (ngSubmit)="save()"
            data-testid="reschedule-dialog"
          >
            <div>
              <p class="font-medium text-color">{{ job.title }}</p>
              <p class="text-sm text-muted-color">{{ job.customer.name }} · was {{ when(job) }}</p>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div class="flex flex-col gap-1.5">
                <label for="reschedule-start" class="text-sm font-medium text-color">From</label>
                <p-datepicker
                  inputId="reschedule-start"
                  name="start"
                  [ngModel]="start()"
                  (ngModelChange)="start.set($event)"
                  [showTime]="true"
                  hourFormat="24"
                  dateFormat="dd M yy"
                  [stepMinute]="15"
                  [showIcon]="true"
                  [showOnFocus]="false"
                  appendTo="body"
                  styleClass="w-full"
                />
              </div>
              <div class="flex flex-col gap-1.5">
                <label for="reschedule-end" class="text-sm font-medium text-color">To</label>
                <p-datepicker
                  inputId="reschedule-end"
                  name="end"
                  [ngModel]="end()"
                  (ngModelChange)="end.set($event)"
                  [showTime]="true"
                  hourFormat="24"
                  dateFormat="dd M yy"
                  [stepMinute]="15"
                  [showIcon]="true"
                  [showOnFocus]="false"
                  appendTo="body"
                  styleClass="w-full"
                />
              </div>
            </div>
            @if (problem(); as message) {
              <p-message severity="warn" role="alert" data-testid="reschedule-error">{{
                message
              }}</p-message>
            }
          </form>
        }
      </ng-template>
      <ng-template #footer>
        <p-button label="Cancel" [text]="true" severity="secondary" (onClick)="close()" />
        <p-button
          label="Move job"
          icon="pi pi-check"
          [loading]="saving()"
          [disabled]="saving()"
          (onClick)="save()"
          data-testid="reschedule-save"
        />
      </ng-template>
    </p-dialog>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OutstandingJobs {
  protected readonly store = inject(DispatchStore);
  private readonly messages = inject(MessageService);
  private readonly now = inject(NOW);

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusSeverity = STATUS_SEVERITY;
  protected readonly jobs = this.store.outstanding;
  protected readonly expanded = signal(true);

  /** The job in the reschedule dialog; null while it is closed. */
  protected readonly rescheduling = signal<JobSummary | null>(null);
  protected readonly start = signal<Date | null>(null);
  protected readonly end = signal<Date | null>(null);
  protected readonly saving = signal(false);
  private readonly saveError = signal<string | null>(null);
  protected readonly problem = computed(() => {
    const start = this.start();
    const end = this.end();
    if (start === null || end === null) return 'Choose when the new window starts and ends.';
    if (end <= start) return 'The window must end after it starts.';
    return this.saveError();
  });

  protected when(job: JobSummary): string {
    return formatWindowWithDay(job.windowStart, job.windowEnd);
  }

  protected ago(job: JobSummary): string {
    return dueAgo(job, this.now());
  }

  protected open(job: JobSummary): void {
    const { start, end } = suggestedWindow(job, this.store.day(), this.now());
    this.start.set(start);
    this.end.set(end);
    this.saveError.set(null);
    this.rescheduling.set(job);
  }

  protected close(): void {
    if (!this.saving()) this.rescheduling.set(null);
  }

  protected async save(): Promise<void> {
    const job = this.rescheduling();
    const start = this.start();
    const end = this.end();
    if (job === null || start === null || end === null || end <= start || this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    try {
      await this.store.reschedule(job, start, end);
      this.messages.add({
        severity: 'success',
        summary: 'Job moved',
        detail: `${job.title}: ${formatWindowWithDay(start.toISOString(), end.toISOString())}`,
      });
      this.rescheduling.set(null);
    } catch (error) {
      // DispatchStore rejects with an ApiError.
      this.saveError.set(changeErrorMessage(error as ApiError));
    } finally {
      this.saving.set(false);
    }
  }
}
