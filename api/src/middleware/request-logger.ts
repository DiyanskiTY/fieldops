import { randomUUID } from 'node:crypto';
import { pinoHttp, type HttpLogger } from 'pino-http';
import type { Logger } from '../logger.js';

// Accept a caller-supplied request id (e.g. from a reverse proxy) only if it looks sane.
const VALID_REQUEST_ID = /^[\w.:-]{1,128}$/;

interface LoggedRequest {
  id: unknown;
  method: string;
  url: string;
  remoteAddress?: string;
}

/**
 * The URL as it may be logged: without what works as a credential when copied out of a log,
 * the signature of a file link (sig=) and a phone's FCM token (/me/devices/<token>).
 */
export function loggableUrl(url: string): string {
  return url
    .replace(/([?&]sig=)[^&#]*/g, '$1[redacted]')
    .replace(/(\/me\/devices\/)[^/?#]+/, '$1[redacted]');
}

/** One log line per request, with a request id that is also returned as X-Request-Id. */
export function createRequestLogger(logger: Logger): HttpLogger {
  return pinoHttp({
    logger,
    genReqId(req, res) {
      const incoming = req.headers['x-request-id'];
      const id =
        typeof incoming === 'string' && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    // Container health probes would otherwise flood the log.
    autoLogging: { ignore: (req) => req.url === '/api/health' },
    serializers: {
      req: ({ id, method, url, remoteAddress }: LoggedRequest): LoggedRequest => ({
        id,
        method,
        url: loggableUrl(url),
        remoteAddress,
      }),
      res: ({ statusCode }: { statusCode: number }) => ({ statusCode }),
    },
    customLogLevel(_req, res, error) {
      if (error || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
  });
}
