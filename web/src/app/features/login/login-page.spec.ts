import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import type { ClientConfig, LoginResponse } from '../../core/api/models';
import { homeFor } from '../../core/auth/auth-guards';
import { AuthSession } from '../../core/auth/auth-session';
import { LoginPage } from './login-page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const signedIn = (role: 'dispatcher' | 'technician'): LoginResponse => ({
  accessToken: 'token',
  tokenType: 'Bearer',
  expiresIn: 3600,
  user: { id: 1, name: 'Maria Petrova', email: `${role}@fieldops.local`, role },
});

describe('LoginPage', () => {
  let fixture: ComponentFixture<LoginPage>;
  let http: HttpTestingController;
  let navigateByUrl: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  /** The page, once the API has said what this deployment offers. */
  async function open(config: ClientConfig): Promise<void> {
    fixture = TestBed.createComponent(LoginPage);
    http.expectOne('/api/client-config').flush(config);
    await settle();
    await fixture.whenStable();
  }

  const byTestId = (id: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(`[data-testid="${id}"]`);

  const demoButtons = (): HTMLButtonElement[] => [
    ...fixture.nativeElement.querySelectorAll('[data-testid="demo-accounts"] button'),
  ];

  async function tryAs(label: string, answer: LoginResponse | null, status = 200): Promise<void> {
    demoButtons()
      .find((button) => button.textContent?.trim() === label)
      ?.click();
    const request = http.expectOne('/api/auth/demo');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ role: label.toLowerCase() });
    request.flush(answer ?? { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many' } }, {
      status,
      statusText: status === 200 ? 'OK' : 'Too Many Requests',
    });
    await settle();
    await fixture.whenStable();
  }

  it('offers no demo sign-in where the API has none, and no password is anywhere to use', async () => {
    await open({ demoMode: false, demoLogin: false });
    expect(byTestId('demo-accounts')).toBeNull();
    expect(byTestId('demo-notice')).toBeNull();
  });

  it('signs a visitor in as the demo dispatcher and opens the board', async () => {
    await open({ demoMode: true, demoLogin: true });
    expect(demoButtons().map((button) => button.textContent?.trim())).toEqual([
      'Dispatcher',
      'Technician',
    ]);
    expect(byTestId('demo-notice')?.textContent).toContain('made-up');

    await tryAs('Dispatcher', signedIn('dispatcher'));
    expect(TestBed.inject(AuthSession).user()?.role).toBe('dispatcher');
    expect(navigateByUrl).toHaveBeenCalledWith(homeFor('dispatcher'));
  });

  it('sends the demo technician to the page about the app', async () => {
    await open({ demoMode: true, demoLogin: true });
    await tryAs('Technician', signedIn('technician'));
    expect(navigateByUrl).toHaveBeenCalledWith(homeFor('technician'));
  });

  it('offers the demo sign-in in development too, without the demo notice', async () => {
    await open({ demoMode: false, demoLogin: true });
    expect(demoButtons()).toHaveLength(2);
    expect(byTestId('demo-notice')).toBeNull();
  });

  it('says why a demo sign-in was refused', async () => {
    await open({ demoMode: true, demoLogin: true });
    await tryAs('Dispatcher', null, 429);
    expect(byTestId('login-error')?.textContent).toContain('Too many');
    expect(TestBed.inject(AuthSession).isAuthenticated()).toBe(false);
  });
});
