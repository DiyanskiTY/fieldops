import {
  Validators,
  type FormControl,
  type FormGroup,
  type NonNullableFormBuilder,
  type ValidatorFn,
} from '@angular/forms';

import { JOB_LIMITS } from '../../core/api/limits';
import type {
  JobCreate,
  JobPriority,
  JobSummary,
  JobUpdate,
  LocatedBy,
} from '../../core/api/models';
import type { Point } from '../../shared/point-map';

/*
 * The job form: its controls, its rules, and the conversion to and from the API's shapes. Its
 * limits are the API's (core/api/limits.ts), which the API checks again.
 */

export interface JobFormValue {
  customerId: number | null;
  title: string;
  description: string;
  windowStart: Date | null;
  windowEnd: Date | null;
  priority: JobPriority;
  /** Where the work is: the customer's address, or one for this job only. */
  siteAddress: string;
}

/** What the form needs besides its controls to say where the work is. */
export interface SiteChoice {
  /** The chosen customer's address: the job is at it while its own address is the same. */
  customerAddress: string;
  /** For an address of the job's own: looked up, or at the point set on the map. */
  locatedBy: LocatedBy;
  point: Point | null;
}

export type JobForm = FormGroup<{
  customerId: FormControl<number | null>;
  title: FormControl<string>;
  description: FormControl<string>;
  windowStart: FormControl<Date | null>;
  windowEnd: FormControl<Date | null>;
  priority: FormControl<JobPriority>;
  siteAddress: FormControl<string>;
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
      siteAddress: fb.control('', [
        Validators.required,
        Validators.maxLength(JOB_LIMITS.siteAddress),
        notBlank,
      ]),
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
    siteAddress: job.site.address,
  };
}

/** Whether the work is at the customer's address: the job's address is theirs, as written. */
export const atCustomerAddress = (siteAddress: string, customerAddress: string): boolean =>
  siteAddress.trim() === customerAddress.trim();

/** The new job to send. Only for a valid form, and a point when the site is set on the map. */
export function toJobCreate(value: JobFormValue, site: SiteChoice): JobCreate {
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
    ...siteFields(value.siteAddress, site),
  };
}

/** None at the customer's address; the job's own address otherwise, with its point if set. */
function siteFields(
  siteAddress: string,
  site: SiteChoice,
): Pick<JobCreate, 'siteAddress' | 'siteLat' | 'siteLng'> {
  if (atCustomerAddress(siteAddress, site.customerAddress)) return {};
  const address = siteAddress.trim();
  if (site.locatedBy !== 'map') return { siteAddress: address };
  if (site.point === null) throw new Error('A site set on the map needs its point');
  return { siteAddress: address, siteLat: site.point.lat, siteLng: site.point.lng };
}

/** The changed fields of the job, with expectedUpdatedAt; null when nothing changed. */
export function toJobUpdate(
  value: JobFormValue,
  site: SiteChoice,
  original: JobSummary,
): JobUpdate | null {
  const next = toJobCreate(value, site);
  const changes: JobUpdate = {};
  if (next.customerId !== original.customer.id) changes.customerId = next.customerId;
  if (next.title !== original.title) changes.title = next.title;
  if ((next.description ?? null) !== original.description) changes.description = next.description;
  if (!sameInstant(next.windowStart, original.windowStart)) changes.windowStart = next.windowStart;
  if (!sameInstant(next.windowEnd, original.windowEnd)) changes.windowEnd = next.windowEnd;
  if (next.priority !== original.priority) changes.priority = next.priority;
  Object.assign(changes, siteChanges(next, site.locatedBy, original.site));
  return Object.keys(changes).length === 0
    ? null
    : { ...changes, expectedUpdatedAt: original.updatedAt };
}

/**
 * The site fields to send: null to go back to the customer's address; the address (with its
 * point when set on the map) when it, the way it is placed, or the point changed.
 */
function siteChanges(next: JobCreate, locatedBy: LocatedBy, before: JobSummary['site']): JobUpdate {
  if (next.siteAddress === undefined || next.siteAddress === null) {
    return before.atCustomerAddress ? {} : { siteAddress: null };
  }
  const moved =
    before.atCustomerAddress ||
    next.siteAddress !== before.address ||
    locatedBy !== before.locatedBy ||
    (next.siteLat !== undefined && (next.siteLat !== before.lat || next.siteLng !== before.lng));
  if (!moved) return {};
  const { siteAddress, siteLat, siteLng } = next;
  return siteLat === undefined ? { siteAddress } : { siteAddress, siteLat, siteLng };
}

const sameInstant = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();
