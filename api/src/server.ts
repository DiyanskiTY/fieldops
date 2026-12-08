import { createApp, createAuthentication } from './app.js';
import { loadConfig, type Config } from './config.js';
import { createDb } from './db/knex.js';
import { DEMO_DEPOT } from './db/seeds/demo-data.js';
import { claimUploadDir } from './modules/files/file-store.js';
import { withTimeout } from './lib/with-timeout.js';
import { createLogger } from './logger.js';
import { createLocationTracker } from './modules/locations/location-tracker.js';
import { createShifts } from './modules/locations/shifts.js';
import { createSocketHub } from './modules/realtime/socket-hub.js';
import { createReports } from './modules/reports/reports.js';
import { runSimulator } from './modules/simulator/run-simulator.js';
import { APP_VERSION } from './version.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

let config: Config;
try {
  config = loadConfig();
  // Never serve (or write among) another database's files.
  claimUploadDir(config.uploadDir, config.db.database);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

const logger = createLogger(config);
const db = createDb(config);
const hub = createSocketHub({
  authenticate: createAuthentication(config, db).authenticate,
  logger,
  corsOrigins: config.corsOrigins,
  timeZone: config.timeZone,
});
const reports = createReports({ db, config, logger });
// One tracker for the phones (through the app) and the simulated technicians.
const locations = createLocationTracker({ staleAfterMs: config.locationStaleMs });
const app = createApp({ config, db, logger, live: hub, reports, locations });
let stopSimulator = (): void => undefined;

const server = app.listen(config.port, (error?: Error) => {
  if (error) {
    logger.fatal({ err: error }, `Could not listen on port ${config.port}`);
    process.exit(1);
  }
  logger.info(
    {
      port: config.port,
      env: config.nodeEnv,
      version: APP_VERSION,
      email: config.mail.smtpUrl ? 'on' : 'off',
      push: config.push.serviceAccountFile ? 'on' : 'off',
    },
    'API listening',
  );
  // Not fatal: the API starts without a database and reports "degraded" on /api/health.
  withTimeout(db.raw('SELECT 1'), 5_000, 'Database connection check').then(
    () => {
      logger.info({ database: config.db.database }, 'Database reachable');
      // Reports an earlier run left unfinished (no PDF yet, or the email not tried).
      void reports.retryPending();
      if (config.simulatedTechnicians.length > 0) {
        runSimulator({
          db,
          shifts: createShifts(locations, hub),
          logger,
          timeZone: config.timeZone,
          emails: config.simulatedTechnicians,
          depot: DEMO_DEPOT,
        }).then(
          (stop) => (stopSimulator = stop),
          (simError: unknown) => logger.error({ err: simError }, 'The simulator did not start'),
        );
      }
    },
    (dbError: unknown) => logger.warn({ err: dbError }, 'Database not reachable yet'),
  );
});
hub.attach(server);

let shuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');
  setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
  stopSimulator();
  // Disconnects the live clients and closes the HTTP server; in-flight requests finish first.
  server.closeIdleConnections();
  hub
    .close()
    .then(() => db.destroy())
    .then(
      () => process.exit(0),
      (closeError: unknown) => {
        logger.error({ err: closeError }, 'Error while shutting down');
        process.exit(1);
      },
    );
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
