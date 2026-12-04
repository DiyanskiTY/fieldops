import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  circleMarker,
  divIcon,
  latLngBounds,
  marker,
  type CircleMarker,
  type CircleMarkerOptions,
  type Map as LeafletMap,
  type Marker,
} from 'leaflet';

import { NOW } from '../../core/clock';
import { DispatchStore } from '../../core/dispatch/dispatch-store';
import { formatDay } from '../../shared/format';
import { BOARD_STATUSES, STATUS_COLORS, STATUS_LABELS } from '../../shared/job-labels';
import { createMap, syncLayers } from '../../shared/leaflet-map';
import { jobPin, technicianMarker, type JobPin, type TechnicianMarker } from './map-markers';

/** How often "x min ago" and the faded markers are brought up to date. */
const TICK_MS = 30_000;

/**
 * The day on the map: a pin per job at its customer, coloured by status, and a marker per
 * technician on shift that moves as their phone reports. Both come from DispatchStore, so the
 * map changes live with the board. Cancelled jobs are left off.
 */
@Component({
  selector: 'app-map-page',
  imports: [RouterLink],
  templateUrl: './map-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MapPage {
  protected readonly store = inject(DispatchStore);
  private readonly router = inject(Router);
  private readonly clock = inject(NOW);
  private readonly mapElement = viewChild.required<ElementRef<HTMLElement>>('map');

  private readonly now = signal(this.clock());
  private readonly map = signal<LeafletMap | null>(null);
  private readonly jobLayers = new Map<number, CircleMarker>();
  private readonly technicianLayers = new Map<number, Marker>();
  private fitted = false;

  protected readonly dayLabel = computed(() => formatDay(this.store.day()));
  protected readonly pins = computed(() =>
    this.store
      .jobs()
      .filter((job) => job.status !== 'cancelled')
      .map(jobPin),
  );
  protected readonly markers = computed(() =>
    this.store
      .technicians()
      .map((technician) => technicianMarker(technician, this.now()))
      .filter((found): found is TechnicianMarker => found !== null),
  );
  protected readonly offShift = computed(() =>
    this.store.technicians().filter((technician) => !technician.onShift),
  );
  /** The statuses on the map: every one but cancelled, as on the board. */
  protected readonly legend = BOARD_STATUSES.map((status) => ({
    label: STATUS_LABELS[status],
    color: STATUS_COLORS[status],
  }));

  constructor() {
    afterNextRender(() => this.map.set(createMap(this.mapElement().nativeElement)));
    effect(() => {
      const map = this.map();
      if (map) this.drawJobs(map, this.pins());
    });
    effect(() => {
      const map = this.map();
      if (map) this.drawTechnicians(map, this.markers());
    });
    const timer = setInterval(() => this.now.set(this.clock()), TICK_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.map()?.remove();
    });
  }

  protected minutesAgoLabel(found: TechnicianMarker): string {
    return found.minutesAgo === 0 ? 'now' : `${found.minutesAgo} min ago`;
  }

  /** Centres the map on a technician from the list. */
  protected showTechnician(found: TechnicianMarker): void {
    this.map()?.setView([found.lat, found.lng], 15);
    this.technicianLayers.get(found.id)?.openTooltip();
  }

  private drawJobs(map: LeafletMap, pins: JobPin[]): void {
    syncLayers(map, this.jobLayers, pins, {
      create: (pin) =>
        circleMarker([pin.lat, pin.lng], pinStyle(pin))
          .bindTooltip(pinTooltip(pin))
          .on('click', () => void this.router.navigate(['/jobs', pin.id])),
      update: (layer, pin) =>
        layer
          .setLatLng([pin.lat, pin.lng])
          .setStyle(pinStyle(pin))
          .setTooltipContent(pinTooltip(pin)),
    });
    if (!this.fitted && pins.length > 0) {
      this.fitted = true;
      map.fitBounds(latLngBounds(pins.map((pin) => [pin.lat, pin.lng])), {
        padding: [40, 40],
        maxZoom: 15,
      });
    }
  }

  private drawTechnicians(map: LeafletMap, markers: TechnicianMarker[]): void {
    const tooltip = (found: TechnicianMarker) =>
      textOnly(`${found.name} · ${this.minutesAgoLabel(found)}`);
    syncLayers(map, this.technicianLayers, markers, {
      create: (found) =>
        marker([found.lat, found.lng], {
          icon: technicianIcon(found),
          zIndexOffset: 1000,
          keyboard: false,
        }).bindTooltip(tooltip(found)),
      update: (layer, found) =>
        layer
          .setLatLng([found.lat, found.lng])
          .setIcon(technicianIcon(found))
          .setTooltipContent(tooltip(found)),
    });
  }
}

/** A job's pin: a dot in the colour of its status. */
function pinStyle(pin: JobPin): CircleMarkerOptions {
  return { radius: 9, color: '#ffffff', weight: 2, fillColor: pin.color, fillOpacity: 1 };
}

function pinTooltip(pin: JobPin): HTMLElement {
  return textOnly(`${pin.label} · ${STATUS_LABELS[pin.status]}`);
}

/** A round badge with the initials; built as an element, so a name is never parsed as HTML. */
function technicianIcon(found: TechnicianMarker) {
  const badge = document.createElement('span');
  badge.className = found.stale
    ? 'technician-marker technician-marker--stale'
    : 'technician-marker';
  badge.textContent = found.initials;
  return divIcon({ html: badge, className: '', iconSize: [34, 34], iconAnchor: [17, 17] });
}

/** Tooltip content as text: Leaflet would parse a string as HTML, and names come from users. */
function textOnly(text: string): HTMLElement {
  const element = document.createElement('span');
  element.textContent = text;
  return element;
}
