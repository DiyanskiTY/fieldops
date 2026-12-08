import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Absolute path of the api/ folder. Works from src/ (tsx, Vitest) and from dist/ (compiled). */
export const API_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The project keeps a single .env file at the repository root, next to docker-compose.yml. */
export const ROOT_ENV_FILE = path.resolve(API_ROOT, '..', '.env');

export const MIN_PRODUCTION_SECRET_LENGTH = 32;
/** Prefix of the public placeholders in .env.example; refused when NODE_ENV=production. */
export const PUBLIC_SECRET_PREFIX = 'dev-only';
/** 12 hours: one long shift, so a technician never has to sign in again mid-shift. */
export const DEFAULT_JWT_TTL_SECONDS = 12 * 60 * 60;

export const GEOCODERS = ['nominatim', 'off'] as const;
export type GeocoderKind = (typeof GEOCODERS)[number];

/** A bounding box in degrees. */
export interface Viewbox {
  west: number;
  south: number;
  east: number;
  north: number;
}

const port = z.coerce.number().int().min(1).max(65_535);
const origin = z
  .string()
  .regex(/^https?:\/\/[^/\s]+$/, 'must be an origin such as http://localhost:4500 (no path)');

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** "west,south,east,north" in degrees: the area addresses are looked up in. */
const viewbox = z
  .string()
  .trim()
  .transform((raw, ctx) => {
    const parts = raw.split(',').map((part) => Number(part.trim()));
    const [west = NaN, south = NaN, east = NaN, north = NaN] = parts;
    const valid =
      parts.length === 4 &&
      parts.every(Number.isFinite) &&
      west >= -180 &&
      east <= 180 &&
      south >= -90 &&
      north <= 90 &&
      west < east &&
      south < north;
    if (!valid) {
      ctx.addIssue({
        code: 'custom',
        input: raw,
        message: 'must be west,south,east,north in degrees, e.g. 25.55,42.38,25.72,42.46',
      });
      return z.NEVER;
    }
    return { west, south, east, north };
  });

/** A user's email in config: trimmed and lower-cased, as users.ts stores them. */
const accountEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'must be an email address' }));

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: port.default(3200),
    CORS_ORIGIN: z
      .string()
      .default('http://localhost:4500')
      .transform((value) =>
        value
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0),
      )
      .pipe(z.array(origin).min(1, 'must list at least one origin')),
    JWT_SECRET: z.string({ error: 'is required' }).min(1, 'is required'),
    JWT_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(30 * 24 * 60 * 60)
      .default(DEFAULT_JWT_TTL_SECONDS),
    // How many reverse proxies stand in front of the API, so req.ip is the client's address.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    UPLOAD_DIR: z.string().min(1).default('./uploads'),
    DB_HOST: z.string().min(1).default('127.0.0.1'),
    DB_PORT: port.default(3308),
    DB_NAME: z.string().min(1).default('fieldops'),
    DB_USER: z.string({ error: 'is required' }).min(1, 'is required'),
    DB_PASSWORD: z.string({ error: 'is required' }),
    GEOCODER: z.enum(GEOCODERS).default('nominatim'),
    NOMINATIM_URL: origin.default('https://nominatim.openstreetmap.org'),
    // The company's service area; without it a town's name can match its whole province.
    GEOCODER_VIEWBOX: viewbox.optional(),
    // The zone dates are written in for people: report PDFs and push notifications.
    APP_TIME_ZONE: z
      .string()
      .default('Europe/Sofia')
      .refine(isTimeZone, 'must be an IANA time zone such as Europe/Sofia'),
    // The company's name on the report PDFs and in the emails.
    COMPANY_NAME: z.string().trim().min(1).max(120).default('FieldOps'),
    // Empty: email is off and reports are not sent (each report says so).
    SMTP_URL: z
      .string()
      .trim()
      .default('')
      .refine(
        (value) => value === '' || /^smtps?:\/\/\S+$/.test(value),
        'must be an smtp:// or smtps:// URL',
      ),
    MAIL_FROM: z.string().trim().min(3).default('FieldOps <reports@fieldops.local>'),
    // Path to the Firebase service account JSON file; empty: push notifications are off.
    FIREBASE_SERVICE_ACCOUNT_FILE: z.string().trim().default(''),
    // How long links to photos, signatures and reports work (they carry no login token).
    FILE_LINK_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(3600),
    // A technician's last position is hidden once it is this old.
    LOCATION_STALE_MINUTES: z.coerce.number().int().min(1).max(120).default(10),
    SEED_DEMO_PASSWORD: z.string().min(8).default('demo1234'),
    ALLOW_DEMO_SEED: z.stringbool().default(false),
    // The public demo (deploy/): sign-in without a password, per-IP limits, no email, and the
    // positions phones send are not kept (visitors share one technician account).
    DEMO_MODE: z.stringbool().default(false),
    // "Try it as dispatcher / technician" without a password. Default: on in development; demo mode turns it on.
    DEMO_LOGIN: z.stringbool().optional(),
    DEMO_DISPATCHER_EMAIL: accountEmail.default('dispatcher@fieldops.local'),
    DEMO_TECHNICIAN_EMAIL: accountEmail.default('tech1@fieldops.local'),
    // Technicians the simulator drives around town between their jobs (emails); empty: no simulator.
    SIMULATED_TECHNICIANS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0),
      )
      .pipe(z.array(accountEmail)),
  })
  .superRefine((env, ctx) => {
    if (env.DEMO_MODE && env.SMTP_URL !== '') {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: "must be empty in demo mode: the demo's customers are made up",
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.JWT_SECRET.length < MIN_PRODUCTION_SECRET_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: `must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters when NODE_ENV=production`,
      });
    }
    if (env.JWT_SECRET.startsWith(PUBLIC_SECRET_PREFIX)) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: `is the public '${PUBLIC_SECRET_PREFIX}...' placeholder; generate a real secret`,
      });
    }
  });

