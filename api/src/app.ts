import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import type { Knex } from 'knex';
import type { Config } from './config.js';
import type { Logger } from './logger.js';
import { createErrorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { createRequestLogger } from './middleware/request-logger.js';
import { createAuthRouter } from './modules/auth/auth.router.js';
import {
  createLoginRateLimiter,
  type LoginRateLimitOptions,
} from './modules/auth/login-rate-limit.js';
import { createAuthenticator, createRequireAuth } from './modules/auth/require-auth.js';
import { createTokenService } from './modules/auth/tokens.js';
import { createCustomers } from './modules/customers/customers.js';
import { createDemoRouter } from './modules/demo/demo.router.js';
import { deploymentProfile, type DemoRateLimitOptions } from './modules/demo/deployment-profile.js';
import { createCustomersRouter } from './modules/customers/customers.router.js';
import { createGeocoder, type Geocoder } from './modules/customers/geocoder.js';
import { createDevicesRouter } from './modules/devices/devices.router.js';
import { createFileLinks } from './modules/files/file-links.js';
import { createFileStore } from './modules/files/file-store.js';
import { createFilesRouter } from './modules/files/files.router.js';
import { createJobs, createJobViews, type JobChangeListener } from './modules/jobs/jobs.js';
import { createJobsRouter } from './modules/jobs/jobs.router.js';
import {
  createLocationTracker,
  type LocationTracker,
} from './modules/locations/location-tracker.js';
import { createLocationsRouter } from './modules/locations/locations.router.js';
import { createShifts } from './modules/locations/shifts.js';
import { createPhotos } from './modules/photos/photos.js';
import { createPhotosRouter } from './modules/photos/photos.router.js';
import { createPushDelivery } from './modules/push/push-delivery.js';
import { createPushSender, type PushSender } from './modules/push/push-sender.js';
import { noLive, type LiveUpdates } from './modules/realtime/live-updates.js';
import { createReports, type Reports } from './modules/reports/reports.js';
import { createTechniciansRouter } from './modules/technicians/technicians.router.js';
import { createDocsHandlers, createOpenApiRouter } from './openapi/docs.js';
import { buildOpenApiDocument, DOCS_PATH } from './openapi/document.js';
import { createHealthRouter } from './routes/health.js';

export interface AppDeps {
  config: Config;
  db: Knex;
  logger: Logger;
  /** Default: from config (Nominatim or off). Tests pass a fake. */
  geocoder?: Geocoder;
  /**
   * Default: from config (email by SMTP, or off). The server passes the instance it also
   * finishes pending reports with: there must be one per process (see reports.ts).
   */
  reports?: Reports;
  /** Default: from config (Firebase, or off). */
  pushSender?: PushSender;
  /** Where technicians are; one per process. Default: a new tracker. */
  locations?: LocationTracker;
  /** Default: nothing (the server passes the Socket.IO hub). */
  live?: LiveUpdates;
  /** Default: 10 attempts per 15 minutes per IP. */
  loginRateLimit?: LoginRateLimitOptions;
  /** The public demo's per-IP limits (DEMO_MODE only); default: DEMO_RATE_LIMIT_DEFAULTS. */
  demoRateLimit?: DemoRateLimitOptions;
  /** Told about every committed job change, besides push and live updates. */
  jobListeners?: readonly JobChangeListener[];
  /** Database check timeout for GET /api/health (default 2000 ms). */
  healthCheckTimeoutMs?: number;
}

/** Response headers browser clients on other origins (the dashboard in development) may read. */
const EXPOSED_HEADERS = [
  'Location',
  'X-Request-Id',
  'Retry-After',
  'RateLimit',
  'RateLimit-Policy',
];

/** Login tokens and the check of a token, shared by HTTP (requireAuth) and Socket.IO. */
export function createAuthentication(config: Config, db: Knex) {
  const tokens = createTokenService({ secret: config.jwtSecret, ttlSeconds: config.jwtTtlSeconds });
  return { tokens, authenticate: createAuthenticator({ tokens, db }) };
}

/** File links are signed with a key derived from JWT_SECRET (see file-links.ts). */
export const fileLinksFor = (config: Config) =>
  createFileLinks({ secret: config.jwtSecret, ttlSeconds: config.fileLinkTtlSeconds });

/**
 * All /api routes. Public routes come first; everything after the requireAuth line needs a
 * valid token, so a route added there later is protected by default.
 */
function createApiRouter(deps: AppDeps): Router {
  const { config, db, logger } = deps;
  const { tokens, authenticate } = createAuthentication(config, db);
  const requireAuth = createRequireAuth(authenticate);
  const live = deps.live ?? noLive;
  const locations =
    deps.locations ?? createLocationTracker({ staleAfterMs: config.locationStaleMs });
  const files = createFileStore(config.uploadDir);
  const links = fileLinksFor(config);
  const views = createJobViews({ db, links });
  const geocoder = deps.geocoder ?? createGeocoder(config.geocoder);
  const jobs = createJobs({
    db,
    logger,
    views,
    files,
    geocoder,
    listeners: [
      createPushDelivery({
        db,
        logger,
        sender: deps.pushSender ?? createPushSender(config.push.serviceAccountFile),
        timeZone: config.timeZone,
      }),
      (change) => live.jobChanged(change),
      ...(deps.jobListeners ?? []),
    ],
  });
  const reports = deps.reports ?? createReports({ db, config, logger, files });
  const profile = deploymentProfile(config.demo.mode, deps.demoRateLimit);

  const api = Router();
  for (const guard of profile.apiGuards) api.use(guard);
  api.use(createHealthRouter({ db, timeoutMs: deps.healthCheckTimeoutMs ?? 2000 }));
  api.use(createOpenApiRouter(buildOpenApiDocument()));
  api.use(
    createAuthRouter({
      db,
      tokens,
      requireAuth,
      loginRateLimiter: createLoginRateLimiter(deps.loginRateLimit),
    }),
  );
  api.use(createDemoRouter({ db, tokens, demo: config.demo, guard: profile.demoLoginGuard }));
  // Public: a signed link is the permission (img tags send no token).
  api.use(createFilesRouter({ store: files, links }));

  api.use(requireAuth);
  api.use(createTechniciansRouter({ db, locations }));
  api.use(createLocationsRouter({ shifts: profile.phoneShifts(createShifts(locations, live)) }));
  api.use(createDevicesRouter({ db }));
  api.use(
    createCustomersRouter({
      customers: createCustomers({ db, geocoder }),
    }),
  );
  api.use(createJobsRouter({ jobs, reports }));
  api.use(createPhotosRouter({ photos: createPhotos({ db, files, links }) }));
  return api;
}

/**
 * Builds the Express application. Everything with side effects is passed in, so tests can
 * run the app against the test database with fake outside services.
 */
export function createApp(deps: AppDeps): Express {
  const { config, logger } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);
  app.use(createRequestLogger(logger));
  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins, exposedHeaders: EXPOSED_HEADERS }));
  app.use(express.json({ limit: '1mb' }));

  app.use(DOCS_PATH, ...createDocsHandlers());
  app.use('/api', createApiRouter(deps));

  app.use(notFoundHandler);
  app.use(createErrorHandler({ isProduction: config.isProduction }));
  return app;
}
