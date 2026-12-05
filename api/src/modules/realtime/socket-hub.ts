import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { Logger } from '../../logger.js';
import type { Authenticate, AuthUser } from '../auth/require-auth.js';
import { viewAs } from '../jobs/job-views.js';
import { pushesFor } from '../push/push-rules.js';
import type { LiveUpdates } from './live-updates.js';

/*
 * Live updates over Socket.IO. A client connects with its login token
 * (io(url, { auth: { token } })) and joins its room: every dispatcher the "dispatchers" room,
 * each technician their own. Events:
 *   job.changed           the job (as the receiver sees it): dispatchers, and the job's technician
 *   job.removed {id}      to a technician whose job was reassigned or taken back
 *   notification          {title, body, data: {type, jobId}}: what a technician's phone
 *                         notification says (push-rules.ts), for the app while it is open
 *   technician.position   {technicianId, position}: dispatchers
 *   technician.shift      {technicianId, onShift}: dispatchers
 * Clients load the current state over HTTP when they (re)connect; events are not replayed.
 * The token is checked again every few minutes, and the connection is closed once it fails
 * (expired, account deactivated) or the role changed: the client signs in and reconnects.
 */

export const LIVE_EVENTS = {
  jobChanged: 'job.changed',
  jobRemoved: 'job.removed',
  technicianPosition: 'technician.position',
  technicianShift: 'technician.shift',
  notification: 'notification',
} as const;

export interface SocketHub extends LiveUpdates {
  /** Serves Socket.IO (at /socket.io) on the HTTP server. */
  attach(server: HttpServer): void;
  /** Disconnects every client (and closes the HTTP server it is attached to). */
  close(): Promise<void>;
}

export interface SocketHubDeps {
  authenticate: Authenticate;
  logger: Logger;
  corsOrigins: string[];
  /** The company's time zone, for the times in notifications. */
  timeZone: string;
  /** How often a connection's token is checked again (default 5 minutes). */
  recheckMs?: number;
}

/** Who a connection signed in as, kept in socket.data. */
interface Connection {
  token: string;
  user: AuthUser;
}

const DISPATCHERS = 'dispatchers';
const technicianRoom = (id: number) => `technician:${id}`;

export function createSocketHub({
  authenticate,
  logger,
  corsOrigins,
  timeZone,
  recheckMs = 5 * 60_000,
}: SocketHubDeps): SocketHub {
  const io = new Server({ cors: { origin: corsOrigins }, serveClient: false });

  // Every connection signs in with its login token, checked as for HTTP (active user, role).
  io.use((socket, next) => {
    const token: unknown = socket.handshake.auth.token;
    if (typeof token !== 'string' || token === '') {
      next(new Error('Authentication required'));
      return;
    }
    authenticate(token).then(
      (user) => {
        socket.data = { token, user } satisfies Connection;
        void socket.join(user.role === 'dispatcher' ? DISPATCHERS : technicianRoom(user.id));
        next();
      },
      () => next(new Error('Invalid token')),
    );
  });

  // The room was chosen at sign-in: a connection whose token no longer passes, or whose
  // user now has another role, must not keep hearing about jobs.
  io.on('connection', (socket) => {
    const { token, user } = socket.data as Connection;
    const timer = setInterval(() => {
      authenticate(token).then(
        (current) => {
          if (current.role !== user.role) socket.disconnect(true);
        },
        () => socket.disconnect(true),
      );
    }, recheckMs).unref();
    socket.on('disconnect', () => clearInterval(timer));
  });

  return {
    attach(server) {
      io.attach(server);
    },

    close() {
      return new Promise((resolve) => {
        void io.close(() => resolve());
      });
    },

    jobChanged(change) {
      const { job, previousTechnicianId } = change;
      io.to(DISPATCHERS).emit(LIVE_EVENTS.jobChanged, job);
      const technicianId = job.technician?.id ?? null;
      if (technicianId !== null) {
        io.to(technicianRoom(technicianId)).emit(
          LIVE_EVENTS.jobChanged,
          viewAs(job, { id: technicianId, role: 'technician' }),
        );
      }
      if (previousTechnicianId !== null && previousTechnicianId !== technicianId) {
        io.to(technicianRoom(previousTechnicianId)).emit(LIVE_EVENTS.jobRemoved, { id: job.id });
      }
      // After the job's own event, so the app has loaded the job before it shows the notification.
      for (const { userId, ...notification } of pushesFor(change, timeZone)) {
        io.to(technicianRoom(userId)).emit(LIVE_EVENTS.notification, notification);
      }
    },

    technicianMoved(technicianId, position) {
      io.to(DISPATCHERS).emit(LIVE_EVENTS.technicianPosition, {
        technicianId,
        position: { ...position, at: position.at.toISOString() },
      });
    },

    shiftChanged(technicianId, onShift) {
      io.to(DISPATCHERS).emit(LIVE_EVENTS.technicianShift, { technicianId, onShift });
      logger.debug({ technicianId, onShift }, 'Shift changed');
    },
  };
}
