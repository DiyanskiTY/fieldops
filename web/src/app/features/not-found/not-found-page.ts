import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, ButtonModule],
  template: `
    <section class="mx-auto mt-16 max-w-md text-center" aria-labelledby="not-found-heading">
      <p class="mb-2 text-sm font-medium text-primary">404</p>
      <h1 id="not-found-heading" class="mb-2 text-2xl font-semibold text-color">Page not found</h1>
      <p class="mb-6 text-muted-color">There is nothing at this address.</p>
      <p-button routerLink="/board" label="Back to the board" icon="pi pi-arrow-left" />
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundPage {}
