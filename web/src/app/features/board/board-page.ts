import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { ToggleSwitchModule } from 'primeng/toggleswitch';

import { changeErrorMessage, type ApiError } from '../../core/api/api-error';
import type { JobStatus, JobSummary, Technician } from '../../core/api/models';
import { DispatchStore } from '../../core/dispatch/dispatch-store';
import { DaySwitcher } from '../../shared/day-switcher';
import { STATUS_LABELS } from '../../shared/job-labels';
import { boardColumns, workload } from './board-columns';
import { JobCard } from './job-card';
import { OutstandingJobs } from './outstanding-jobs';

/**
 * The day's jobs by status, with the technicians above them and, above those, the jobs
 * outstanding from earlier days. A job is assigned by dropping it
 * on a technician, and taken back by dropping it on the New column; the board shows the
 * change at once and puts the job back if the API refuses it.
 */
@Component({
  selector: 'app-board-page',
  imports: [
    CdkDropListGroup,
    CdkDropList,
    CdkDrag,
    FormsModule,
    ButtonModule,
    MessageModule,
    ToggleSwitchModule,
    JobCard,
    DaySwitcher,
    OutstandingJobs,
  ],
  templateUrl: './board-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BoardPage {
  protected readonly store = inject(DispatchStore);
  private readonly messages = inject(MessageService);

  protected readonly statusLabels = STATUS_LABELS;
  protected readonly showCancelled = signal(false);
  protected readonly columns = computed(() =>
    boardColumns(this.store.jobs(), { showCancelled: this.showCancelled() }),
  );
  protected readonly openJobs = computed(() => workload(this.store.jobs()));
  protected readonly cancelledCount = computed(
    () => this.store.jobs().filter((job) => job.status === 'cancelled').length,
  );

  /** Which jobs may be dropped where (the API's allowedActions decide). */
  protected readonly canAssign = (drag: CdkDrag<JobSummary>) =>
    drag.data.allowedActions.includes('assign');
  protected readonly canUnassign = (drag: CdkDrag<JobSummary>) =>
    drag.data.allowedActions.includes('unassign');
  protected readonly noDrop = () => false;

  protected canDrag(job: JobSummary): boolean {
    return job.allowedActions.includes('assign') || job.allowedActions.includes('unassign');
  }

  protected dropOnTechnician(event: CdkDragDrop<Technician, unknown, JobSummary>): void {
    const job = event.item.data;
    const technician = event.container.data;
    if (job.technician?.id === technician.id) return;
    this.report(job, this.store.assign(job.id, technician.id));
  }

  protected dropOnNew(event: CdkDragDrop<JobStatus, unknown, JobSummary>): void {
    if (event.previousContainer === event.container) return;
    const job = event.item.data;
    this.report(job, this.store.unassign(job.id));
  }

  protected openJobsLabel(technician: Technician): string {
    const count = this.openJobs().get(technician.id) ?? 0;
    return count === 1 ? '1 open job' : `${count} open jobs`;
  }

  /** The store has already put the job back; this tells the dispatcher why. */
  private report(job: JobSummary, change: Promise<void>): void {
    change.catch((error: ApiError) => {
      this.messages.add({
        severity: 'error',
        summary: `${job.title} was not changed`,
        detail: changeErrorMessage(error),
      });
    });
  }
}
