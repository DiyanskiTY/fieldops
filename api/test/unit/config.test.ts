import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { API_ROOT, ConfigError, DEFAULT_JWT_TTL_SECONDS } from '../../src/config.js';
import { makeConfig, MINIMAL_ENV } from './helpers.js';

const PRODUCTION = { NODE_ENV: 'production', JWT_SECRET: 'a'.repeat(32) };

describe('parseConfig', () => {
  it('fills in the defaults', () => {
    const config = makeConfig();
    expect(config).toMatchObject({
      port: 3200,
      corsOrigins: ['http://localhost:4500'],
      jwtTtlSeconds: DEFAULT_JWT_TTL_SECONDS,
      trustProxyHops: 0,
      uploadDir: path.resolve(API_ROOT, 'uploads'),
      db: { host: '127.0.0.1', port: 3308, database: 'fieldops' },
      geocoder: {
        kind: 'nominatim',
        nominatimUrl: 'https://nominatim.openstreetmap.org',
        viewbox: null,
      },
      seed: { demoPassword: 'demo1234', allowInProduction: false },
    });
  });

  it('splits CORS_ORIGIN into a list', () => {
    expect(makeConfig({ CORS_ORIGIN: 'http://a.test, https://b.test' }).corsOrigins).toEqual([
      'http://a.test',
      'https://b.test',
    ]);
  });

  it.each([
    [{ CORS_ORIGIN: 'http://a.test/path' }, 'CORS_ORIGIN'],
    [{ API_PORT: '70000' }, 'API_PORT'],
    [{ GEOCODER: 'google' }, 'GEOCODER'],
    [{ JWT_SECRET: '' }, 'JWT_SECRET'],
    [{ TRUST_PROXY_HOPS: 'true' }, 'TRUST_PROXY_HOPS'],
  ])('rejects %j', (env, variable) => {
    expect(() => makeConfig(env)).toThrow(ConfigError);
    expect(() => makeConfig(env)).toThrow(variable);
  });

  it('reads the service area for the geocoder as west,south,east,north', () => {
    expect(makeConfig({ GEOCODER_VIEWBOX: '25.55, 42.38, 25.72, 42.46' }).geocoder.viewbox).toEqual(
      {
        west: 25.55,
        south: 42.38,
        east: 25.72,
        north: 42.46,
      },
    );
  });

  it.each([
    '25.55,42.38,25.72',
    '25.72,42.38,25.55,42.46',
    '25,42.46,26,42.38',
    '200,1,201,2',
    'a,b,c,d',
  ])('rejects the service area %j', (viewbox) => {
    expect(() => makeConfig({ GEOCODER_VIEWBOX: viewbox })).toThrow('GEOCODER_VIEWBOX');
  });

  it('requires the database user', () => {
    const { DB_USER: _user, ...env } = MINIMAL_ENV;
    expect(() => makeConfig({ ...env, DB_USER: undefined })).toThrow('DB_USER');
  });

  describe('the demo', () => {
    it('is off by default, with the demo sign-in only for development', () => {
      expect(makeConfig().demo).toEqual({
        mode: false,
        login: false,
        dispatcherEmail: 'dispatcher@fieldops.local',
        technicianEmail: 'tech1@fieldops.local',
      });
      expect(makeConfig({ NODE_ENV: 'development' }).demo.login).toBe(true);
      expect(makeConfig({ ...PRODUCTION }).demo.login).toBe(false);
      expect(makeConfig({ NODE_ENV: 'development', DEMO_LOGIN: 'false' }).demo.login).toBe(false);
      expect(makeConfig().simulatedTechnicians).toEqual([]);
    });

    it('signs visitors in without a password in demo mode, as the accounts it names', () => {
      const config = makeConfig({
        ...PRODUCTION,
        DEMO_MODE: 'true',
        DEMO_TECHNICIAN_EMAIL: 'Tech2@FieldOps.local',
        SIMULATED_TECHNICIANS: 'tech2@fieldops.local, tech3@fieldops.local ,',
      });
      expect(config.demo).toMatchObject({
        mode: true,
        login: true,
        technicianEmail: 'tech2@fieldops.local',
      });
      expect(config.simulatedTechnicians).toEqual(['tech2@fieldops.local', 'tech3@fieldops.local']);
    });

    it('never sends email: the demo customers are made up', () => {
      expect(() =>
        makeConfig({ DEMO_MODE: 'true', SMTP_URL: 'smtp://mail.example.com:587' }),
      ).toThrow('SMTP_URL');
    });

    it.each([
      [{ DEMO_TECHNICIAN_EMAIL: 'not an email' }, 'DEMO_TECHNICIAN_EMAIL'],
      [{ SIMULATED_TECHNICIANS: 'tech2@fieldops.local,nope' }, 'SIMULATED_TECHNICIANS'],
    ])('rejects %j', (env, variable) => {
      expect(() => makeConfig(env)).toThrow(variable);
    });
  });

  describe('in production', () => {
    it('accepts a long random secret', () => {
      expect(makeConfig(PRODUCTION).isProduction).toBe(true);
    });

    it.each([
      ['a short secret', 'short-secret'],
      ['the public placeholder', `dev-only-${'x'.repeat(40)}`],
    ])('refuses %s', (_case, secret) => {
      expect(() => makeConfig({ ...PRODUCTION, JWT_SECRET: secret })).toThrow('JWT_SECRET');
    });
  });
});