export type NodeEnv = 'development' | 'test' | 'production';

export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface Config {
  nodeEnv: NodeEnv;
  isProduction: boolean;
  port: number;
  corsOrigins: string[];
  jwtSecret: string;
  jwtTtlSeconds: number;
  trustProxyHops: number;
  /** Absolute path; a relative UPLOAD_DIR is resolved from the api/ folder. */
  uploadDir: string;
  db: DbConfig;
  geocoder: { kind: GeocoderKind; nominatimUrl: string; viewbox: Viewbox | null };
  seed: { demoPassword: string; allowInProduction: boolean };
  timeZone: string;
  companyName: string;
  /** smtpUrl null: email is off. */
  mail: { smtpUrl: string | null; from: string };
  /** serviceAccountFile null: push is off. */
  push: { serviceAccountFile: string | null };
  fileLinkTtlSeconds: number;
  locationStaleMs: number;
  demo: DemoConfig;
  /** Emails of the technicians the simulator moves; empty: it does not run. */
  simulatedTechnicians: string[];
}

export interface DemoConfig {
  /** The public demo. */
  mode: boolean;
  /** POST /auth/demo signs in the accounts below without a password. */
  login: boolean;
  dispatcherEmail: string;
  technicianEmail: string;
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/** Validates environment variables and maps them to a typed config. Pure: no I/O. */
export function parseConfig(env: Record<string, string | undefined>): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  const e = result.data;
  return {
    nodeEnv: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    port: e.API_PORT,
    corsOrigins: e.CORS_ORIGIN,
    jwtSecret: e.JWT_SECRET,
    jwtTtlSeconds: e.JWT_TTL_SECONDS,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    uploadDir: path.resolve(API_ROOT, e.UPLOAD_DIR),
    db: {
      host: e.DB_HOST,
      port: e.DB_PORT,
      database: e.DB_NAME,
      user: e.DB_USER,
      password: e.DB_PASSWORD,
    },
    geocoder: {
      kind: e.GEOCODER,
      nominatimUrl: e.NOMINATIM_URL,
      viewbox: e.GEOCODER_VIEWBOX ?? null,
    },
    seed: { demoPassword: e.SEED_DEMO_PASSWORD, allowInProduction: e.ALLOW_DEMO_SEED },
    timeZone: e.APP_TIME_ZONE,
    companyName: e.COMPANY_NAME,
    mail: { smtpUrl: e.SMTP_URL || null, from: e.MAIL_FROM },
    push: {
      serviceAccountFile: e.FIREBASE_SERVICE_ACCOUNT_FILE
        ? path.resolve(API_ROOT, e.FIREBASE_SERVICE_ACCOUNT_FILE)
        : null,
    },
    fileLinkTtlSeconds: e.FILE_LINK_TTL_SECONDS,
    locationStaleMs: e.LOCATION_STALE_MINUTES * 60_000,
    demo: {
      mode: e.DEMO_MODE,
      login: e.DEMO_MODE || (e.DEMO_LOGIN ?? e.NODE_ENV === 'development'),
      dispatcherEmail: e.DEMO_DISPATCHER_EMAIL,
      technicianEmail: e.DEMO_TECHNICIAN_EMAIL,
    },
    simulatedTechnicians: e.SIMULATED_TECHNICIANS,
  };
}

/** Reads the root .env file (variables already set always win) and returns the config. */
export function loadConfig(): Config {
  if (existsSync(ROOT_ENV_FILE)) process.loadEnvFile(ROOT_ENV_FILE);
  return parseConfig(process.env);
}
