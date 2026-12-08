import type { Knex } from 'knex';
import type { JobEventKind, JobEventRow, JobPriority, JobRow } from '../../db/types.js';
import { insertedId, isDuplicateKeyError } from '../../lib/db-errors.js';
import { conflict, forbidden, HttpError, notFound, validationError } from '../../lib/http-error.js';
import type { Logger } from '../../logger.js';
import type { AuthUser } from '../auth/require-auth.js';
import { activeUsers } from '../auth/users.js';
import type { Geocoder } from '../customers/geocoder.js';
import { placeAddress, type AddressFields } from '../customers/place-address.js';
import { newFileRef, storedPath, type FileRef, type FileStore } from '../files/file-store.js';
import {
  allowedActions,
  decide,
  type Actor,
  type Command,
  type Decision,
} from '../workflow/workflow.js';
import { viewAs, type JobDetailDto, type JobSummaryDto, type JobViews } from './job-views.js';

export type {
  JobDetailDto,
  JobEventDto,
  JobFilter,
  JobPhotoDto,
  JobReportDto,
  JobSummaryDto,
} from './job-views.js';
export { createJobViews, MAX_LIST_SIZE, viewAs } from './job-views.js';

/*
 * Changes to jobs: create, edit, and the status changes of the workflow, each in one
 * transaction with the job's row locked, recorded in the job's history and announced to the
 * listeners once committed. The read side is in job-views.ts.
 */

