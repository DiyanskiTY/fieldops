import { parseConfig, type Config } from '../../src/config.js';

/** The smallest environment that passes validation. */
export const MINIMAL_ENV = {
  NODE_ENV: 'test',
  JWT_SECRET: 'unit-test-secret',
  DB_USER: 'fieldops',
  DB_PASSWORD: 'not-a-real-password',
} as const;

export function makeConfig(env: Record<string, string | undefined> = {}): Config {
  return parseConfig({ ...MINIMAL_ENV, ...env });
}
