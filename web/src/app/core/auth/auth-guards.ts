import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import type { UserRole } from '../api/models';
import { AuthSession } from './auth-session';

export const HOME_URL = '/board';
/** Where a technician who signs in on the dashboard is sent: their work is in the app. */
export const TECHNICIAN_URL = '/use-the-app';

export function homeFor(role: UserRole): string {
  return role === 'dispatcher' ? HOME_URL : TECHNICIAN_URL;
}

/** Pages behind the login: a signed-out user goes to /login and comes back afterwards. */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthSession).isAuthenticated() ||
  inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

/**
 * The dashboard itself: dispatchers only. A technician is sent to TECHNICIAN_URL; the API
 * refuses their dashboard calls anyway (403), this only spares them a page of errors.
 */
export const dispatcherGuard: CanActivateFn = () =>
  inject(AuthSession).user()?.role === 'dispatcher' || inject(Router).parseUrl(TECHNICIAN_URL);

/** The login page: a signed-in user goes to their home page. */
export const guestGuard: CanActivateFn = () => {
  const user = inject(AuthSession).user();
  return user === null || inject(Router).parseUrl(homeFor(user.role));
};

/**
 * A return URL from the query string, accepted only as a path inside this app. Anything else
 * (another origin, a protocol-relative "//host", the login page itself) falls back to home, so
 * the login page cannot be used to send someone to another site.
 */
export function safeReturnUrl(url: string | null): string {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) {
    return HOME_URL;
  }
  if (url === '/login' || url.startsWith('/login?') || url.startsWith('/login/')) {
    return HOME_URL;
  }
  return url;
}
