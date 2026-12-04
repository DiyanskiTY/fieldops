/*
 * Row types of the database tables, and the enums they share with the API. DATETIME
 * columns come back as Date (UTC, see knex.ts); DECIMAL columns as numbers.
 */

export const USER_ROLES = ['dispatcher', 'technician'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const JOB_STATUSES = [
  'new',
  'assigned',
  'en_route',
  'in_progress',
  'done',
  'cancelled',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type JobPriority = (typeof JOB_PRIORITIES)[number];

/** Status changes a user can ask for (see modules/workflow). */
export const JOB_ACTIONS = ['assign', 'unassign', 'start', 'arrive', 'complete', 'cancel'] as const;
export type JobAction = (typeof JOB_ACTIONS)[number];

/** What a job_events row records: the job's creation or one status change. */
export const JOB_EVENT_KINDS = ['create', ...JOB_ACTIONS] as const;
export type JobEventKind = (typeof JOB_EVENT_KINDS)[number];

export interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  active: 0 | 1;
  created_at: Date;
}

/** Where a point on the map came from: the address looked up, or a click on the map. */
export const LOCATED_BY = ['address', 'map'] as const;
export type LocatedBy = (typeof LOCATED_BY)[number];

export interface CustomerRow {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  address: string;
  lat: number;
  lng: number;
  located_by: LocatedBy;
  created_at: Date;
  updated_at: Date;
}

export interface JobRow {
  id: number;
  customer_id: number;
  technician_id: number | null;
  title: string;
  description: string | null;
  window_start: Date;
  window_end: Date;
  priority: JobPriority;
  status: JobStatus;
  /**
   * Where the work is when not at the customer's address: all four set, or all null (then the
   * job is at the customer's address, wherever that is now).
   */
  site_address: string | null;
  site_lat: number | null;
  site_lng: number | null;
  site_located_by: LocatedBy | null;
  created_by: number;
  created_at: Date;
  updated_at: Date;
}

export interface JobEventRow {
  id: number;
  job_id: number;
  kind: JobEventKind;
  from_status: JobStatus | null;
  to_status: JobStatus;
  user_id: number;
  /** Assign: the technician the job went to; null for every other kind. */
  technician_id: number | null;
  /** Free text kept with the change, e.g. why the job was cancelled. */
  note: string | null;
  /** The client's id for this change, so a retried request applies only once. */
  client_op_id: string | null;
  created_at: Date;
}

export interface JobPhotoRow {
  id: number;
  job_id: number;
  client_id: string;
  /** Relative to UPLOAD_DIR, e.g. photos/12/<uuid>.jpg */
  path: string;
  taken_at: Date;
  created_at: Date;
}

export interface JobReportRow {
  job_id: number;
  notes: string | null;
  signer_name: string;
  /** Relative to UPLOAD_DIR, e.g. signatures/12/<uuid>.png */
  signature_path: string;
  /** Null until the PDF is made. */
  pdf_path: string | null;
  completed_at: Date;
  emailed_at: Date | null;
  email_error: string | null;
}

export interface DeviceRow {
  fcm_token: string;
  user_id: number;
  updated_at: Date;
}
