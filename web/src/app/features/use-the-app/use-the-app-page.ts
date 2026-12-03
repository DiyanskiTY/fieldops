import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonModule } from 'primeng/button';

import { AuthSession } from '../../core/auth/auth-session';
import { BrandMark } from '../../shared/brand-mark';

/** Where a technician lands on the dashboard: their work is in the Android app. */
@Component({
  selector: 'app-use-the-app-page',
  imports: [ButtonModule, BrandMark],
  template: `
    <main class="flex min-h-screen items-center justify-center px-4 py-12">
      <section
        aria-labelledby="use-the-app-heading"
        class="w-full max-w-md rounded-border border border-surface bg-surface-0 p-8 text-center shadow-sm"
      >
        <div class="mb-6 flex justify-center"><app-brand-mark [large]="true" /></div>
        <i class="pi pi-mobile mb-4 text-4xl text-primary" aria-hidden="true"></i>
        <h1 id="use-the-app-heading" class="mb-2 text-xl font-semibold text-color">
          Your jobs are in the FieldOps app
        </h1>
        <p class="mb-6 text-sm text-muted-color">
          Hi {{ user()?.name }}. This dashboard is for dispatchers. Sign in to the FieldOps app on
          your phone to see today's jobs, start your shift and complete jobs with the customer's
          signature.
        </p>
        <p-button
          label="Sign out"
          icon="pi pi-sign-out"
          severity="secondary"
          [outlined]="true"
          (onClick)="signOut()"
        />
      </section>
    </main>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UseTheAppPage {
  private readonly session = inject(AuthSession);
  private readonly router = inject(Router);
  protected readonly user = this.session.user;

  protected signOut(): void {
    this.session.end();
    void this.router.navigateByUrl('/login');
  }
}
