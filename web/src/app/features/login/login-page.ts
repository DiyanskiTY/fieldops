import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  isDevMode,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { PasswordModule } from 'primeng/password';
import { finalize } from 'rxjs';

import { toApiError } from '../../core/api/api-error';
import type { User } from '../../core/api/models';
import { homeFor, safeReturnUrl } from '../../core/auth/auth-guards';
import { AuthSession } from '../../core/auth/auth-session';
import { BrandMark } from '../../shared/brand-mark';

export interface DemoAccount {
  label: string;
  email: string;
}

/** The accounts of the demo data (npm run db:seed in api/), offered in development builds only. */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { label: 'Dispatcher', email: 'dispatcher@fieldops.local' },
  { label: 'Technician', email: 'tech1@fieldops.local' },
];
/** The seed's default SEED_DEMO_PASSWORD. */
export const DEMO_PASSWORD = 'demo1234';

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

  protected readonly demoAccounts = isDevMode() ? DEMO_ACCOUNTS : [];
  protected readonly submitting = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly sessionEnded = computed(() => this.query().get('reason') === 'expired');

  protected showError(control: 'email' | 'password'): boolean {
    return this.submitted() && this.form.controls[control].invalid;
  }

  protected signInAs(account: DemoAccount): void {
    this.form.setValue({ email: account.email, password: DEMO_PASSWORD });
    this.submit();
  }

  protected submit(): void {
    this.submitted.set(true);
    if (this.form.invalid || this.submitting()) {
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.submitting.set(true);
    this.error.set(null);
    this.session
      .login(email, password)
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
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
