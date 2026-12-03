/** Minutes the zone is ahead of UTC at that instant (Europe/Sofia: 120 in winter, 180 in summer). */
function offsetMinutes(instant: number, timeZone: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(instant)
    .find((part) => part.type === 'timeZoneName')?.value;
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
  if (!match) return 0; // "GMT" alone: the zone is on UTC.
  const [, sign, hours = '0', minutes = '0'] = match;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}

/** The calendar day (YYYY-MM-DD) of an instant in a time zone. */
export function zonedDay(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(instant);
}

/** The instant of a wall-clock time on a day in a time zone, e.g. 09:30 in Sofia. */
export function zonedTime(day: string, hour: number, minute: number, timeZone: string): Date {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const wall = Date.UTC(year, month - 1, date, hour, minute);
  const first = wall - offsetMinutes(wall, timeZone) * 60_000;
  // Again from the first guess, in case a DST change lies between the two instants.
  return new Date(wall - offsetMinutes(first, timeZone) * 60_000);
}

/** The day before or after, as YYYY-MM-DD. */
export function addDays(day: string, days: number): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}
