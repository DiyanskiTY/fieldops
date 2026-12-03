import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import type { User } from '../api/models';
import { authGuard, dispatcherGuard, guestGuard, safeReturnUrl } from './auth-guards';
import { AuthSession } from './auth-session';

@Component({ template: 'page', changeDetection: ChangeDetectionStrategy.OnPush })
class BlankPage {}

const DISPATCHER: User = { id: 1, name: 'Desislava', email: 'd@x.bg', role: 'dispatcher' };
const TECHNICIAN: User = { id: 2, name: 'Georgi', email: 'g@x.bg', role: 'technician' };

describe('auth guards', () => {
  let user: User | null;

  beforeEach(() => {
    user = null;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', component: BlankPage, canActivate: [guestGuard] },
          { path: 'use-the-app', component: BlankPage, canActivate: [authGuard] },
          {
            path: '',
            canActivate: [authGuard, dispatcherGuard],
            canActivateChild: [authGuard, dispatcherGuard],
            children: [
              { path: 'board', component: BlankPage },
              { path: 'jobs/:id', component: BlankPage },
            ],
          },
        ]),
        {
          provide: AuthSession,
          useValue: { isAuthenticated: () => user !== null, user: () => user },
        },
      ],
    });
  });

  async function go(url: string): Promise<string> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return TestBed.inject(Router).url;
  }

  it('sends a signed-out user to the login page with the URL they wanted', async () => {
    expect(await go('/jobs/12?tab=history')).toBe('/login?returnUrl=%2Fjobs%2F12%3Ftab%3Dhistory');
  });

  it('lets a dispatcher in', async () => {
    user = DISPATCHER;
    expect(await go('/jobs/12')).toBe('/jobs/12');
  });

  it('sends a technician to the "use the app" page', async () => {
    user = TECHNICIAN;
    expect(await go('/board')).toBe('/use-the-app');
  });

  it('sends a signed-in dispatcher from the login page to the board', async () => {
    user = DISPATCHER;
    expect(await go('/login')).toBe('/board');
  });

  it('sends a signed-in technician from the login page to the "use the app" page', async () => {
    user = TECHNICIAN;
    expect(await go('/login')).toBe('/use-the-app');
  });

  it('shows the login page when signed out', async () => {
    expect(await go('/login')).toBe('/login');
  });

  it('keeps the "use the app" page behind the login', async () => {
    expect(await go('/use-the-app')).toBe('/login?returnUrl=%2Fuse-the-app');
  });
});

describe('safeReturnUrl', () => {
  it.each([
    ['/jobs/12', '/jobs/12'],
    ['/map', '/map'],
    [null, '/board'],
    ['', '/board'],
    ['https://evil.example/', '/board'],
    ['//evil.example/', '/board'],
    ['/\\evil.example', '/board'],
    ['/login?returnUrl=/map', '/board'],
    ['board', '/board'],
  ])('%j → %s', (input, expected) => {
    expect(safeReturnUrl(input)).toBe(expected);
  });
});
