import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TagModule } from 'primeng/tag';

import type { JobSummary } from '../../core/api/models';
import { formatWindow } from '../../shared/format';
import { PRIORITY_LABELS, PRIORITY_SEVERITY } from '../../shared/job-labels';

/** A job on the board: what, for whom, when, and who has it. */
@Component({
  selector: 'app-job-card',
  imports: [RouterLink, TagModule],
  template: `
    <article
      class="flex flex-col gap-1 rounded-border border border-surface bg-surface-0 p-3 shadow-xs"
      [class.opacity-60]="pending()"
    >
      <div class="flex items-start justify-between gap-2">
        <a
          [routerLink]="['/jobs', job().id]"
          class="font-medium leading-snug text-color hover:underline focus-visible:outline-2 focus-visible:outline-primary"
          >{{ job().title }}</a
        >
        @if (showPriority()) {
          <p-tag
            [value]="priorityLabels[job().priority]"
            [severity]="prioritySeverity[job().priority]"
          />
        }
      </div>
      <p class="text-sm text-muted-color">{{ job().customer.name }}</p>
      <p class="flex items-center gap-1.5 text-xs text-muted-color">
        <i class="pi pi-clock text-xs" aria-hidden="true"></i>{{ window() }}
      </p>
      @if (job().technician; as technician) {
        <p class="flex items-center gap-1.5 text-xs text-color">
          <i class="pi pi-user text-xs" aria-hidden="true"></i>{{ technician.name }}
        </p>
      }
      @if (pending()) {
        <p class="text-xs text-muted-color" role="status">Saving…</p>
      }
    </article>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JobCard {
  readonly job = input.required<JobSummary>();
  /** A change of the job is on its way to the API. */
  readonly pending = input(false);

  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly prioritySeverity = PRIORITY_SEVERITY;
  protected readonly window = computed(() =>
    formatWindow(this.job().windowStart, this.job().windowEnd),
  );
  protected readonly showPriority = computed(
    () => this.job().priority === 'high' || this.job().priority === 'urgent',
  );
}
