import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/db/knex.js';
import { createLogger } from '../../src/logger.js';
import { HTTP_METHODS, type HttpMethod, type Operation } from '../../src/openapi/types.js';
import { APP_VERSION } from '../../src/version.js';
import { openApiDocument, servedPath } from '../support/openapi.js';
import { makeConfig } from './helpers.js';

// No test here sends a query: the pool connects lazily, so no database is needed.
const config = makeConfig();
const db = createDb(config);
const app = createApp({ config, db, logger: createLogger(config) });
afterAll(() => db.destroy());

/** The parts of Express' (router 2.x) internals the route walker reads. */
interface Layer {
  route?: { path: string; methods: Record<string, boolean | undefined> };
  handle: unknown;
  match(path: string): boolean;
}

function stackOf(handle: unknown): Layer[] | undefined {
  const stack = (handle as { stack?: unknown } | null)?.stack;
  return typeof handle === 'function' && Array.isArray(stack) ? (stack as Layer[]) : undefined;
}

/** "GET /jobs/{id}" for every route in a router and the routers mounted in it. */
function collectRoutes(stack: Layer[], found = new Set<string>()): Set<string> {
  for (const layer of stack) {
    if (layer.route) {
      const path = layer.route.path.replace(/:(\w+)/g, '{$1}');
      for (const [method, enabled] of Object.entries(layer.route.methods)) {
        if (enabled && method !== '_all') found.add(`${method.toUpperCase()} ${path}`);
      }
      continue;
    }
    const nested = stackOf(layer.handle);
    if (nested) collectRoutes(nested, found);
  }
  return found;
}

const operations: [HttpMethod, string, Operation][] = Object.entries(openApiDocument.paths).flatMap(
  ([path, item]) =>
    HTTP_METHODS.flatMap((method) => {
      const operation = item[method];
      return operation ? [[method, path, operation] as [HttpMethod, string, Operation]] : [];
    }),
);

describe('OpenAPI document', () => {
  it('is a valid OpenAPI 3.1 document', async () => {
    const validated = await SwaggerParser.validate(structuredClone(openApiDocument) as never);
    expect(validated.info.title).toBe('FieldOps API');
    expect(validated.info.version).toBe(APP_VERSION);
  });

  it('documents exactly the routes the app registers', () => {
    const appStack = stackOf((app as unknown as { router: unknown }).router) ?? [];
    const api = appStack.find((layer) => stackOf(layer.handle) && layer.match('/api/jobs'));
    const registered = [...collectRoutes(stackOf(api?.handle) ?? [])]
      .map((route) => route.replace(' /', ' /api/'))
      .sort();
    const documented = operations
      .map(([method, path]) => `${method.toUpperCase()} ${servedPath(path)}`)
      .sort();
    expect(registered).toEqual(documented);
  });

  it.each(operations.filter(([, , operation]) => operation.security?.length !== 0))(
    '%s %s answers 401 without a token',
    async (method, path) => {
      const res = await request(app)[method](servedPath(path).replace(/\{\w+\}/g, '1'));
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    },
  );
});
