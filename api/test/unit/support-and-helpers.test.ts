import { afterEach, describe, expect, it, vi } from 'vitest';
import { TimeoutError, withTimeout } from '../../src/lib/with-timeout.js';
import { createLogger } from '../../src/logger.js';
import { isAllowedHost } from '../support/network-guard.js';

describe('withTimeout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves with the value when the work is quick enough', async () => {
    expect(await withTimeout(Promise.resolve(7), 100, 'work')).toBe(7);
  });

  it('rejects with TimeoutError once the time is up, and swallows a late rejection', async () => {
    vi.useFakeTimers();
    let fail: (error: Error) => void = () => undefined;
    const slow = new Promise<never>((_resolve, reject) => {
      fail = reject;
    });
    const result = withTimeout(slow, 1000, 'Database check');
    const assertion = expect(result).rejects.toThrow(
      new TimeoutError('Database check timed out after 1000 ms'),
    );
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    fail(new Error('too late')); // must not become an unhandled rejection
  });
});

describe('createLogger', () => {
  it('is silent in tests and logs info in production', () => {
    expect(createLogger({ nodeEnv: 'test' }).level).toBe('silent');
    expect(createLogger({ nodeEnv: 'production' }).level).toBe('info');
  });
});

describe('network guard', () => {
  it('allows this machine and the test database host, nothing else', () => {
    const before = process.env.DB_HOST;
    process.env.DB_HOST = 'db';
    try {
      for (const host of ['localhost', '127.0.0.1', '::1', 'db', 'DB'])
        expect(isAllowedHost(host)).toBe(true);
      for (const host of ['nominatim.openstreetmap.org', '10.0.0.5', 'database']) {
        expect(isAllowedHost(host)).toBe(false);
      }
    } finally {
      if (before === undefined) delete process.env.DB_HOST;
      else process.env.DB_HOST = before;
    }
  });
});
