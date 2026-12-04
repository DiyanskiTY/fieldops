import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import type { JobSummary } from '../../core/api/models';
import { NOW } from '../../core/clock';
import { DispatchStore } from '../../core/dispatch/dispatch-store';
import { LIVE_CONNECTION } from '../../core/live/live-connection';
import { OPENED_FROM_MAP } from '../../shared/back-link';
import { FakeLiveConnection } from '../../testing/fake-live-connection';
import {
  answerOutstanding,
  isDayJobsRequest,
  isOutstandingRequest,
} from '../../testing/dispatch-requests';
import { jobSummary, technician } from '../../testing/fixtures';
import { MapPage } from './map-page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const ROUTER_SETUP = jobSummary({
  id: 7,
  title: 'Router setup for new flat',
  description: 'Fibre is in; set up the router and the mesh points.',
  status: 'assigned',
  priority: 'high',
  technician: { id: 2, name: 'Georgi Ivanov' },
  updatedAt: '2026-03-10T07:00:00.000Z',
  customer: {
    id: 5,
    name: 'Dimitar Kostov',
    phone: '+359 88 123 4567',
    address: 'ul. Tsar Simeon Veliki 112, Stara Zagora',
  },
  site: {
    address: 'ul. Tsar Simeon Veliki 112, Stara Zagora',
    lat: 42.4268,
    lng: 25.6262,
    locatedBy: 'address',
    atCustomerAddress: true,
  },
});
const BOILER = jobSummary({
  id: 8,
  customer: { ...ROUTER_SETUP.customer, id: 6 },
  site: { ...ROUTER_SETUP.site, lat: 42.42 },
});

