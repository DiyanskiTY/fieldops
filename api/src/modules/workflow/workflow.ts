import { JOB_ACTIONS, type JobAction, type JobStatus, type UserRole } from '../../db/types.js';

/*
 * The job workflow: which user may move a job from which status to which. Pure, no I/O.
 * This module is the only place the rules live; the API applies them (modules/jobs), the
 * dashboard shows the actions the API lists, and the Android app checks its copy against
 * the exported workflow.json.
 */

export interface Actor {
  id: number;
  role: UserRole;
}

/** The parts of a job the rules look at. */
export interface JobState {
  status: JobStatus;
  technicianId: number | null;
}

export type Command =
  { action: 'assign'; technicianId: number } | { action: Exclude<JobAction, 'assign'> };

/** Why a command is refused: the wrong role, someone else's job, or the job's status. */
export type DenialReason = 'role' | 'not_assignee' | 'status';

export type Decision =
  | { ok: true; to: JobStatus; technicianId: number | null }
  | { ok: false; reason: DenialReason; message: string };

/** Things a user can do with a job besides status changes. */
export type JobCapability = JobAction | 'edit';

export interface Transition {
  from: readonly JobStatus[];
  to: JobStatus;
  by: UserRole;
}

/** The whole workflow. Technicians may only act on the jobs assigned to them. */
export const TRANSITIONS: Readonly<Record<JobAction, Transition>> = {
  assign: { from: ['new', 'assigned'], to: 'assigned', by: 'dispatcher' },
  unassign: { from: ['assigned'], to: 'new', by: 'dispatcher' },
  cancel: {
    from: ['new', 'assigned', 'en_route', 'in_progress'],
    to: 'cancelled',
    by: 'dispatcher',
  },
  start: { from: ['assigned'], to: 'en_route', by: 'technician' },
  arrive: { from: ['en_route'], to: 'in_progress', by: 'technician' },
  complete: { from: ['in_progress'], to: 'done', by: 'technician' },
};

/** A dispatcher can change a job's details until it is done or cancelled. */
export const EDITABLE_STATUSES: readonly JobStatus[] = [
  'new',
  'assigned',
  'en_route',
  'in_progress',
];

const deny = (reason: DenialReason, message: string): Decision => ({ ok: false, reason, message });

export function decide(job: JobState, command: Command, actor: Actor): Decision {
  const { action } = command;
  const transition = TRANSITIONS[action];
  if (actor.role !== transition.by) {
    return deny('role', `Only a ${transition.by} can ${action} a job`);
  }
  if (actor.role === 'technician' && job.technicianId !== actor.id) {
    return deny('not_assignee', 'This job is not assigned to you');
  }
  if (!transition.from.includes(job.status)) {
    return deny('status', `A job that is ${job.status} cannot be ${action}ed`);
  }
  switch (command.action) {
    case 'assign':
      if (command.technicianId === job.technicianId) {
        return deny('status', 'The job is already assigned to this technician');
      }
      return { ok: true, to: transition.to, technicianId: command.technicianId };
    case 'unassign':
      return { ok: true, to: transition.to, technicianId: null };
    default:
      return { ok: true, to: transition.to, technicianId: job.technicianId };
  }
}

/** What the actor can do with the job now, in a stable order (status changes, then edit). */
export function allowedActions(job: JobState, actor: Actor): JobCapability[] {
  const actions: JobCapability[] = JOB_ACTIONS.filter((action) => {
    // An assign is checked without a target; any other technician would be accepted.
    const command: Command = action === 'assign' ? { action, technicianId: -1 } : { action };
    return decide(job, command, actor).ok;
  });
  if (actor.role === 'dispatcher' && EDITABLE_STATUSES.includes(job.status)) actions.push('edit');
  return actions;
}
