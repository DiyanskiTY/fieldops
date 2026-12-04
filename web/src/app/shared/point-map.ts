import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { circleMarker, latLng, type CircleMarker, type Map as LeafletMap } from 'leaflet';

import { createMap } from './leaflet-map';

export interface Point {
  lat: number;
  lng: number;
}

/** Six decimals of a degree are about 10 cm: more would only be noise. */
const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;

/** How close a map shows a point it moves to. */
const POINT_ZOOM = 16;

/**
 * A small map with one point on it, such as where a customer is. A point that changes to
 * somewhere off the map is brought into view. When `pickable`, a click on the map sets the
 * point (a customer's location the address lookup missed). Its height comes from the host
 * element's class.
 */
@Component({
  selector: 'app-point-map',
  template: `<div
    #map
    class="isolate h-full rounded-border border border-surface"
    [attr.role]="pickable() ? 'application' : 'region'"
    [attr.aria-label]="label()"
  ></div>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PointMap {
  readonly point = model<Point | null>(null);
  /** Where the map opens while there is no point, such as where the customer was before. */
  readonly near = input<Point | null>(null);
  readonly pickable = input(false);
  /** What the map shows, for screen readers, e.g. "Map: click where the customer is". */
  readonly label = input.required<string>();

  private readonly element = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly map = signal<LeafletMap | null>(null);
  private pin: CircleMarker | null = null;

  constructor() {
    afterNextRender(() => {
      const start = this.point() ?? this.near();
      const map = createMap(
        this.element().nativeElement,
        start ? [start.lat, start.lng] : undefined,
        start ? POINT_ZOOM : undefined,
        // Scrolling the page over a map that only shows a point must not zoom it.
        { scrollWheelZoom: this.pickable() },
      );
      map.on('click', (event) => {
        if (this.pickable()) {
          this.point.set({ lat: round(event.latlng.lat), lng: round(event.latlng.lng) });
        }
      });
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
        return;
      }
      const where = latLng(point.lat, point.lng);
      if (this.pin) this.pin.setLatLng(where);
      else this.pin = circleMarker(where, PIN_STYLE).addTo(map);
      if (!map.getBounds().contains(where)) map.setView(where, Math.max(map.getZoom(), POINT_ZOOM));
    });
    inject(DestroyRef).onDestroy(() => this.map()?.remove());
  }
}

const PIN_STYLE = { radius: 9, color: '#ffffff', weight: 2, fillColor: '#1d4ed8', fillOpacity: 1 };
