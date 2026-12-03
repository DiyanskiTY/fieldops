import type { Knex } from 'knex';
import type { JobEventKind, JobEventRow, JobPriority, JobRow, JobStatus } from '../../db/types.js';
import { insertedId, isDuplicateKeyError } from '../../lib/db-errors.js';
import { conflict, forbidden, HttpError, notFound, validationError } from '../../lib/http-error.js';
import type { Logger } from '../../logger.js';
import type { AuthUser } from '../auth/require-auth.js';
import { activeUsers } from '../auth/users.js';
import {
  allowedActions,
  decide,
  type Actor,
  type Command,
  type Decision,
  type JobCapability,
} from '../workflow/workflow.js';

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
    address: string;
    lat: number;
    lng: number;
  };
  technician: { id: number; name: string } | null;
  createdAt: string;
  /** Send back as expectedUpdatedAt to make a change only if nobody changed the job since. */
  updatedAt: string;
  /** What the signed-in user can do with the job now (the workflow's answer). */
  allowedActions: JobCapability[];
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

export interface JobDetailDto extends JobSummaryDto {
  events: JobEventDto[];
}

export interface JobFilter {
  status?: JobStatus[];
  technicianId?: number;
  /** Jobs whose time window overlaps [from, to). */
  from?: Date;
  to?: Date;
}

export interface JobInput {
  customerId: number;
  title: string;
  description?: string | null;
  windowStart: Date;
  windowEnd: Date;
  priority?: JobPriority;
}

export interface UpdateOptions {
  /** The updatedAt the client last saw; a newer one on the server means 409 STALE_JOB. */
  expectedUpdatedAt?: Date;
}

export interface ActOptions extends UpdateOptions {
  /** The client's id for this change: sending it again returns the job without applying it twice. */
  opId?: string;
  /** Kept in the job's history with the change, e.g. why a job was cancelled. */
  note?: string | null;
}

/** Told about a change after it is committed (live dashboards, push notifications). */
export interface JobChange {
  /** The job as a dispatcher sees it; use viewAs() for another user. */
  job: JobSummaryDto;
  kind: JobEventKind | 'edit';
  /** The technician the job had before the change (differs from job.technician on a reassignment). */
  previousTechnicianId: number | null;
}
/** May be async; a failure is logged and never fails the change, which is already committed. */
export type JobChangeListener = (change: JobChange) => void | Promise<void>;

export interface Jobs {
  /** Technicians only ever see the jobs assigned to them. 400 when more than MAX_LIST_SIZE match. */
  list(filter: JobFilter, actor: AuthUser): Promise<JobSummaryDto[]>;
  /** 404 for a job the actor may not see. */
  get(id: number, actor: AuthUser): Promise<JobDetailDto>;
  /** Dispatchers only. */
  create(input: JobInput, actor: AuthUser): Promise<JobDetailDto>;
  /** Dispatchers only, while the job is open. */
  update(
    id: number,
    input: Partial<JobInput>,
    actor: AuthUser,
    options?: UpdateOptions,
  ): Promise<JobDetailDto>;
  /** Applies one workflow command atomically and records it in the job's history. */
  act(id: number, command: Command, actor: AuthUser, options?: ActOptions): Promise<JobDetailDto>;
}

export interface JobsDeps {
  db: Knex;
  logger: Logger;
  listeners?: readonly JobChangeListener[];
}

/** Most jobs one list returns; more matches ask the client for a narrower window. */
export const MAX_LIST_SIZE = 1000;

interface SummaryRow extends JobRow {
  customer_name: string;
  customer_phone: string | null;
  customer_address: string;
  customer_lat: number;
  customer_lng: number;
  technician_name: string | null;
}

interface EventRow extends JobEventRow {
  user_name: string;
  technician_name: string | null;
}

const DISPATCHER_VIEW: Actor = { id: 0, role: 'dispatcher' };

/** The same job as another user sees it: only allowedActions depends on the viewer. */
export function viewAs<T extends JobSummaryDto>(job: T, viewer: Actor): T {
  const state = { status: job.status, technicianId: job.technician?.id ?? null };
  return { ...job, allowedActions: allowedActions(state, viewer) };
}

