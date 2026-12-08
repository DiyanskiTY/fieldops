import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { catchError, finalize, Observable, of } from 'rxjs';

import { toApiError } from '../../core/api/api-error';
import type { ClientConfig, User } from '../../core/api/models';
import { homeFor, safeReturnUrl } from '../../core/auth/auth-guards';
import { AuthSession } from '../../core/auth/auth-session';
import { BrandMark } from '../../shared/brand-mark';

export const CLIENT_CONFIG_URL = '/api/client-config';

/** The demo accounts the API signs in without a password, where it offers that (GET /client-config). */
const DEMO_ROLES = [
  { label: 'Dispatcher', role: 'dispatcher' },
  { label: 'Technician', role: 'technician' },
] as const;

/** Sign-in form, outside the dispatcher's layout. */
@Component({
  selector: 'app-login-page',
  imports: [
    ReactiveFormsModule,
    ButtonModule,
    InputTextModule,
    MessageModule,
    PasswordModule,
    BrandMark,
  ],
  templateUrl: './login-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly session = inject(AuthSession);
  private readonly router = inject(Router);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  /** Null until the API answers, and when it cannot: then no demo sign-in is offered. */
  protected readonly clientConfig = toSignal(
    inject(HttpClient)
      .get<ClientConfig>(CLIENT_CONFIG_URL)
      .pipe(catchError(() => of(null))),
    { initialValue: null },
  );
  protected readonly demoRoles = DEMO_ROLES;
  protected readonly submitting = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly sessionEnded = computed(() => this.query().get('reason') === 'expired');

  protected showError(control: 'email' | 'password'): boolean {
    return this.submitted() && this.form.controls[control].invalid;
  }

  protected tryAs(role: (typeof DEMO_ROLES)[number]['role']): void {
    if (!this.submitting()) {
      this.signIn(this.session.loginAsDemo(role));
    }
  }

  protected submit(): void {
    this.submitted.set(true);
    if (this.form.invalid || this.submitting()) {
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.signIn(this.session.login(email, password));
  }

  private signIn(user: Observable<User>): void {
    this.submitting.set(true);
    this.error.set(null);
    user.pipe(finalize(() => this.submitting.set(false))).subscribe({
      next: (user) => void this.router.navigateByUrl(this.destinationFor(user)),
      error: (error: unknown) => this.error.set(describeLoginError(error)),
    });
  }

  /** Back to the page that sent them here, or their home page. */
  private destinationFor(user: User): string {
    const returnUrl = this.query().get('returnUrl');
    return returnUrl ? safeReturnUrl(returnUrl) : homeFor(user.role);
  }
}

function describeLoginError(error: unknown): string {
  const { message, retryAfterSeconds } = toApiError(error);
  if (retryAfterSeconds === null) {
    return message;
  }
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `${message}. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}
