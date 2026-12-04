import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectButtonModule } from 'primeng/selectbutton';

import type { LocatedBy } from '../core/api/models';
import { PointMap, type Point } from './point-map';

const OPTIONS: { value: LocatedBy; label: string }[] = [
  { value: 'address', label: 'Look the address up' },
  { value: 'map', label: 'Set the point on the map' },
];

let nextId = 0;

/**
 * How an address is put on the map: looked up when it is saved, or at a point the dispatcher
 * sets on the map (when the lookup cannot find the address, or finds the wrong place). Either
 * can be switched to the other, and switching removes the point: the address replaces it, and
 * a new one starts from a click. For a customer's address and for a job's own address.
 */
@Component({
  selector: 'app-locating',
  imports: [FormsModule, SelectButtonModule, PointMap],
  template: `
    <div class="flex flex-col gap-1.5">
      <span [id]="headingId" class="text-sm font-medium text-color">{{ heading() }}</span>
      <p-selectbutton
        [ngModel]="locatedBy()"
        (onChange)="switchTo($event.value)"
        [options]="options"
        optionLabel="label"
        optionValue="value"
        [allowEmpty]="false"
        [ariaLabelledBy]="headingId"
        data-testid="locating"
      />
      @if (locatedBy() === 'address') {
        <small class="text-muted-color" data-testid="address-lookup">{{ lookupHint() }}</small>
      } @else {
        <div class="flex flex-col gap-1.5" data-testid="point-picker">
          <app-point-map
            class="block h-64"
            [(point)]="point"
            [near]="near()"
            [pickable]="true"
            [label]="mapLabel()"
          />
          <small class="text-muted-color" data-testid="picked-point">
            @if (point(); as picked) {
              {{ picked.lat }}, {{ picked.lng }}. Click elsewhere to move it.
            } @else {
              Click on the map where it is.
            }
          </small>
        </div>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Locating {
  readonly locatedBy = model<LocatedBy>('address');
  /** The point set on the map; only ever set while locating by the map. */
  readonly point = model<Point | null>(null);
  /** Where the map opens before a point is set, such as where the address was before. */
  readonly near = input<Point | null>(null);
  /** Whether the saved point was set on the map: switching to the lookup removes it. */
  readonly setOnMapBefore = input(false);
  /** e.g. "Where the customer is on the map" */
  readonly heading = input.required<string>();
  /** For screen readers, e.g. "Map: click where the customer is" */
  readonly mapLabel = input.required<string>();
  /** The dispatcher switched between the two, and the point is gone. */
  readonly switched = output<LocatedBy>();

  protected readonly options = OPTIONS;
  protected readonly headingId = `locating-${nextId++}`;
  protected readonly lookupHint = computed(() =>
    this.setOnMapBefore()
      ? 'The point set on the map is removed: the address is looked up when you save.'
      : 'The address is looked up on the map when you save.',
  );

  protected switchTo(how: LocatedBy): void {
    this.locatedBy.set(how);
    this.point.set(null);
    this.switched.emit(how);
  }
}
