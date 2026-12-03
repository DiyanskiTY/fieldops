import { describe, expect, it } from 'vitest';
import { JOB_ACTIONS, JOB_STATUSES, type JobAction, type JobStatus } from '../../src/db/types.js';
import {
  allowedActions,
  decide,
  type Actor,
  type Command,
  type JobState,
} from '../../src/modules/workflow/workflow.js';

const DISPATCHER: Actor = { id: 1, role: 'dispatcher' };
const TECH: Actor = { id: 2, role: 'technician' };
const OTHER_TECH: Actor = { id: 3, role: 'technician' };

/** A job in the status, assigned to TECH whenever the status implies a technician. */
function job(status: JobStatus): JobState {
  return { status, technicianId: status === 'new' ? null : TECH.id };
}

function command(action: JobAction, technicianId = OTHER_TECH.id): Command {
  return action === 'assign' ? { action, technicianId } : { action };
}

/*
 * The whole workflow, written out by hand: for every status, what each action leads to
 * (or null when the action is not possible from that status) and who may do it. The
 * implementation's own table must agree with this one in every cell.
 */
const EXPECTED: Record<
  JobAction,
  { by: Actor['role']; from: Partial<Record<JobStatus, JobStatus>> }
> = {
  assign: { by: 'dispatcher', from: { new: 'assigned', assigned: 'assigned' } },
  unassign: { by: 'dispatcher', from: { assigned: 'new' } },
  cancel: {
    by: 'dispatcher',
    from: {
      new: 'cancelled',
      assigned: 'cancelled',
      en_route: 'cancelled',
      in_progress: 'cancelled',
    },
  },
  start: { by: 'technician', from: { assigned: 'en_route' } },
  arrive: { by: 'technician', from: { en_route: 'in_progress' } },
  complete: { by: 'technician', from: { in_progress: 'done' } },
};

describe('decide: every status x action x role', () => {
  for (const status of JOB_STATUSES) {
    for (const action of JOB_ACTIONS) {
      const { by, from } = EXPECTED[action];
      const to = from[status];
      const allowedActor = by === 'dispatcher' ? DISPATCHER : TECH;
      const otherRole = by === 'dispatcher' ? TECH : DISPATCHER;

      // A technician is never the assignee of an unassigned job.
      const refusal =
        by === 'technician' && job(status).technicianId === null ? 'not_assignee' : 'status';

      it(`${action} from ${status} by a ${by}: ${to ?? `refused (${refusal})`}`, () => {
        const decision = decide(job(status), command(action), allowedActor);
        if (to === undefined) {
          expect(decision).toMatchObject({ ok: false, reason: refusal });
        } else {
          expect(decision).toMatchObject({ ok: true, to });
        }
      });

      it(`${action} from ${status} by a ${otherRole.role}: refused (role)`, () => {
        expect(decide(job(status), command(action), otherRole)).toMatchObject({
          ok: false,
          reason: 'role',
        });
      });
    }
  }
});

describe('decide: technicians and their own jobs', () => {
  it.each(['start', 'arrive', 'complete'] as const)(
    "refuses %s on another technician's job",
    (action) => {
      const status = EXPECTED[action].from;
      const [from] = Object.keys(status) as JobStatus[];
      expect(decide(job(from!), { action }, OTHER_TECH)).toMatchObject({
        ok: false,
        reason: 'not_assignee',
      });
    },
  );
});

describe('decide: who the job belongs to afterwards', () => {
  it('assign gives the job to the named technician', () => {
    expect(decide(job('new'), { action: 'assign', technicianId: 7 }, DISPATCHER)).toEqual({
      ok: true,
      to: 'assigned',
      technicianId: 7,
    });
  });

  it('assign to someone else while assigned is a reassignment', () => {
    expect(decide(job('assigned'), { action: 'assign', technicianId: 7 }, DISPATCHER)).toEqual({
      ok: true,
      to: 'assigned',
      technicianId: 7,
    });
  });

  it('assign to the technician who already has the job is refused', () => {
    expect(
      decide(job('assigned'), { action: 'assign', technicianId: TECH.id }, DISPATCHER),
    ).toMatchObject({ ok: false, reason: 'status' });
  });

  it('unassign takes the job back from the technician', () => {
    expect(decide(job('assigned'), { action: 'unassign' }, DISPATCHER)).toEqual({
      ok: true,
      to: 'new',
      technicianId: null,
    });
  });

  it.each([
    ['cancel', 'en_route', DISPATCHER],
    ['start', 'assigned', TECH],
    ['arrive', 'en_route', TECH],
    ['complete', 'in_progress', TECH],
  ] as const)('%s keeps the technician', (action, status, actor) => {
    expect(decide(job(status), { action }, actor)).toMatchObject({
      ok: true,
      technicianId: TECH.id,
    });
  });

  it('every refusal explains itself', () => {
    const decision = decide(job('done'), { action: 'cancel' }, DISPATCHER);
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.message).toMatch(/done/);
  });
});

describe('allowedActions', () => {
  it.each([
    ['new', ['assign', 'cancel', 'edit']],
    ['assigned', ['assign', 'unassign', 'cancel', 'edit']],
    ['en_route', ['cancel', 'edit']],
    ['in_progress', ['cancel', 'edit']],
    ['done', []],
    ['cancelled', []],
  ] as const)('a dispatcher on a %s job: %j', (status, expected) => {
    expect(allowedActions(job(status), DISPATCHER)).toEqual(expected);
  });

  it.each([
    ['assigned', ['start']],
    ['en_route', ['arrive']],
    ['in_progress', ['complete']],
    ['done', []],
    ['cancelled', []],
  ] as const)('the assigned technician on a %s job: %j', (status, expected) => {
    expect(allowedActions(job(status), TECH)).toEqual(expected);
  });

  it("another technician can do nothing with someone else's job", () => {
    for (const status of JOB_STATUSES) {
      expect(allowedActions(job(status), OTHER_TECH)).toEqual([]);
    }
  });
});
