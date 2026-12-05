import type { JobChange, JobField } from '../jobs/jobs.js';

/*
 * Who hears about a job change on their phone, and what the notification says. Pure: it is
 * delivered by push (push-delivery.ts) and, to an app that is open, over Socket.IO
 * (socket-hub.ts). Technicians are told about jobs they get, lose, or that change under them;
 * nobody is told about their own actions.
 */

/** What the app does when the notification is tapped (data.type). */
export const PUSH_TYPES = ['job.assigned', 'job.removed', 'job.cancelled', 'job.changed'] as const;
export type PushType = (typeof PUSH_TYPES)[number];

export interface PushMessage {
  userId: number;
  title: string;
  body: string;
  /** FCM data payload: strings only. The app opens the job with jobId. */
  data: { type: PushType; jobId: string };
}

/** "Hotel Vereya Garden · 3 Dec, 09:00–11:00" */
function whereAndWhen(job: JobChange['job'], timeZone: string): string {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' });
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const start = new Date(job.windowStart);
  const end = new Date(job.windowEnd);
  return `${job.customer.name} · ${day.format(start)}, ${time.format(start)}–${time.format(end)}`;
}

/** An edit's fields as the technician hears of them, in this order. */
const EDIT_WORDS: readonly [string, readonly JobField[]][] = [
  ['time', ['windowStart', 'windowEnd']],
  ['address', ['siteAddress', 'siteLat', 'siteLng']],
  ['customer', ['customerId']],
  ['details', ['title', 'description']],
  ['priority', ['priority']],
];

/** "Time and address changed"; null when the edit changed nothing. */
function whatChanged(edited: readonly JobField[]): string | null {
  const words = EDIT_WORDS.filter(([, fields]) => fields.some((field) => edited.includes(field)));
  if (words.length === 0) return null;
  const list = new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(
    words.map(([word]) => word),
  );
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} changed`;
}

export function pushesFor(
  { job, kind, previousTechnicianId, edited }: JobChange,
  timeZone: string,
): PushMessage[] {
  const message = (
    userId: number,
    type: PushType,
    headline: string,
    lead?: string,
  ): PushMessage => {
    const where = whereAndWhen(job, timeZone);
    return {
      userId,
      title: `${headline}: ${job.title}`,
      body: lead === undefined ? where : `${lead} · ${where}`,
      data: { type, jobId: String(job.id) },
    };
  };
  const technicianId = job.technician?.id ?? null;

  switch (kind) {
    case 'assign': {
      const messages =
        technicianId === null ? [] : [message(technicianId, 'job.assigned', 'New job')];
      if (previousTechnicianId !== null && previousTechnicianId !== technicianId) {
        messages.push(message(previousTechnicianId, 'job.removed', 'Job reassigned'));
      }
      return messages;
    }
    case 'unassign':
      return previousTechnicianId === null
        ? []
        : [message(previousTechnicianId, 'job.removed', 'Job taken back')];
    case 'cancel':
      return technicianId === null ? [] : [message(technicianId, 'job.cancelled', 'Job cancelled')];
    case 'edit': {
      const changes = whatChanged(edited);
      return technicianId === null || changes === null
        ? []
        : [message(technicianId, 'job.changed', 'Job changed', changes)];
    }
    case 'create':
    case 'start':
    case 'arrive':
    case 'complete':
      // Nobody is told about a job being created, or about their own progress on it.
      return [];
  }
}
