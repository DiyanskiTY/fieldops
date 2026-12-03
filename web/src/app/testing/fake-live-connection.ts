import { signal } from '@angular/core';
import { Subject } from 'rxjs';

import type { LiveEvent } from '../core/api/models';
import type { LiveConnection, LiveState } from '../core/live/live-connection';

/** A live connection that specs drive by hand: connect, send events, drop the connection. */
export class FakeLiveConnection implements LiveConnection {
  readonly state = signal<LiveState>('offline');
  private readonly eventSubject = new Subject<LiveEvent>();
  private readonly connectedSubject = new Subject<void>();
  readonly events = this.eventSubject.asObservable();
  readonly connected = this.connectedSubject.asObservable();
  opened = false;
  closed = false;

  open(): void {
    this.opened = true;
    this.state.set('connecting');
  }

  close(): void {
    this.closed = true;
    this.state.set('offline');
  }

  /** The connection is (re)established. */
  connect(): void {
    this.state.set('live');
    this.connectedSubject.next();
  }

  drop(): void {
    this.state.set('offline');
  }

  send(event: LiveEvent): void {
    this.eventSubject.next(event);
  }
}
