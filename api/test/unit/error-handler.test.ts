import { describe, expect, it } from 'vitest';
import { HttpError, validationError } from '../../src/lib/http-error.js';
import { toErrorResponse } from '../../src/middleware/error-handler.js';

describe('toErrorResponse', () => {
  it('passes an HttpError on with its status, code, details and headers', () => {
    const error = new HttpError(401, 'UNAUTHORIZED', 'No token', {
      headers: { 'WWW-Authenticate': 'Bearer' },
    });
    expect(toErrorResponse(error, true)).toEqual({
      status: 401,
      body: { error: { code: 'UNAUTHORIZED', message: 'No token' } },
      headers: { 'WWW-Authenticate': 'Bearer' },
    });
  });

  it('names the field in the message when there is one problem, and lists them otherwise', () => {
    expect(validationError([{ field: 'title', message: 'is required' }]).message).toBe(
      'Invalid title: is required',
    );
    expect(
      validationError([
        { field: 'title', message: 'a' },
        { field: 'windowEnd', message: 'b' },
      ]).message,
    ).toBe('Request validation failed for: title, windowEnd');
  });

  it('hides the message of an unexpected error in production only', () => {
    const error = new Error('connect ECONNREFUSED 10.0.0.5:3306');
    expect(toErrorResponse(error, true).body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
    expect(toErrorResponse(error, false).body.error.message).toBe(error.message);
    expect(toErrorResponse(error, true).status).toBe(500);
  });

  it('does not pass on the 4xx status of an error that did not opt in', () => {
    // e.g. an HTTP client inside the API that got a 401 from another service
    const error = Object.assign(new Error('upstream said no'), { status: 401 });
    expect(toErrorResponse(error, true).status).toBe(500);
  });

  it('turns a bad percent-encoding in the path into a 400', () => {
    const error = Object.assign(new URIError('URI malformed'), { status: 400 });
    expect(toErrorResponse(error, true)).toMatchObject({
      status: 400,
      body: { error: { code: 'VALIDATION_ERROR' } },
    });
  });
});
