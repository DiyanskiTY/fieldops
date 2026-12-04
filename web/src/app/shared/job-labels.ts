import type { JobEvent, JobPriority, JobStatus } from '../core/api/models';

/*
 * How statuses, priorities and actions are named and coloured everywhere in the dashboard. The
 * words follow GLOSSARY.md: en_route is shown as "On the way".
 */

export const STATUS_LABELS: Record<JobStatus, string> = {
  new: 'New',
  assigned: 'Assigned',
  en_route: 'On the way',
  in_progress: 'In progress',
  done: 'Done',
  cancelled: 'Cancelled',
};

/**
 * The statuses the board and the map show, in the order a job moves through them. Cancelled
 * jobs are left off (the board shows them on request).
 */
export const BOARD_STATUSES: readonly JobStatus[] = [
  'new',
  'assigned',
  'en_route',
  'in_progress',
  'done',
];

/** PrimeNG Tag severities. */
export type Severity = 'secondary' | 'info' | 'warn' | 'success' | 'danger' | 'contrast';

export const STATUS_SEVERITY: Record<JobStatus, Severity> = {
  new: 'secondary',
  assigned: 'info',
  en_route: 'warn',
  in_progress: 'contrast',
  done: 'success',
  cancelled: 'danger',
};

/** Pin and marker colours on the map, one per status (Tailwind 600s: readable on the tiles). */
export const STATUS_COLORS: Record<JobStatus, string> = {
  new: '#475569',
  assigned: '#2563eb',
  en_route: '#d97706',
  in_progress: '#7c3aed',
  done: '#16a34a',
  cancelled: '#dc2626',
};

export const PRIORITY_LABELS: Record<JobPriority, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

export const PRIORITY_SEVERITY: Record<JobPriority, Severity> = {
  low: 'secondary',
  normal: 'info',
  high: 'warn',
  urgent: 'danger',
};

/** Higher first when jobs share a start time. */
export const PRIORITY_RANK: Record<JobPriority, number> = { urgent: 3, high: 2, normal: 1, low: 0 };

/** One line of a job's history, e.g. "Assigned to Georgi Ivanov". */
export function describeEvent(event: JobEvent): string {
  switch (event.kind) {
    case 'create':
      return 'Created';
    case 'assign':
      return event.fromStatus === 'assigned'
        ? `Reassigned to ${event.technician?.name ?? 'a technician'}`
        : `Assigned to ${event.technician?.name ?? 'a technician'}`;
    case 'unassign':
      return 'Unassigned';
    case 'start':
      return 'On the way';
    case 'arrive':
      return 'Arrived, work started';
    case 'complete':
      return 'Completed';
    case 'cancel':
      return 'Cancelled';
  }
}
