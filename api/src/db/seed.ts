/**
 * Demo data CLI: wipes all tables and the job files, loads the made-up demo company and makes
 * the PDFs of its done jobs. Refused when UPLOAD_DIR holds another database's files.
 *   npm run db:seed            (tsx, from api/)
 *   node dist/db/seed.js       (compiled, e.g. in Docker)
 * Refused when NODE_ENV=production unless ALLOW_DEMO_SEED=true.
 */
import { mailOff } from '../modules/reports/mailer.js';
import { createReports } from '../modules/reports/reports.js';
import { assertDemoDataAllowed, runDbCli } from './cli.js';
import { runDemoSeed } from './seeds/demo-seed.js';

runDbCli(async ({ config, db, logger }) => {
  assertDemoDataAllowed(config, 'load demo data');
  const summary = await runDemoSeed(db, {
    demoPassword: config.seed.demoPassword,
    uploadDir: config.uploadDir,
    database: config.db.database,
  });
  // The demo reports count as emailed already, so this only makes their PDFs.
  await createReports({ db, config, logger, mailer: mailOff }).retryPending();
  logger.info({ ...summary, database: config.db.database }, 'Demo data loaded');
});
