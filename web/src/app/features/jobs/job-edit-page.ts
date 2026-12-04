import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  numberAttribute,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
import { TextareaModule } from 'primeng/textarea';
import { finalize, type Observable } from 'rxjs';

import { ApiError, toApiError } from '../../core/api/api-error';
import { CustomersApi, JobsApi } from '../../core/api/fieldops-api';
import { JOB_LIMITS } from '../../core/api/limits';
import type { Customer, JobDetail, JobPriority } from '../../core/api/models';
import { NOW } from '../../core/clock';
import { PRIORITY_LABELS } from '../../shared/job-labels';
import { applyServerErrors } from '../../shared/server-errors';
import { CustomerSummary } from './customer-summary';
import { createJobForm, jobFormValue, toJobCreate, toJobUpdate } from './job-form';

const PRIORITIES: JobPriority[] = ['low', 'normal', 'high', 'urgent'];

/** Creates a job (/jobs/new) or changes an open one (/jobs/:id/edit). */
@Component({
  selector: 'app-job-edit-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    ButtonModule,
    DatePickerModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    SelectButtonModule,
    TextareaModule,
    CustomerSummary,
  ],
  templateUrl: './job-edit-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JobEditPage {
  private readonly jobsApi = inject(JobsApi);
  private readonly customersApi = inject(CustomersApi);
  private readonly router = inject(Router);
  private readonly messages = inject(MessageService);

  /** The job to change; none for a new job. */
  readonly id = input(undefined, {
    transform: (value: string | undefined) =>
      value === undefined ? undefined : numberAttribute(value),
  });

  protected readonly form = createJobForm(inject(NonNullableFormBuilder), inject(NOW)());
  protected readonly limits = JOB_LIMITS;
  protected readonly priorities = PRIORITIES.map((value) => ({
    value,
    label: PRIORITY_LABELS[value],
  }));

  protected readonly customers = signal<Customer[]>([]);
  /** Each customer once, with the address and phone that tell namesakes apart. */
  protected readonly customerOptions = computed(() =>
    this.customers().map((customer) => ({
      id: customer.id,
      label: `${customer.name} · ${customer.address}`,
      customer,
      /** What the dropdown's search looks in. */
      search: [customer.name, customer.address, customer.phone, customer.email].join(' '),
    })),
  );
  private readonly customerId = toSignal(this.form.controls.customerId.valueChanges, {
    initialValue: this.form.controls.customerId.value,
  });
  /** The chosen customer, shown beside the form. */
  protected readonly selectedCustomer = computed(() => {
    const id = this.customerId();
    return this.customers().find((customer) => customer.id === id) ?? null;
  });
  protected readonly original = signal<JobDetail | null>(null);
  protected readonly editing = computed(() => this.id() !== undefined);
  protected readonly editable = computed(() => {
    const job = this.original();
    return job === null || job.allowedActions.includes('edit');
  });
  protected readonly loadError = signal<ApiError | null>(null);
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  /** Problems the API found that no field shows, and conflicts. */
  protected readonly formErrors = signal<string[]>([]);
  protected readonly stale = signal(false);

  constructor() {
    this.customersApi.list().subscribe({
      next: (customers) => this.customers.set(customers),
      error: (error: unknown) => this.loadError.set(toApiError(error)),
    });
    effect(() => {
      const id = this.id();
      if (id !== undefined) untracked(() => this.loadJob(id));
    });
  }

  protected showError(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.invalid && (control.touched || this.submitted());
  }

  protected windowOrderError(): boolean {
    return (
      this.form.hasError('windowOrder') &&
      (this.form.controls.windowEnd.touched || this.submitted())
    );
  }

  protected reload(): void {
    const id = this.id();
    if (id !== undefined) this.loadJob(id);
  }

  protected save(): void {
    this.submitted.set(true);
    this.formErrors.set([]);
    if (this.form.invalid || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const original = this.original();
    if (original === null) {
      this.send(this.jobsApi.create(toJobCreate(value)), 'The job was created');
      return;
    }
    const changes = toJobUpdate(value, original);
    if (changes === null) {
      void this.router.navigate(['/jobs', original.id]);
      return;
    }
    this.send(this.jobsApi.update(original.id, changes), 'The job was saved');
  }

  private loadJob(id: number): void {
    this.stale.set(false);
    this.jobsApi.get(id).subscribe({
      next: (job) => {
        this.original.set(job);
        this.form.reset(jobFormValue(job));
        if (job.allowedActions.includes('edit')) this.form.enable();
        else this.form.disable();
      },
      error: (error: unknown) => this.loadError.set(toApiError(error)),
    });
  }

  private send(request: Observable<JobDetail>, done: string): void {
    this.saving.set(true);
    request.pipe(finalize(() => this.saving.set(false))).subscribe({
      next: (job) => {
        this.messages.add({ severity: 'success', summary: done });
        void this.router.navigate(['/jobs', job.id]);
      },
      error: (error: unknown) => this.showSaveError(toApiError(error)),
    });
  }

  private showSaveError(error: ApiError): void {
    if (error.code === 'STALE_JOB') {
      this.stale.set(true);
      return;
    }
    const rest = applyServerErrors(this.form, error.details);
    this.formErrors.set(error.details.length > 0 ? rest : [error.message]);
  }
}
