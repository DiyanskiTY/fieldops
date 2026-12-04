/*
 * A job's page links back to the board, unless it was opened from the map: the map's link to
 * it carries OPENED_FROM_MAP as router state (kept in the browser's history, so it also holds
 * after a reload), and the page's back link then returns to the map.
 */

export const OPENED_FROM_MAP = { from: 'map' } as const;

export function isOpenedFromMap(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'from' in state && state.from === 'map';
}
