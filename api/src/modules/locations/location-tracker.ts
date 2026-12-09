/*
 * Where the technicians are: in memory only, and only while their shift is on (ADR 4).
 * Nothing about location reaches the database; a technician's last position is forgotten
 * when their shift ends, and hidden once it is older than staleAfterMs.
 */

export interface Position {
  lat: number;
  lng: number;
  /** Accuracy radius in metres, as the phone reports it. */
  accuracy: number | null;
  /** When the API received it (the server's clock, not the phone's). */
  at: Date;
}

export interface TechnicianLocation {
  technicianId: number;
  onShift: boolean;
  /** Null off shift, before the first report, and once the last one is stale. */
  position: Position | null;
}

export class NotOnShiftError extends Error {
  override readonly name = 'NotOnShiftError';

  constructor() {
    super('Start your shift before sharing your location');
  }
}

export interface LocationTracker {
  startShift(technicianId: number): void;
  /** Ends the shift and forgets the position. */
  stopShift(technicianId: number): void;
  /** Records the technician's position. Throws NotOnShiftError off shift. */
  report(
    technicianId: number,
    reading: { lat: number; lng: number; accuracy?: number | null },
  ): Position;
  get(technicianId: number): TechnicianLocation;
  /** Every technician on shift, by id. */
  snapshot(): TechnicianLocation[];
}

export interface LocationTrackerOptions {
  now?: () => Date;
  /** A position older than this is not shown (default 10 minutes). */
  staleAfterMs?: number;
}

export function createLocationTracker({
  now = () => new Date(),
  staleAfterMs = 10 * 60_000,
}: LocationTrackerOptions = {}): LocationTracker {
  /** Technicians on shift, with their last position (null before the first report). */
  const onShift = new Map<number, Position | null>();

  function get(technicianId: number): TechnicianLocation {
    if (!onShift.has(technicianId)) return { technicianId, onShift: false, position: null };
    const position = onShift.get(technicianId) ?? null;
    const fresh = position !== null && now().getTime() - position.at.getTime() <= staleAfterMs;
    return { technicianId, onShift: true, position: fresh ? position : null };
  }

  return {
    startShift(technicianId) {
      if (!onShift.has(technicianId)) onShift.set(technicianId, null);
    },

    stopShift(technicianId) {
      onShift.delete(technicianId);
    },

    report(technicianId, { lat, lng, accuracy = null }) {
      if (!onShift.has(technicianId)) {
        throw new NotOnShiftError();
      }
      const position: Position = { lat, lng, accuracy, at: now() };
      onShift.set(technicianId, position);
      return position;
    },

    get,

    snapshot() {
      return [...onShift.keys()].sort((a, b) => a - b).map(get);
    },
  };
}
