import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { authInterceptor } from './auth-interceptor';
import { AUTH_STORAGE_KEY, AuthSession } from './auth-session';

const UNAUTHORIZED = { status: 401, statusText: 'Unauthorized' };
const UNAUTHORIZED_BODY = { error: { code: 'UNAUTHORIZED', message: 'The session has ended' } };

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({
        accessToken: 'token-1',
        expiresAt: Date.now() + 60 * 60_000,
        user: {
          id: 1,
          name: 'Maria Petrova',
          email: 'dispatcher@fieldops.local',
          role: 'dispatcher',
        },
      }),
    );
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    backend.verify();
    localStorage.clear();
  });

  const fail = () => ({ error: () => undefined });

  it('sends the token with API calls, but not with the login or to other hosts', () => {
    http.get('/api/jobs').subscribe();
    http.post('/api/auth/login', {}).subscribe();
    http.get('https://tile.openstreetmap.org/1/1/1.png').subscribe();
    expect(backend.expectOne('/api/jobs').request.headers.get('Authorization')).toBe(
      'Bearer token-1',
    );
    expect(backend.expectOne('/api/auth/login').request.headers.has('Authorization')).toBe(false);
    expect(
      backend
        .expectOne('https://tile.openstreetmap.org/1/1/1.png')
        .request.headers.has('Authorization'),
    ).toBe(false);
  });

  it('ends the session on a 401 and sends the user to sign in, once for several calls', () => {
    http.get('/api/jobs').subscribe(fail());
    http.get('/api/technicians').subscribe(fail());
    backend.expectOne('/api/jobs').flush(UNAUTHORIZED_BODY, UNAUTHORIZED);
    backend.expectOne('/api/technicians').flush(UNAUTHORIZED_BODY, UNAUTHORIZED);

    expect(TestBed.inject(AuthSession).isAuthenticated()).toBe(false);
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/', reason: 'expired' },
    });
  });

  it('leaves the session alone when the login itself answers 401', () => {
    http.post('/api/auth/login', {}).subscribe(fail());
    backend
      .expectOne('/api/auth/login')
      .flush(
        { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password' } },
        UNAUTHORIZED,
      );
    expect(TestBed.inject(AuthSession).isAuthenticated()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });
});