/** A user joined by a nullable foreign key: both columns are set, or neither. */
function person(id: number | null, name: string | null): { id: number; name: string } | null {
  return id === null || name === null ? null : { id, name };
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
      lat: row.customer_lat,
      lng: row.customer_lng,
    },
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
      't.name as technician_name',
    );
  if (actor.role === 'technician') query.where('j.technician_id', actor.id);
  return query;
}

/**
 * updated_at strictly increases with every change, even two in the same millisecond, so a
 * client's expectedUpdatedAt always tells whether the job changed since it loaded it.
 */
const touch = (db: Knex) => db.raw('GREATEST(NOW(3), updated_at + INTERVAL 1000 MICROSECOND)');

function checkNotStale(row: JobRow, expectedUpdatedAt: Date | undefined): void {
  if (expectedUpdatedAt !== undefined && row.updated_at.getTime() !== expectedUpdatedAt.getTime()) {
    throw new HttpError(
      409,
      'STALE_JOB',
      'The job was changed by someone else; reload it and try again',
    );
  }
}

function checkWindow(start: Date, end: Date): void {
  if (end <= start) {
    throw validationError([{ field: 'windowEnd', message: 'must be after windowStart' }]);
  }
}

function refuse(decision: Extract<Decision, { ok: false }>, jobId: number): HttpError {
  switch (decision.reason) {
    case 'role':
      return forbidden(decision.message);
    case 'not_assignee':
      return notFound(`Job ${jobId} does not exist`);
    case 'status':
      return new HttpError(409, 'INVALID_TRANSITION', decision.message);
  }
}

function requireDispatcher(actor: Actor): void {
  if (actor.role !== 'dispatcher') throw forbidden('Only a dispatcher can create or edit jobs');
}

