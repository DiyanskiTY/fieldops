/**
 * Demo data CLI: wipes all tables and loads the made-up demo company.
 *   npm run db:seed            (tsx, from api/)
 *   node dist/db/seed.js       (compiled, e.g. in Docker)
 * Refused when NODE_ENV=production unless ALLOW_DEMO_SEED=true.
 */
import { assertDemoDataAllowed, runDbCli } from './cli.js';
import { runDemoSeed } from './seeds/demo-seed.js';

runDbCli(async ({ config, db, logger }) => {
  assertDemoDataAllowed(config, 'load demo data');
  const summary = await runDemoSeed(db, { demoPassword: config.seed.demoPassword });
  logger.info({ ...summary, database: config.db.database }, 'Demo data loaded');
});
