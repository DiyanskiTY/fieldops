import type { JobStatus, JobSummary, Technician } from '../../core/api/models';
import { STATUS_COLORS } from '../../shared/job-labels';

/*
 * What the map draws, as plain data: a pin per job and a marker per technician on shift. Pure,
 * so the rules are tested without Leaflet; map-page.ts turns these into Leaflet layers.
 */

/** A position older than this is drawn faded: the phone has stopped reporting for a while. */
export const STALE_AFTER_MS = 2 * 60_000;
/** A position older than this is not drawn at all, as the API stops returning it (ADR 4). */
export const HIDDEN_AFTER_MS = 10 * 60_000;

export interface JobPin {
  id: number;
  lat: number;
  lng: number;
  status: JobStatus;
  color: string;
  /** Tooltip text: "Boiler annual service · Hotel Vereya". */
  label: string;
}

export interface TechnicianMarker {
  id: number;
  lat: number;
  lng: number;
  /** "GI" for Georgi Ivanov, drawn in the marker. */
  initials: string;
  name: string;
  /** True once the position is older than STALE_AFTER_MS. */
  stale: boolean;
  /** Whole minutes since the position was reported. */
  minutesAgo: number;
}

export function jobPin(job: JobSummary): JobPin {
  return {
    id: job.id,
    lat: job.customer.lat,
    lng: job.customer.lng,
    status: job.status,
    color: STATUS_COLORS[job.status],
    label: `${job.title} · ${job.customer.name}`,
  };
}

/** Null for a technician off shift, without a position, or with one over 10 minutes old. */
export function technicianMarker(technician: Technician, now: Date): TechnicianMarker | null {
  const { position } = technician;
  if (!technician.onShift || position === null) return null;
  const ageMs = Math.max(0, now.getTime() - new Date(position.at).getTime());
  if (ageMs > HIDDEN_AFTER_MS) return null;
  return {
    id: technician.id,
    lat: position.lat,
    lng: position.lng,
    initials: initials(technician.name),
    name: technician.name,
    stale: ageMs > STALE_AFTER_MS,
    minutesAgo: Math.floor(ageMs / 60_000),
  };
}

/** The first letters of the first and the last name. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}
