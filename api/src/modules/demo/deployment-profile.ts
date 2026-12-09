import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../../lib/http-error.js';
import { keepNoPhonePositions, type Shifts } from '../locations/shifts.js';

/*
 * What differs between a company's own deployment and the public demo (DEMO_MODE=true), decided
 * in one place. The demo is one shared database anyone can sign in to with "Try it"; these limits
 * keep one visitor from filling it, and the nightly reset (deploy/demo-reset.sh) brings the
 * made-up data back. src/app.ts assembles the app from the profile without asking which kind of
 * deployment it is.
 */

export interface DemoRateLimitOptions {
  /** Length of the counting window in milliseconds (default 15 minutes). */
  windowMs?: number;
  /** /api requests per client IP and window, reads included (default 900). */
  requests?: number;
  /** Requests that change something (not GET, HEAD or OPTIONS) per IP and window (default 120). */
  writes?: number;
  /** Demo sign-ins per IP and window (default 20). */
  logins?: number;
  /** New jobs and customers per IP and hour (default 10), so one visitor cannot fill the demo. */
  createsPerHour?: number;
  /** Photo and completion (signature) uploads per IP and hour (default 30): each is stored and run through sharp. */
  uploadsPerHour?: number;
}

/**
 * The defaults allow an hour-long visit with the live dashboard open and a few dozen changes,
 * but not a script.
 */
export const DEMO_RATE_LIMIT_DEFAULTS = {
  windowMs: 15 * 60 * 1000,
  requests: 900,
  writes: 120,
  logins: 20,
  createsPerHour: 10,
  uploadsPerHour: 30,
} as const;

const HOUR_MS = 60 * 60 * 1000;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CREATES = new Set(['/jobs', '/customers']);
const UPLOADS = /^\/jobs\/\d+\/(photos|complete)$/;

/**
 * The path as the routes see it: Express matches them ignoring case and a trailing slash, so
 * POST /api/Jobs/ creates a job like POST /api/jobs, and must count as one.
 */
const routePath = (path: string) => path.toLowerCase().replace(/\/+$/, '');

export interface DeploymentProfile {
  /** Middleware in front of every /api route: the demo's per-IP limits. */
  apiGuards: RequestHandler[];
  /** The rate limit of POST /api/auth/demo (none outside the demo). */
  demoLoginGuard: RequestHandler | null;
  /** The shifts as phones change them over HTTP. */
  phoneShifts(shifts: Shifts): Shifts;
}

/** A company's own deployment: the API's own limits, and every position shown. */
export const STANDARD_PROFILE: DeploymentProfile = Object.freeze({
  apiGuards: [],
  demoLoginGuard: null,
  phoneShifts: (shifts: Shifts) => shifts,
});

/** The profile for DEMO_MODE (or not); the rate limits are fresh counters each call. */
export function deploymentProfile(
  demoMode: boolean,
  rateLimit: DemoRateLimitOptions = {},
): DeploymentProfile {
  if (!demoMode) return STANDARD_PROFILE;
  const limits = { ...DEMO_RATE_LIMIT_DEFAULTS, ...rateLimit };
  const { windowMs } = limits;
  return {
    apiGuards: [
      // Every request except the health check (Docker's and uptime monitors' checks).
      perIpLimit(
        'demo',
        windowMs,
        limits.requests,
        'requests',
        (req) => routePath(req.path) === '/health',
      ),
      perIpLimit('demo-writes', windowMs, limits.writes, 'changes', (req) =>
        READ_METHODS.has(req.method),
      ),
      perIpLimit(
        'demo-creates',
        HOUR_MS,
        limits.createsPerHour,
        'new jobs and customers',
        (req) => !(req.method === 'POST' && CREATES.has(routePath(req.path))),
      ),
      perIpLimit(
        'demo-uploads',
        HOUR_MS,
        limits.uploadsPerHour,
        'photos and signatures',
        (req) => !(req.method === 'POST' && UPLOADS.test(routePath(req.path))),
      ),
    ],
    demoLoginGuard: perIpLimit('demo-login', windowMs, limits.logins, 'demo sign-ins', () => false),
    // Visitors share one technician account: a phone's position would show its owner to everyone.
    phoneShifts: keepNoPhonePositions,
  };
}

/**
 * A per-IP limit, counted in memory by this API process (the demo runs one). Behind reverse
 * proxies, TRUST_PROXY_HOPS must count them, or every visitor shares the proxy's address.
 */
function perIpLimit(
  identifier: string,
  windowMs: number,
  limit: number,
  what: string,
  skip: (req: { method: string; path: string }) => boolean,
): RequestHandler {
  const minutes = Math.max(1, Math.ceil(windowMs / 60_000));
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    identifier,
    skip,
    handler: (_req, _res, next) => {
      next(
        new HttpError(
          429,
          'TOO_MANY_REQUESTS',
          `Too many ${what} from your address in this demo. Try again in up to ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        ),
      );
    },
  });
}
