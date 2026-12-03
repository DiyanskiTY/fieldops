import type { Request, RequestHandler } from 'express';
import type { Knex } from 'knex';
import type { UserRole } from '../../db/types.js';
import { HttpError } from '../../lib/http-error.js';
import { BEARER_CHALLENGE, InvalidTokenError, type TokenService } from './tokens.js';
import { activeUsers, toUserDto, type UserDto } from './users.js';

/** The signed-in user of a request (set by requireAuth). */
export type AuthUser = UserDto;

const authenticatedUsers = new WeakMap<Request, AuthUser>();

export function unauthorized(message: string, invalidToken: boolean): HttpError {
  return new HttpError(401, 'UNAUTHORIZED', message, {
    headers: {
      'WWW-Authenticate': invalidToken
        ? `${BEARER_CHALLENGE}, error="invalid_token"`
        : BEARER_CHALLENGE,
    },
  });
}

/** The token from "Authorization: Bearer <token>", or undefined when there is none. */
export function bearerToken(header: string | undefined): string | undefined {
  const match = /^Bearer[ \t]+([A-Za-z0-9\-._~+/]+=*)[ \t]*$/i.exec(header ?? '');
  return match?.[1];
}

/**
 * Resolves a token to its active user, or throws 401. The role comes from the database,
 * so a changed role or a deactivated account applies at once. Shared by HTTP and Socket.IO.
 */
export function createAuthenticator(deps: { tokens: TokenService; db: Knex }) {
  return async function authenticate(token: string): Promise<AuthUser> {
    let userId: number;
    try {
      ({ userId } = await deps.tokens.verify(token));
    } catch (error) {
      if (error instanceof InvalidTokenError) throw unauthorized(error.message, true);
      throw error;
    }
    const user = await activeUsers(deps.db).where({ id: userId }).first();
    if (!user) throw unauthorized('The account of this token is not active', true);
    return toUserDto(user);
  };
}
export type Authenticate = ReturnType<typeof createAuthenticator>;

/** 401 UNAUTHORIZED unless the request carries a valid token of an active user. */
export function createRequireAuth(authenticate: Authenticate): RequestHandler {
  return async (req, _res, next) => {
    const header = req.headers.authorization;
    if (header === undefined || header.trim() === '') {
      throw unauthorized('Authentication required: send "Authorization: Bearer <token>"', false);
    }
    const token = bearerToken(header);
    if (!token) throw unauthorized('Authorization header must be "Bearer <token>"', true);
    authenticatedUsers.set(req, await authenticate(token));
    next();
  };
}

/** The signed-in user. Only valid behind requireAuth; anything else is a wiring bug. */
export function currentUser(req: Request): AuthUser {
  const user = authenticatedUsers.get(req);
  if (!user) throw new Error('currentUser() called on a route that is not behind requireAuth');
  return user;
}

/** 403 FORBIDDEN unless the signed-in user has the role. Use after requireAuth. */
export function requireRole(role: UserRole): RequestHandler {
  return (req, _res, next) => {
    if (currentUser(req).role !== role) {
      throw new HttpError(403, 'FORBIDDEN', `This action requires the ${role} role`);
    }
    next();
  };
}
