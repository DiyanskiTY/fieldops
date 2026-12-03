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
import { createCustomersRouter } from './modules/customers/customers.router.js';
import { createGeocoder, type Geocoder } from './modules/customers/geocoder.js';
import { createJobs, type JobChangeListener } from './modules/jobs/jobs.js';
import { createJobsRouter } from './modules/jobs/jobs.router.js';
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
  /** Default: 10 attempts per 15 minutes per IP. */
  loginRateLimit?: LoginRateLimitOptions;
  /** Told about every committed job change (realtime, push). */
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

/**
 * All /api routes. Public routes come first; everything after the requireAuth line needs a
 * valid token, so a route added there later is protected by default.
 */
function createApiRouter(deps: AppDeps): Router {
  const { config, db } = deps;
  const tokens = createTokenService({ secret: config.jwtSecret, ttlSeconds: config.jwtTtlSeconds });
  const requireAuth = createRequireAuth(createAuthenticator({ tokens, db }));

  const api = Router();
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

  api.use(requireAuth);
  api.use(createTechniciansRouter({ db }));
  api.use(
    createCustomersRouter({
      customers: createCustomers({
        db,
        geocoder: deps.geocoder ?? createGeocoder(config.geocoder),
      }),
    }),
  );
  api.use(
    createJobsRouter({
      jobs: createJobs({ db, logger: deps.logger, listeners: deps.jobListeners }),
    }),
  );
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
