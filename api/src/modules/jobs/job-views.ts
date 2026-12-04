import type { Knex } from 'knex';
import type {
  JobEventKind,
  JobEventRow,
  JobPhotoRow,
  JobPriority,
  JobReportRow,
  JobRow,
  JobStatus,
  LocatedBy,
} from '../../db/types.js';
import { notFound, validationError } from '../../lib/http-error.js';
import type { FileLinks } from '../files/file-links.js';
import { fileRefFromStoredPath } from '../files/file-store.js';
import { allowedActions, type Actor, type JobCapability } from '../workflow/workflow.js';

/*
 * Jobs as the API returns them, to the user who asks: technicians only ever see the jobs
 * assigned to them. The read side of the jobs module; jobs.ts makes the changes.
 */

export interface JobSummaryDto {
  id: number;
  title: string;
  description: string | null;
  status: JobStatus;
  priority: JobPriority;
  windowStart: string;
  windowEnd: string;
  customer: {
    id: number;
    name: string;
    phone: string | null;
    /** The customer's own address; the work is at site.address. */
    address: string;
  };
  /** Where the work is: the customer's address, or one the job has of its own. */
  site: JobSiteDto;
  technician: { id: number; name: string } | null;
  createdAt: string;
  /** Send back as expectedUpdatedAt to make a change only if nobody changed the job since. */
  updatedAt: string;
  /** What the signed-in user can do with the job now (the workflow's answer). */
  allowedActions: JobCapability[];
}

export interface JobSiteDto {
  address: string;
  lat: number;
  lng: number;
  /** "address": the address looked up on the map; "map": a point set on the map. */
  locatedBy: LocatedBy;
  /** True when the job is at the customer's address, and follows it when it changes. */
  atCustomerAddress: boolean;
}

export interface JobEventDto {
  id: number;
  kind: JobEventKind;
  fromStatus: JobStatus | null;
  toStatus: JobStatus;
  user: { id: number; name: string };
  technician: { id: number; name: string } | null;
  note: string | null;
  createdAt: string;
}

export interface JobPhotoDto {
  id: number;
  /** A signed link that works without a login token until it expires. */
  url: string;
  takenAt: string;
}

export interface JobReportDto {
  signerName: string;
  notes: string | null;
  completedAt: string;
  signatureUrl: string;
  /** Null until the PDF is made. */
  pdfUrl: string | null;
  emailedAt: string | null;
  /** Why the email to the customer was not sent, when it was not. */
  emailError: string | null;
}

export interface JobDetailDto extends JobSummaryDto {
  events: JobEventDto[];
  photos: JobPhotoDto[];
  report: JobReportDto | null;
}

export interface JobFilter {
  status?: JobStatus[];
  technicianId?: number;
  /** Jobs whose time window overlaps [from, to). */
  from?: Date;
  to?: Date;
}

/** Most jobs one list returns; more matches ask the client for a narrower window. */
export const MAX_LIST_SIZE = 1000;

interface SummaryRow extends JobRow {
  customer_name: string;
  customer_phone: string | null;
  customer_address: string;
  customer_lat: number;
  customer_lng: number;
  customer_located_by: LocatedBy;
  technician_name: string | null;
}

interface EventRow extends JobEventRow {
  user_name: string;
  technician_name: string | null;
}

/** The same job as another user sees it: only allowedActions depends on the viewer. */
export function viewAs<T extends JobSummaryDto>(job: T, viewer: Actor): T {
  const state = { status: job.status, technicianId: job.technician?.id ?? null };
  return { ...job, allowedActions: allowedActions(state, viewer) };
}

/** A user joined by a nullable foreign key: both columns are set, or neither. */
function person(id: number | null, name: string | null): { id: number; name: string } | null {
  return id === null || name === null ? null : { id, name };
}

/** The job's own address when it has one (all four columns are set together), else the customer's. */
function siteOf(row: SummaryRow): JobSiteDto {
  if (
    row.site_address !== null &&
    row.site_lat !== null &&
    row.site_lng !== null &&
    row.site_located_by !== null
  ) {
    return {
      address: row.site_address,
      lat: row.site_lat,
      lng: row.site_lng,
      locatedBy: row.site_located_by,
      atCustomerAddress: false,
    };
  }
  return {
    address: row.customer_address,
    lat: row.customer_lat,
    lng: row.customer_lng,
    locatedBy: row.customer_located_by,
    atCustomerAddress: true,
  };
}

