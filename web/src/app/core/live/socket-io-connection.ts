import { inject, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { io, type Socket } from 'socket.io-client';

import type { JobSummary, LiveEvent, Position } from '../api/models';
import { AuthSession } from '../auth/auth-session';
import type { LiveConnection, LiveState } from './live-connection';

/**
 * The live connection over Socket.IO, on the page's own origin (/socket.io; the dev server
 * and Caddy forward it to the API). Every (re)connection signs in with the session's current
 * token. Socket.IO reconnects by itself after a network problem; when the API closes the
 * connection (it checks the token again every few minutes), it is tried once more while the
 * session lasts, and a refused token leaves it offline: the next HTTP call then ends the session.
 */
@Injectable()
export class SocketIoConnection implements LiveConnection {
  private readonly session = inject(AuthSession);
  private socket: Socket | null = null;
  private readonly eventSubject = new Subject<LiveEvent>();
  private readonly connectedSubject = new Subject<void>();

  readonly state = signal<LiveState>('offline');
  readonly events = this.eventSubject.asObservable();
  readonly connected = this.connectedSubject.asObservable();

  open(): void {
    if (this.socket) return;
    const socket = io({
      transports: ['websocket'],
      auth: (send) => send({ token: this.session.token() ?? '' }),
    });
    this.state.set('connecting');

    socket.on('connect', () => {
      this.state.set('live');
      this.connectedSubject.next();
    });
    socket.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect') {
        this.state.set('connecting'); // Socket.IO reconnects by itself.
      } else if (this.session.isAuthenticated()) {
        this.state.set('connecting');
        socket.connect();
      } else {
        this.state.set('offline');
      }
    });
    socket.on('connect_error', () => this.state.set(socket.active ? 'connecting' : 'offline'));

    const emit = (event: LiveEvent) => this.eventSubject.next(event);
    socket.on('job.changed', (job: JobSummary) => emit({ type: 'job.changed', job }));
    socket.on('job.removed', ({ id }: { id: number }) => emit({ type: 'job.removed', id }));
    socket.on(
      'technician.position',
      ({ technicianId, position }: { technicianId: number; position: Position }) =>
        emit({ type: 'technician.position', technicianId, position }),
    );
    socket.on(
      'technician.shift',
      ({ technicianId, onShift }: { technicianId: number; onShift: boolean }) =>
        emit({ type: 'technician.shift', technicianId, onShift }),
    );
    this.socket = socket;
  }

  close(): void {
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.state.set('offline');
  }
}
