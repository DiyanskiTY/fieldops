import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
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
import { ButtonModule } from 'primeng/button';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';

import { NOW } from '../../core/clock';
import { DispatchStore } from '../../core/dispatch/dispatch-store';
import { OPENED_FROM_MAP } from '../../shared/back-link';
import { DaySwitcher } from '../../shared/day-switcher';
import { formatWindow } from '../../shared/format';
import {
  BOARD_STATUSES,
  PRIORITY_LABELS,
  PRIORITY_SEVERITY,
  STATUS_COLORS,
  STATUS_LABELS,
  STATUS_SEVERITY,
} from '../../shared/job-labels';
import { createMap, syncLayers } from '../../shared/leaflet-map';
import { jobPin, technicianMarker, type JobPin, type TechnicianMarker } from './map-markers';

/** How often "x min ago" and the faded markers are brought up to date. */
const TICK_MS = 30_000;

/** Room kept between a chosen pin and the card that shows its job, in pixels. */
const CARD_MARGIN_PX = 48;

/**
 * The day on the map: a pin per job at its customer, coloured by status, and a marker per
 * technician on shift that moves as their phone reports. Both come from DispatchStore, so the
 * map changes live with the board, and shows the same day. Cancelled jobs are left off. On
 * another day, the map fits that day's pins once they have loaded.
 *
 * A click on a pin shows its job in a card over the map, without leaving it; the card follows
 * the job live and links to its page. A click on the map, the card's close button, Escape or
 * another day closes it.
 */
@Component({
  selector: 'app-map-page',
  imports: [RouterLink, ButtonModule, MessageModule, TagModule, DaySwitcher],
  templateUrl: './map-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closeJob()' },
})
export class MapPage {
  protected readonly store = inject(DispatchStore);
  private readonly clock = inject(NOW);
  private readonly injector = inject(Injector);
  private readonly mapElement = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly cardElement = viewChild<ElementRef<HTMLElement>>('jobCard');

  private readonly now = signal(this.clock());
  private readonly map = signal<LeafletMap | null>(null);
  private readonly jobLayers = new Map<number, CircleMarker>();
  private readonly technicianLayers = new Map<number, Marker>();
  /** The day (local midnight, in ms) the map last fitted the pins of. */
  private fittedDay: number | null = null;

  protected readonly openedFromMap = OPENED_FROM_MAP;
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusSeverity = STATUS_SEVERITY;
  protected readonly priorityLabels = PRIORITY_LABELS;
  protected readonly prioritySeverity = PRIORITY_SEVERITY;

  /** The job whose pin was clicked; another day starts with none. */
  private readonly selectedId = linkedSignal<Date, number | null>({
    source: this.store.day,
    computation: () => null,
  });
  /** Its job, as the store has it now; null when none, or gone from the day. */
  protected readonly selected = computed(() => {
    const id = this.selectedId();
    return id === null ? null : (this.store.jobs().find((job) => job.id === id) ?? null);
  });
  protected readonly selectedWindow = computed(() => {
    const job = this.selected();
    return job ? formatWindow(job.windowStart, job.windowEnd) : '';
  });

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
    afterNextRender(() => {
      const map = createMap(this.mapElement().nativeElement);
      map.on('click', () => this.closeJob());
      this.map.set(map);
    });
    effect(() => {
      const map = this.map();
      if (map) this.drawJobs(map, this.pins(), this.selected()?.id ?? null);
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

  protected closeJob(): void {
    this.selectedId.set(null);
  }

  /** Shows the pin's job in the card, and moves the map if the card would hide the pin. */
  private selectJob(id: number): void {
    this.selectedId.set(id);
    afterNextRender(() => this.keepPinClearOfCard(id), { injector: this.injector });
  }

  private keepPinClearOfCard(id: number): void {
    const map = this.map();
    const pin = this.jobLayers.get(id);
    const card = this.cardElement()?.nativeElement;
    if (!map || !pin || !card) return;
    const mapBox = map.getContainer().getBoundingClientRect();
    if (mapBox.width === 0) return; // Not laid out (a hidden tab): nothing to measure.
    const cardBox = card.getBoundingClientRect();
    const point = map.latLngToContainerPoint(pin.getLatLng());
    const cardLeft = cardBox.left - mapBox.left - CARD_MARGIN_PX;
    const cardBottom = cardBox.bottom - mapBox.top + CARD_MARGIN_PX;
    if (point.x < cardLeft || point.y > cardBottom) return;
    // Beside the card when there is room for it, otherwise below it (a narrow phone screen).
    map.panBy(cardLeft > mapBox.width / 3 ? [point.x - cardLeft, 0] : [0, point.y - cardBottom]);
  }

  private drawJobs(map: LeafletMap, pins: JobPin[], selectedId: number | null): void {
    syncLayers(map, this.jobLayers, pins, {
      create: (pin) =>
        circleMarker([pin.lat, pin.lng], pinStyle(pin, pin.id === selectedId))
          .bindTooltip(pinTooltip(pin))
          .on('click', () => this.selectJob(pin.id)),
      update: (layer, pin) =>
        layer
          .setLatLng([pin.lat, pin.lng])
          .setStyle(pinStyle(pin, pin.id === selectedId))
          .setTooltipContent(pinTooltip(pin)),
    });
    if (selectedId !== null) this.jobLayers.get(selectedId)?.bringToFront();
    // Once per day, when its pins are in: while another day loads, the pins are the last day's.
    const day = this.store.day().getTime();
    if (this.fittedDay !== day && !this.store.loading() && pins.length > 0) {
      this.fittedDay = day;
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

/**
 * A job's pin: a dot in the colour of its status, bigger and ringed in dark while its job is
 * in the card. Its clicks stay on the pin: a click on the map itself closes the card.
 */
function pinStyle(pin: JobPin, selected: boolean): CircleMarkerOptions {
  return {
    radius: selected ? 13 : 9,
    color: selected ? '#0f172a' : '#ffffff',
    weight: selected ? 3 : 2,
    fillColor: pin.color,
    fillOpacity: 1,
    bubblingMouseEvents: false,
  };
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
