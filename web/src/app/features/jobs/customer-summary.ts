import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { Customer } from '../../core/api/models';
import { PointMap } from '../../shared/point-map';

/**
 * The customer chosen for a job, so that a namesake is not taken for them: their address, how
 * to reach them, and where they are on the map. Says when the report cannot be emailed.
 */
@Component({
  selector: 'app-customer-summary',
  imports: [PointMap],
  template: `
    <section
      aria-labelledby="customer-summary-heading"
      class="flex flex-col gap-3 rounded-border border border-surface bg-surface-50 p-4"
      data-testid="customer-summary"
    >
      <div>
        <h2
          id="customer-summary-heading"
          class="text-xs font-semibold tracking-wide text-muted-color uppercase"
        >
          Customer
        </h2>
        <p class="font-semibold text-color" data-testid="customer-name">{{ customer().name }}</p>
      </div>
      <dl class="flex flex-col gap-2 text-sm">
        <div>
          <dt class="text-xs text-muted-color">Address</dt>
          <dd class="text-color">{{ customer().address }}</dd>
        </div>
        <div>
          <dt class="text-xs text-muted-color">Phone</dt>
          <dd data-testid="customer-phone">
            @if (customer().phone; as phone) {
              <a [href]="'tel:' + phone" class="text-primary hover:underline">{{ phone }}</a>
            } @else {
              <span class="text-muted-color">None</span>
            }
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted-color">Email</dt>
          <dd data-testid="customer-email">
            @if (customer().email; as email) {
              <a [href]="'mailto:' + email" class="break-all text-primary hover:underline">{{
                email
              }}</a>
            } @else {
              <span class="text-amber-700">None, so the report cannot be emailed</span>
            }
          </dd>
        </div>
      </dl>
      <app-point-map class="block h-40" [point]="point()" [label]="mapLabel()" />
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerSummary {
  readonly customer = input.required<Customer>();

  protected readonly point = computed(() => ({
    lat: this.customer().lat,
    lng: this.customer().lng,
  }));
  protected readonly mapLabel = computed(() => `Map: where ${this.customer().name} is`);
}
