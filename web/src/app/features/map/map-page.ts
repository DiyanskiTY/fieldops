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
  type Map as LeafletMap,
  type Marker,
} from 'leaflet';

import { DispatchStore, NOW } from '../../core/dispatch/dispatch-store';
import { createMap } from '../../shared/leaflet-map';
import { formatDay } from '../../shared/format';
import { STATUS_COLORS, STATUS_LABELS } from '../../shared/job-labels';
import { BOARD_STATUSES } from '../board/board-columns';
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
    const seen = new Set<number>();
    for (const pin of pins) {
      seen.add(pin.id);
      const style = {
        radius: 9,
        color: '#ffffff',
        weight: 2,
        fillColor: pin.color,
        fillOpacity: 1,
      };
      const tooltip = textOnly(`${pin.label} · ${STATUS_LABELS[pin.status]}`);
      const layer = this.jobLayers.get(pin.id);
      if (layer) {
        layer.setLatLng([pin.lat, pin.lng]).setStyle(style).setTooltipContent(tooltip);
      } else {
        const created = circleMarker([pin.lat, pin.lng], style)
          .bindTooltip(tooltip)
          .on('click', () => void this.router.navigate(['/jobs', pin.id]))
          .addTo(map);
        this.jobLayers.set(pin.id, created);
      }
    }
    for (const [id, layer] of this.jobLayers) {
      if (!seen.has(id)) {
        layer.remove();
        this.jobLayers.delete(id);
      }
    }
    if (!this.fitted && pins.length > 0) {
      this.fitted = true;
      map.fitBounds(latLngBounds(pins.map((pin) => [pin.lat, pin.lng])), {
        padding: [40, 40],
        maxZoom: 15,
      });
    }
  }

  private drawTechnicians(map: LeafletMap, markers: TechnicianMarker[]): void {
    const seen = new Set<number>();
    for (const found of markers) {
      seen.add(found.id);
      const icon = technicianIcon(found);
      const tooltip = textOnly(`${found.name} · ${this.minutesAgoLabel(found)}`);
      const layer = this.technicianLayers.get(found.id);
      if (layer) {
        layer.setLatLng([found.lat, found.lng]).setIcon(icon).setTooltipContent(tooltip);
      } else {
        const created = marker([found.lat, found.lng], {
          icon,
          zIndexOffset: 1000,
          keyboard: false,
        })
          .bindTooltip(tooltip)
          .addTo(map);
        this.technicianLayers.set(found.id, created);
      }
    }
    for (const [id, layer] of this.technicianLayers) {
      if (!seen.has(id)) {
        layer.remove();
        this.technicianLayers.delete(id);
      }
    }
  }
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