describe('MapPage', () => {
  let fixture: ComponentFixture<MapPage>;
  let http: HttpTestingController;
  let live: FakeLiveConnection;
  let navigations: unknown[];

  beforeEach(async () => {
    live = new FakeLiveConnection();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        DispatchStore,
        { provide: LIVE_CONNECTION, useValue: live },
        { provide: NOW, useValue: () => new Date(2026, 2, 10, 9, 30) },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigations = [];
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockImplementation((commands) => {
      navigations.push(commands);
      return Promise.resolve(true);
    });
    vi.spyOn(router, 'navigateByUrl').mockImplementation((url) => {
      navigations.push(url);
      return Promise.resolve(true);
    });

    fixture = TestBed.createComponent(MapPage);
    http.expectOne(isDayJobsRequest).flush({ data: [ROUTER_SETUP, BOILER] });
    http.expectOne('/api/technicians').flush({ data: [technician()] });
    answerOutstanding(http);
    await settle();
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  const page = () => fixture.nativeElement as HTMLElement;
  const card = () => page().querySelector('[data-testid="selected-job"]');
  // The pins are Leaflet layers; a click on one is fired on the layer itself.
  const pin = (id: number) => fixture.componentInstance['jobLayers'].get(id)!;

  async function clickPin(id: number): Promise<void> {
    pin(id).fire('click');
    await fixture.whenStable();
  }

  it('shows the job of a clicked pin over the map, without leaving the map', async () => {
    expect(card()).toBeNull();
    await clickPin(7);

    const text = card()?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Router setup for new flat');
    expect(text).toContain('Assigned');
    expect(text).toContain('High priority');
    expect(text).toContain('Dimitar Kostov');
    expect(text).toContain('ul. Tsar Simeon Veliki 112, Stara Zagora');
    expect(text).toContain('Georgi Ivanov');
    expect(text).toContain('Fibre is in');
    expect(card()?.querySelector('a[href^="tel:"]')?.getAttribute('href')).toBe(
      'tel:+359 88 123 4567',
    );
    expect(card()?.querySelector('[data-testid="open-job"]')?.getAttribute('href')).toBe('/jobs/7');
    expect(navigations).toEqual([]);
  });

  it('opens the job’s page so that its back link returns to the map', async () => {
    await clickPin(7);
    (card()?.querySelector('[data-testid="open-job"]') as HTMLAnchorElement).click();
    const navigateByUrl = vi.mocked(TestBed.inject(Router).navigateByUrl);
    expect(navigateByUrl).toHaveBeenCalledTimes(1);
    const [url, extras] = navigateByUrl.mock.calls[0]!;
    expect(String(url)).toBe('/jobs/7');
    expect(extras).toMatchObject({ state: OPENED_FROM_MAP });
  });

  it('makes the chosen pin stand out, and shows another job when another pin is clicked', async () => {
    await clickPin(7);
    expect(pin(7).options.radius).toBeGreaterThan(pin(8).options.radius!);
    await clickPin(8);
    expect(card()?.textContent).toContain('Boiler annual service');
    expect(pin(8).options.radius).toBeGreaterThan(pin(7).options.radius!);
  });

  it('follows the job live', async () => {
    await clickPin(7);
    live.send({
      type: 'job.changed',
      job: { ...ROUTER_SETUP, status: 'en_route', updatedAt: '2026-03-10T07:05:00.000Z' },
    });
    await fixture.whenStable();
    expect(card()?.textContent).toContain('On the way');
  });

  it('closes when the job leaves the day', async () => {
    await clickPin(7);
    const tomorrow: Partial<JobSummary> = {
      windowStart: '2026-03-11T07:00:00.000Z',
      windowEnd: '2026-03-11T09:00:00.000Z',
      updatedAt: '2026-03-10T07:05:00.000Z',
    };
    live.send({ type: 'job.changed', job: { ...ROUTER_SETUP, ...tomorrow } });
    await fixture.whenStable();
    expect(card()).toBeNull();
  });

  describe('another day', () => {
    const tomorrow = new Date(2026, 2, 11);
    const FAR_AWAY = jobSummary({
      id: 20,
      windowStart: '2026-03-11T07:00:00.000Z',
      windowEnd: '2026-03-11T09:00:00.000Z',
      customer: { ...ROUTER_SETUP.customer, id: 9 },
      site: { ...ROUTER_SETUP.site, lat: 42.3, lng: 25.4 },
    });

    async function showTomorrow(jobs: JobSummary[]): Promise<void> {
      (page().querySelector('[data-testid="next-day"] button') as HTMLButtonElement).click();
      await fixture.whenStable();
      const request = http.expectOne(isDayJobsRequest);
      expect(request.request.params.get('from')).toBe(tomorrow.toISOString());
      request.flush({ data: jobs });
      http.expectOne('/api/technicians').flush({ data: [technician()] });
      answerOutstanding(http);
      await settle();
      await fixture.whenStable();
    }

    it('is shown with the arrows, as on the board, with its pins', async () => {
      expect(page().querySelector('[data-testid="day"]')?.textContent).toContain('10 March');
      await showTomorrow([FAR_AWAY]);
      expect(page().querySelector('[data-testid="day"]')?.textContent).toContain('11 March');
      expect([...fixture.componentInstance['jobLayers'].keys()]).toEqual([20]);
      expect(page().querySelector('[data-testid="today"]')).not.toBeNull();
    });

    it('closes the card, which stays closed back on the first day', async () => {
      await clickPin(7);
      await showTomorrow([FAR_AWAY]);
      expect(card()).toBeNull();
      (page().querySelector('[data-testid="today"] button') as HTMLButtonElement).click();
      await fixture.whenStable();
      http.expectOne(isDayJobsRequest).flush({ data: [ROUTER_SETUP, BOILER] });
      http.expectOne('/api/technicians').flush({ data: [technician()] });
      answerOutstanding(http);
      await settle();
      await fixture.whenStable();
      expect(card()).toBeNull();
    });

    it('fits the map to its pins once they have loaded', async () => {
      await showTomorrow([FAR_AWAY]);
      const center = fixture.componentInstance['map']()!.getCenter();
      expect(center.lat).toBeCloseTo(42.3, 4);
      expect(center.lng).toBeCloseTo(25.4, 4);
    });

    it('says so when it cannot be loaded, and loads it again on request', async () => {
      (page().querySelector('[data-testid="next-day"] button') as HTMLButtonElement).click();
      await fixture.whenStable();
      http.expectOne(isDayJobsRequest).flush(null, { status: 502, statusText: 'Bad Gateway' });
      http.match('/api/technicians');
      http.match(isOutstandingRequest);
      await settle();
      await fixture.whenStable();
      expect(page().querySelector('[data-testid="map-error"]')?.textContent).toContain(
        'could not be loaded',
      );
      (page().querySelector('[data-testid="map-error"] button') as HTMLButtonElement).click();
      http.expectOne(isDayJobsRequest).flush({ data: [] });
      http.expectOne('/api/technicians').flush({ data: [] });
      answerOutstanding(http);
      await settle();
      await fixture.whenStable();
      expect(page().querySelector('[data-testid="map-error"]')).toBeNull();
    });
  });

  it('closes with its button, with Escape, and with a click on the map', async () => {
    await clickPin(7);
    (page().querySelector('[data-testid="close-job"] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(card()).toBeNull();

    await clickPin(7);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(card()).toBeNull();

    await clickPin(7);
    fixture.componentInstance['map']()!.fire('click');
    await fixture.whenStable();
    expect(card()).toBeNull();
    expect(pin(7).options.radius).toBe(pin(8).options.radius);
  });
});
