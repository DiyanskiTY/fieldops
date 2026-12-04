import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ButtonModule } from 'primeng/button';

import { NOW } from '../core/clock';
import { DispatchStore, startOfDay } from '../core/dispatch/dispatch-store';
import { formatDay } from './format';

/**
 * The day the board and the map show, with arrows to the day before and after and a way back
 * to today. The day is DispatchStore's, so both pages always show the same one.
 */
@Component({
  selector: 'app-day-switcher',
  imports: [ButtonModule],
  template: `
    <div class="flex items-center gap-1" role="group" aria-label="Day">
      <p-button
        icon="pi pi-chevron-left"
        ariaLabel="Previous day"
        [text]="true"
        severity="secondary"
        size="small"
        data-testid="previous-day"
        (onClick)="moveDay(-1)"
      />
      <span
        class="min-w-56 text-center text-sm font-medium text-color"
        data-testid="day"
        aria-live="polite"
      >
        {{ dayLabel() }}
      </span>
      <p-button
        icon="pi pi-chevron-right"
        ariaLabel="Next day"
        [text]="true"
        severity="secondary"
        size="small"
        data-testid="next-day"
        (onClick)="moveDay(1)"
      />
      @if (!isToday()) {
        <p-button
          label="Today"
          [text]="true"
          size="small"
          data-testid="today"
          (onClick)="showToday()"
        />
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DaySwitcher {
  private readonly store = inject(DispatchStore);
  private readonly now = inject(NOW);

  protected readonly dayLabel = computed(() => formatDay(this.store.day()));
  protected readonly isToday = computed(
    () => this.store.day().getTime() === startOfDay(this.now()).getTime(),
  );

  protected moveDay(days: number): void {
    const day = this.store.day();
    this.store.showDay(new Date(day.getFullYear(), day.getMonth(), day.getDate() + days));
  }

  protected showToday(): void {
    this.store.showDay(this.now());
  }
}
