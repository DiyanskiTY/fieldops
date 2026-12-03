import {
  Validators,
  type FormControl,
  type FormGroup,
  type NonNullableFormBuilder,
  type ValidatorFn,
} from '@angular/forms';

import type {
  ErrorDetail,
  JobCreate,
  JobPriority,
  JobSummary,
  JobUpdate,
} from '../../core/api/models';

/*
 * The job form: its controls, its rules, and the conversion to and from the API's shapes. The
 * limits match the API's (api/src/modules/jobs/jobs.router.ts); the API checks them again.
 */

export const JOB_LIMITS = { title: 160, description: 4000 } as const;

export interface JobFormValue {
  customerId: number | null;
  title: string;
  description: string;
  windowStart: Date | null;
  windowEnd: Date | null;
  priority: JobPriority;
}

export type JobForm = FormGroup<{
  customerId: FormControl<number | null>;
  title: FormControl<string>;
  description: FormControl<string>;
  windowStart: FormControl<Date | null>;
  windowEnd: FormControl<Date | null>;
  priority: FormControl<JobPriority>;
}>;

/** On the form group: { windowOrder: true } when the window ends before it starts. */
export const windowOrder: ValidatorFn = (group) => {
  const start: unknown = group.get('windowStart')?.value;
  const end: unknown = group.get('windowEnd')?.value;
  return start instanceof Date && end instanceof Date && end <= start
    ? { windowOrder: true }
    : null;
};

const HOUR_MS = 60 * 60_000;

/** An empty form for a new job: today from the next full hour, two hours, normal priority. */
export function createJobForm(fb: NonNullableFormBuilder, now: Date): JobForm {
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  start.setTime(start.getTime() + HOUR_MS);
  return fb.group(
    {
      customerId: fb.control<number | null>(null, Validators.required),
      title: fb.control('', [
        Validators.required,
        Validators.maxLength(JOB_LIMITS.title),
        notBlank,
      ]),
      description: fb.control('', Validators.maxLength(JOB_LIMITS.description)),
      windowStart: fb.control<Date | null>(start, Validators.required),
      windowEnd: fb.control<Date | null>(
        new Date(start.getTime() + 2 * HOUR_MS),
        Validators.required,
      ),
      priority: fb.control<JobPriority>('normal'),
    },
    { validators: windowOrder },
  );
}

/** Spaces only count as empty, as the API trims them. */
const notBlank: ValidatorFn = (control) =>
  typeof control.value === 'string' && control.value !== '' && control.value.trim() === ''
    ? { required: true }
    : null;

export function jobFormValue(job: JobSummary): JobFormValue {
  return {
    customerId: job.customer.id,
    title: job.title,
    description: job.description ?? '',
    windowStart: new Date(job.windowStart),
    windowEnd: new Date(job.windowEnd),
    priority: job.priority,
  };
}

/** The new job to send. Only for a valid form. */
export function toJobCreate(value: JobFormValue): JobCreate {
  const { customerId, windowStart, windowEnd } = value;
  if (customerId === null || windowStart === null || windowEnd === null) {
    throw new Error('toJobCreate() needs a valid form');
  }
  return {
    customerId,
    title: value.title.trim(),
    description: value.description.trim() || null,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    priority: value.priority,
  };
}

/** The changed fields of the job, with expectedUpdatedAt; null when nothing changed. */
export function toJobUpdate(value: JobFormValue, original: JobSummary): JobUpdate | null {
  const next = toJobCreate(value);
  const changes: JobUpdate = {};
  if (next.customerId !== original.customer.id) changes.customerId = next.customerId;
  if (next.title !== original.title) changes.title = next.title;
  if ((next.description ?? null) !== original.description) changes.description = next.description;
  if (!sameInstant(next.windowStart, original.windowStart)) changes.windowStart = next.windowStart;
  if (!sameInstant(next.windowEnd, original.windowEnd)) changes.windowEnd = next.windowEnd;
  if (next.priority !== original.priority) changes.priority = next.priority;
  return Object.keys(changes).length === 0
    ? null
    : { ...changes, expectedUpdatedAt: original.updatedAt };
}

const sameInstant = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();

/**
 * Puts the API's field problems on the form's controls ({ server: message }). Returns the
 * messages of fields the form does not have, to show above it.
 */
export function applyServerErrors(form: JobForm, details: ErrorDetail[]): string[] {
  const rest: string[] = [];
  for (const { field, message } of details) {
    const control = form.get(field);
    if (control) {
      control.setErrors({ ...control.errors, server: message });
      control.markAsTouched();
    } else {
      rest.push(`${field}: ${message}`);
    }
  }
  return rest;
}
