import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { circleMarker, type CircleMarker, type Map as LeafletMap } from 'leaflet';

import { createMap } from './leaflet-map';

export interface Point {
  lat: number;
  lng: number;
}

/** Six decimals of a degree are about 10 cm: more would only be noise. */
const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

/** A small map where a click sets the point (a customer's location the address lookup missed). */
@Component({
  selector: 'app-point-picker',
  template: `<div
    #map
    class="isolate h-64 rounded-border border border-surface"
    role="application"
    aria-label="Map: click where the customer is"
  ></div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PointPicker {
  readonly point = model<Point | null>(null);

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly map = signal<LeafletMap | null>(null);
  private pin: CircleMarker | null = null;

  constructor() {
    afterNextRender(() => {
      const start = this.point();
      const map = createMap(
        this.element().nativeElement,
        start ? [start.lat, start.lng] : undefined,
        start ? 16 : undefined,
      );
      map.on('click', (event) =>
        this.point.set({ lat: round(event.latlng.lat), lng: round(event.latlng.lng) }),
      );
      // In a dialog the map is drawn while the dialog still grows: measure again once it is open.
      setTimeout(() => map.invalidateSize(), 250);
      this.map.set(map);
    });
    effect(() => {
      const map = this.map();
      const point = this.point();
      if (!map) return;
      if (point === null) {
        this.pin?.remove();
        this.pin = null;
      } else if (this.pin) {
        this.pin.setLatLng([point.lat, point.lng]);
      } else {
        this.pin = circleMarker([point.lat, point.lng], {
          radius: 9,
          color: '#ffffff',
          weight: 2,
          fillColor: '#1d4ed8',
          fillOpacity: 1,
        }).addTo(map);
      }
    });
    inject(DestroyRef).onDestroy(() => this.map()?.remove());
  }
}
