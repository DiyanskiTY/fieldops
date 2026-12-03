import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, TitleStrategy, withComponentInputBinding } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';

import { routes } from './app.routes';
import { AppTitleStrategy } from './core/app-title-strategy';
import { authInterceptor } from './core/auth/auth-interceptor';
import { AppPreset } from './core/theme/app-preset';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([authInterceptor])),
    // Route parameters arrive as component inputs (e.g. the job id of /jobs/:id).
    provideRouter(routes, withComponentInputBinding()),
    { provide: TitleStrategy, useClass: AppTitleStrategy },
    // App-wide toasts and confirmation dialogs, rendered once in the Shell.
    MessageService,
    ConfirmationService,
    providePrimeNG({
      theme: {
        // Aura in FieldOps blue, dark enough for WCAG AA contrast, see app-preset.ts.
        preset: AppPreset,
        options: {
          // Light only for now; the class is never set, see styles.css.
          darkModeSelector: '.app-dark',
          // Must match the @layer statement at the top of styles.css.
          cssLayer: { name: 'primeng', order: 'theme, base, icons, primeng' },
        },
      },
    }),
  ],
};