export interface JobInput {
  customerId: number;
  title: string;
  description?: string | null;
  windowStart: Date;
  windowEnd: Date;
  priority?: JobPriority;
  /** Where the work is when not at the customer's address; null for the customer's address. */
  siteAddress?: string | null;
  /** A point set on the map for siteAddress; without it siteAddress is looked up. */
  siteLat?: number;
  siteLng?: number;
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

/** What the customer signed when the job was done. */
export interface Completion {
  signerName: string;
  notes: string | null;
  /** The signature as a PNG, already checked and re-encoded. */
  signature: Buffer;
}

/** What an edit can change, as a technician hears of it, in this order. */
export const JOB_ASPECTS = ['time', 'address', 'customer', 'details', 'priority'] as const;
export type JobAspect = (typeof JOB_ASPECTS)[number];

/** A status change, the creation, or an edit with what it changed (empty: it changed nothing). */
export type ChangeKind = { kind: JobEventKind } | { kind: 'edit'; edited: readonly JobAspect[] };

/** Told about a change after it is committed (live dashboards, push notifications). */
export type JobChange = ChangeKind & {
  /** The job as a dispatcher sees it; use viewAs() for another user. */
  job: JobSummaryDto;
  /** The technician the job had before the change (differs from job.technician on a reassignment). */
  previousTechnicianId: number | null;
};
/** May be async; a failure is logged and never fails the change, which is already committed. */
export type JobChangeListener = (change: JobChange) => void | Promise<void>;

export interface Jobs extends JobViews {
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
  /** The complete command, with the customer's signature stored in the same transaction. */
  complete(
    id: number,
    completion: Completion,
    actor: AuthUser,
    options?: ActOptions,
  ): Promise<JobDetailDto>;
}

export interface JobsDeps {
  db: Knex;
  logger: Logger;
  views: JobViews;
  files: FileStore;
  /** Looks up a job's own address. */
  geocoder: Geocoder;
  listeners?: readonly JobChangeListener[];
}

const DISPATCHER_VIEW: Actor = { id: 0, role: 'dispatcher' };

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

const SITE_FIELDS: AddressFields = { address: 'siteAddress', point: 'siteLat and siteLng' };

type SiteColumns = Pick<JobRow, 'site_address' | 'site_lat' | 'site_lng' | 'site_located_by'>;

/** At the customer's address. */
const NO_SITE: SiteColumns = {
  site_address: null,
  site_lat: null,
  site_lng: null,
  site_located_by: null,
};

/**
 * What an edit gives another value, as the technician hears of it. A job that follows its
 * customer's address moves with a new customer.
 */
function editedAspects(
  row: JobRow,
  input: Partial<JobInput>,
  site: Partial<SiteColumns>,
): JobAspect[] {
  const changed = (value: unknown, current: unknown) => value !== undefined && value !== current;
  const moved = (value: Date | undefined, current: Date) =>
    value !== undefined && value.getTime() !== current.getTime();
  const newCustomer = changed(input.customerId, row.customer_id);
  const followsCustomer =
    (site.site_address === undefined ? row.site_address : site.site_address) === null;
  const changes: Record<JobAspect, boolean> = {
    time: moved(input.windowStart, row.window_start) || moved(input.windowEnd, row.window_end),
    address:
      (['site_address', 'site_lat', 'site_lng'] as const).some((column) =>
        changed(site[column], row[column]),
      ) ||
      (newCustomer && followsCustomer),
    customer: newCustomer,
    details: changed(input.title, row.title) || changed(input.description, row.description),
    priority: changed(input.priority, row.priority),
  };
  return JOB_ASPECTS.filter((aspect) => changes[aspect]);
}

/** Lets a status change write more rows in its transaction (the report of a completion). */
type AlsoInTransaction = (trx: Knex.Transaction, job: JobRow) => Promise<void>;

export function createJobs({ db, logger, views, files, geocoder, listeners = [] }: JobsDeps): Jobs {
  /** The site columns for an address of the job's own: the point as sent, or the address looked up. */
  async function placeSite(input: Partial<JobInput>, address: string): Promise<SiteColumns> {
    const placed = await placeAddress(
      geocoder,
      address,
      { lat: input.siteLat, lng: input.siteLng },
      SITE_FIELDS,
    );
    return {
      site_address: address,
      site_lat: placed.lat,
      site_lng: placed.lng,
      site_located_by: placed.locatedBy,
    };
  }

  /**
   * The site columns an edit changes, if any. Like a customer's address: a new point, a changed
   * address, or the address sent without a point for a site set on the map (look it up
   * instead) is placed again; an unchanged address that was looked up stays where it is.
   * Read before the job's row is locked, as a lookup can take a second or more.
   */
  async function siteChange(id: number, input: Partial<JobInput>): Promise<Partial<SiteColumns>> {
    if (input.siteAddress === undefined) return {};
    if (input.siteAddress === null) return NO_SITE;
    if (input.siteLat === undefined) {
      const current = await db<JobRow>('jobs')
        .where({ id })
        .first('site_address', 'site_located_by');
      if (current?.site_address === input.siteAddress && current.site_located_by === 'address') {
        return {};
      }
    }
    return placeSite(input, input.siteAddress);
  }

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

  /** Reads the committed job back and tells the listeners; a failing listener is only logged. */
  async function afterChange(
    id: number,
    actor: Actor,
    what: ChangeKind,
    previousTechnicianId: number | null,
  ): Promise<JobDetailDto> {
    const job = await views.get(id, actor);
    const { events: _events, photos: _photos, report: _report, ...summary } = job;
    const change: JobChange = {
      ...what,
      job: viewAs(summary, DISPATCHER_VIEW),
      previousTechnicianId,
    };
    for (const listener of listeners) {
      Promise.resolve()
        .then(() => listener(change))
        .catch((error: unknown) => {
          logger.error({ err: error, jobId: id, kind: what.kind }, 'A job change listener failed');
        });
    }
    return job;
  }

  async function apply(
    id: number,
    command: Command,
    actor: Actor,
    { opId, expectedUpdatedAt, note }: ActOptions,
    alsoInTransaction?: AlsoInTransaction,
  ): Promise<JobDetailDto> {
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
        await alsoInTransaction?.(trx, row);
        return { previousTechnicianId: row.technician_id };
      });
    } catch (error) {
      // The same opId on two different jobs at the same moment: the unique index stops one.
      if (isDuplicateKeyError(error))
        throw conflict('This opId was already used for another change');
      throw error;
    }
    // A replay: the first request made (and announced) the change.
    if (applied === null) return views.get(id, actor);
    return afterChange(id, actor, { kind: command.action }, applied.previousTechnicianId);
  }

  return {
    ...views,

    async create(input, actor) {
      requireDispatcher(actor);
      checkWindow(input.windowStart, input.windowEnd);
      const site = input.siteAddress ? await placeSite(input, input.siteAddress) : NO_SITE;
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
            ...site,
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
      return afterChange(id, actor, { kind: 'create' }, null);
    },

    async update(id, input, actor, options = {}) {
      requireDispatcher(actor);
      const site = await siteChange(id, input);
      const { previousTechnicianId, edited } = await db.transaction(async (trx) => {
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
            ...site,
            updated_at: touch(trx),
          });
        return { previousTechnicianId: row.technician_id, edited: editedAspects(row, input, site) };
      });
      return afterChange(id, actor, { kind: 'edit', edited }, previousTechnicianId);
    },

    act: (id, command, actor, options = {}) => apply(id, command, actor, options),

    async complete(id, { signerName, notes, signature }, actor, options = {}) {
      // Written only once the change is known to apply, and removed again if it then fails.
      let written: FileRef | null = null;
      try {
        return await apply(id, { action: 'complete' }, actor, options, async (trx) => {
          const file = newFileRef('signatures', id, 'png');
          await files.save(file, signature);
          written = file;
          await trx('job_reports').insert({
            job_id: id,
            notes,
            signer_name: signerName,
            signature_path: storedPath(file),
            completed_at: new Date(),
          });
        });
      } catch (error) {
        if (written) await files.remove(written);
        throw error;
      }
    },
  };
}