export function createJobs({ db, logger, listeners = [] }: JobsDeps): Jobs {
  async function lockJob(trx: Knex.Transaction, id: number, actor: Actor): Promise<JobRow> {
    const row = await trx<JobRow>('jobs').where({ id }).forUpdate().first();
    if (!row || (actor.role === 'technician' && row.technician_id !== actor.id)) {
      throw notFound(`Job ${id} does not exist`);
    }
    return row;
  }

  async function assertCustomer(trx: Knex.Transaction, customerId: number): Promise<void> {
    if (!(await trx('customers').where({ id: customerId }).first('id'))) {
      throw validationError([{ field: 'customerId', message: 'does not exist' }]);
    }
  }

  async function assertTechnician(trx: Knex.Transaction, technicianId: number): Promise<void> {
    if (!(await activeUsers(trx).where({ id: technicianId, role: 'technician' }).first('id'))) {
      throw validationError([{ field: 'technicianId', message: 'must be an active technician' }]);
    }
  }

  /**
   * Whether this exact change was already made under the opId (a retry): true when it was,
   * 409 when the opId belongs to a different change. Runs after the job's row lock is held,
   * so a concurrent first request with the same opId has committed by then.
   */
  async function alreadyApplied(
    trx: Knex,
    opId: string | undefined,
    jobId: number,
    command: Command,
    actor: Actor,
  ): Promise<boolean> {
    if (opId === undefined) return false;
    const event = await trx<JobEventRow>('job_events').where({ client_op_id: opId }).first();
    if (!event) return false;
    const sameChange =
      event.job_id === jobId &&
      event.user_id === actor.id &&
      event.kind === command.action &&
      (command.action !== 'assign' || event.technician_id === command.technicianId);
    if (!sameChange) throw conflict('This opId was already used for another change');
    return true;
  }

  async function get(id: number, actor: Actor): Promise<JobDetailDto> {
    const row = await visibleJobs(db, actor).where('j.id', id).first();
    if (!row) throw notFound(`Job ${id} does not exist`);
    const events = await db('job_events as e')
      .join('users as u', 'u.id', 'e.user_id')
      .leftJoin('users as t', 't.id', 'e.technician_id')
      .where('e.job_id', id)
      .orderBy('e.id')
      .select<EventRow[]>('e.*', 'u.name as user_name', 't.name as technician_name');
    return { ...toSummary(row, actor), events: events.map(toEventDto) };
  }

  /** Reads the committed job back and tells the listeners; a failing listener is only logged. */
  async function afterChange(
    id: number,
    actor: Actor,
    kind: JobChange['kind'],
    previousTechnicianId: number | null,
  ): Promise<JobDetailDto> {
    const job = await get(id, actor);
    const { events: _events, ...summary } = job;
    const change: JobChange = { job: viewAs(summary, DISPATCHER_VIEW), kind, previousTechnicianId };
    for (const listener of listeners) {
      Promise.resolve()
        .then(() => listener(change))
        .catch((error: unknown) => {
          logger.error({ err: error, jobId: id, kind }, 'A job change listener failed');
        });
    }
    return job;
  }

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

    get,

    async create(input, actor) {
      requireDispatcher(actor);
      checkWindow(input.windowStart, input.windowEnd);
      const id = await db.transaction(async (trx) => {
        await assertCustomer(trx, input.customerId);
        const jobId = insertedId(
          await trx('jobs').insert({
            customer_id: input.customerId,
            title: input.title,
            description: input.description ?? null,
            window_start: input.windowStart,
            window_end: input.windowEnd,
            priority: input.priority ?? 'normal',
            status: 'new',
            created_by: actor.id,
          }),
        );
        await trx('job_events').insert({
          job_id: jobId,
          kind: 'create',
          to_status: 'new',
          user_id: actor.id,
        });
        return jobId;
      });
      return afterChange(id, actor, 'create', null);
    },

    async update(id, input, actor, options = {}) {
      requireDispatcher(actor);
      const previousTechnicianId = await db.transaction(async (trx) => {
        const row = await lockJob(trx, id, actor);
        checkNotStale(row, options.expectedUpdatedAt);
        const state = { status: row.status, technicianId: row.technician_id };
        if (!allowedActions(state, actor).includes('edit')) {
          throw new HttpError(
            409,
            'INVALID_TRANSITION',
            `A job that is ${row.status} cannot be edited`,
          );
        }
        if (input.customerId !== undefined) await assertCustomer(trx, input.customerId);
        checkWindow(input.windowStart ?? row.window_start, input.windowEnd ?? row.window_end);

        await trx('jobs')
          .where({ id })
          .update({
            customer_id: input.customerId,
            title: input.title,
            description: input.description,
            window_start: input.windowStart,
            window_end: input.windowEnd,
            priority: input.priority,
            updated_at: touch(trx),
          });
        return row.technician_id;
      });
      return afterChange(id, actor, 'edit', previousTechnicianId);
    },

    async act(id, command, actor, options = {}) {
      const { opId, expectedUpdatedAt, note } = options;
      let applied: { previousTechnicianId: number | null } | null;
      try {
        applied = await db.transaction(async (trx) => {
          // The lock comes first: a request with the same opId waits here for the first one.
          const row = await lockJob(trx, id, actor);
          if (await alreadyApplied(trx, opId, id, command, actor)) return null;
          checkNotStale(row, expectedUpdatedAt);
          const decision = decide(
            { status: row.status, technicianId: row.technician_id },
            command,
            actor,
          );
          if (!decision.ok) throw refuse(decision, id);
          if (command.action === 'assign') await assertTechnician(trx, command.technicianId);

          await trx('jobs')
            .where({ id })
            .update({
              status: decision.to,
              technician_id: decision.technicianId,
              updated_at: touch(trx),
            });
          await trx('job_events').insert({
            job_id: id,
            kind: command.action,
            from_status: row.status,
            to_status: decision.to,
            user_id: actor.id,
            technician_id: command.action === 'assign' ? command.technicianId : null,
            note: note ?? null,
            client_op_id: opId ?? null,
          });
          return { previousTechnicianId: row.technician_id };
        });
      } catch (error) {
        // The same opId on two different jobs at the same moment: the unique index stops one.
        if (isDuplicateKeyError(error))
          throw conflict('This opId was already used for another change');
        throw error;
      }
      // A replay: the first request made (and announced) the change.
      if (applied === null) return get(id, actor);
      return afterChange(id, actor, command.action, applied.previousTechnicianId);
    },
  };
}