function toSummary(row: SummaryRow, viewer: Actor): JobSummaryDto {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    windowStart: row.window_start.toISOString(),
    windowEnd: row.window_end.toISOString(),
    customer: {
      id: row.customer_id,
      name: row.customer_name,
      phone: row.customer_phone,
      address: row.customer_address,
    },
    site: siteOf(row),
    technician: person(row.technician_id, row.technician_name),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    allowedActions: allowedActions({ status: row.status, technicianId: row.technician_id }, viewer),
  };
}

function toEventDto(row: EventRow): JobEventDto {
  return {
    id: row.id,
    kind: row.kind,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    user: { id: row.user_id, name: row.user_name },
    technician: person(row.technician_id, row.technician_name),
    note: row.note,
    createdAt: row.created_at.toISOString(),
  };
}

export function toPhotoDto(row: JobPhotoRow, links: FileLinks): JobPhotoDto {
  return {
    id: row.id,
    url: links.urlFor(fileRefFromStoredPath(row.path)),
    takenAt: row.taken_at.toISOString(),
  };
}

function toReportDto(row: JobReportRow, links: FileLinks): JobReportDto {
  return {
    signerName: row.signer_name,
    notes: row.notes,
    completedAt: row.completed_at.toISOString(),
    signatureUrl: links.urlFor(fileRefFromStoredPath(row.signature_path)),
    pdfUrl: row.pdf_path === null ? null : links.urlFor(fileRefFromStoredPath(row.pdf_path)),
    emailedAt: row.emailed_at?.toISOString() ?? null,
    emailError: row.email_error,
  };
}

/** Jobs with their customer and technician, limited to what the actor may see. */
function visibleJobs(db: Knex, actor: Actor) {
  const query = db<SummaryRow>('jobs as j')
    .join('customers as c', 'c.id', 'j.customer_id')
    .leftJoin('users as t', 't.id', 'j.technician_id')
    .select<SummaryRow[]>(
      'j.*',
      'c.name as customer_name',
      'c.phone as customer_phone',
      'c.address as customer_address',
      'c.lat as customer_lat',
      'c.lng as customer_lng',
      'c.located_by as customer_located_by',
      't.name as technician_name',
    );
  if (actor.role === 'technician') query.where('j.technician_id', actor.id);
  return query;
}

export interface JobViews {
  /** 400 when more than MAX_LIST_SIZE jobs match. */
  list(filter: JobFilter, actor: Actor): Promise<JobSummaryDto[]>;
  /** 404 for a job the actor may not see. */
  get(id: number, actor: Actor): Promise<JobDetailDto>;
}

export function createJobViews({ db, links }: { db: Knex; links: FileLinks }): JobViews {
  return {
    async list(filter, actor) {
      const query = visibleJobs(db, actor)
        .orderBy([{ column: 'j.window_start' }, { column: 'j.id' }])
        .limit(MAX_LIST_SIZE + 1);
      if (filter.status) query.whereIn('j.status', filter.status);
      if (filter.technicianId !== undefined) query.where('j.technician_id', filter.technicianId);
      if (filter.from) query.where('j.window_end', '>', filter.from);
      if (filter.to) query.where('j.window_start', '<', filter.to);
      const rows = await query;
      if (rows.length > MAX_LIST_SIZE) {
        throw validationError([
          {
            field: 'from',
            message: `more than ${MAX_LIST_SIZE} jobs match; narrow the time window with from and to`,
          },
        ]);
      }
      return rows.map((row) => toSummary(row, actor));
    },

    async get(id, actor) {
      const row = await visibleJobs(db, actor).where('j.id', id).first();
      if (!row) throw notFound(`Job ${id} does not exist`);
      const [events, photos, report] = await Promise.all([
        db('job_events as e')
          .join('users as u', 'u.id', 'e.user_id')
          .leftJoin('users as t', 't.id', 'e.technician_id')
          .where('e.job_id', id)
          .orderBy('e.id')
          .select<EventRow[]>('e.*', 'u.name as user_name', 't.name as technician_name'),
        db<JobPhotoRow>('job_photos')
          .where({ job_id: id })
          .orderBy([{ column: 'taken_at' }, { column: 'id' }]),
        db<JobReportRow>('job_reports').where({ job_id: id }).first(),
      ]);
      return {
        ...toSummary(row, actor),
        events: events.map(toEventDto),
        photos: photos.map((photo) => toPhotoDto(photo, links)),
        report: report ? toReportDto(report, links) : null,
      };
    },
  };
}
