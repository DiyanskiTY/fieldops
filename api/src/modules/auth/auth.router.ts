import { Router, type RequestHandler } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import { HttpError } from '../../lib/http-error.js';
import { verifyPassword } from '../../lib/password.js';
import { text } from '../../lib/fields.js';
import { parseBody } from '../../lib/request.js';
import { currentUser } from './require-auth.js';
import { BEARER_CHALLENGE, type TokenService } from './tokens.js';
import type { UserRow } from '../../db/types.js';
import { activeUsers, normalizeEmail, toUserDto, type UserDto } from './users.js';

/**
 * A valid scrypt hash of a throw-away password, with the parameters hashPassword() uses.
 * A login with an unknown email is checked against it, so it costs the same scrypt run as
 * a wrong password and the response time does not reveal which emails exist.
 */
const DUMMY_PASSWORD_HASH =
  '$scrypt$ln=15,r=8,p=3$ofPLtdzpKUIy+kT3Z7dFLQ$Z8HxeIJF+gDSlH3suxRDI34MUD4MyEq1l6KPI8bGsBg';

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  /** Token lifetime in seconds. */
  expiresIn: number;
  user: UserDto;
}

/** A signed-in user's token and account, as /auth/login and /auth/demo answer. */
export async function loginResponse(tokens: TokenService, user: UserRow): Promise<LoginResponse> {
  const { token, expiresIn } = await tokens.sign({ userId: user.id, role: user.role });
  return { accessToken: token, tokenType: 'Bearer', expiresIn, user: toUserDto(user) };
}

const PASSWORD_LENGTH = { error: 'must be 1 to 1024 characters' };

export const LoginRequest = z.strictObject({
  email: text(255),
  // Never trimmed: spaces may be part of a password.
  password: z
    .string({ error: 'must be a string' })
    .min(1, PASSWORD_LENGTH)
    .max(1024, PASSWORD_LENGTH),
});

export interface AuthRouterDeps {
  db: Knex;
  tokens: TokenService;
  requireAuth: RequestHandler;
  loginRateLimiter: RequestHandler;
}

/** POST /auth/login (public, rate limited) and GET /auth/me. */
export function createAuthRouter({
  db,
  tokens,
  requireAuth,
  loginRateLimiter,
}: AuthRouterDeps): Router {
  const router = Router();

  router.post('/auth/login', loginRateLimiter, async (req, res) => {
    const { email, password } = parseBody(req, LoginRequest);
    const user = await activeUsers(db)
      .where({ email: normalizeEmail(email) })
      .first();
    // Always one scrypt run, whether or not the account exists.
    const passwordOk = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
    if (!user || !passwordOk) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect', {
        headers: { 'WWW-Authenticate': BEARER_CHALLENGE },
      });
    }
    res.set('Cache-Control', 'no-store').json(await loginResponse(tokens, user));
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: currentUser(req) });
  });

  return router;
}
