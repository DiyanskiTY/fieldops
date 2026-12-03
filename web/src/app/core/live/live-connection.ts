import { InjectionToken, type Signal } from '@angular/core';
import type { Observable } from 'rxjs';

import type { LiveEvent } from '../api/models';

/*
 * The live connection to the API (Socket.IO in the app, a fake in specs). It signs in with the
 * session's token; what a page does with the events is up to the page. Events are not replayed:
 * whatever happened while the connection was down must be loaded again over HTTP, which is
 * what `connected` is for.
 */

export type LiveState = 'connecting' | 'live' | 'offline';

export interface LiveConnection {
  readonly state: Signal<LiveState>;
  /** Every event, as it arrives. */
  readonly events: Observable<LiveEvent>;
  /** Emits on every connection, the first one included. */
  readonly connected: Observable<void>;
  /** Connects, if not connected already. */
  open(): void;
  /** Disconnects and stops reconnecting. */
  close(): void;
}

export const LIVE_CONNECTION = new InjectionToken<LiveConnection>('LiveConnection');
