import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';

import { NOW } from '../../core/clock';
import { By } from '@angular/platform-browser';

import { Locating } from '../../shared/locating';
import { customer, jobDetail } from '../../testing/fixtures';
import { JobEditPage } from './job-edit-page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

// Two customers with the same name: what tells them apart is shown with the one chosen.
const VEREYA_CENTRE = customer({
  id: 3,
  name: 'Hotel Vereya',
  address: 'bul. Ruski 7, Stara Zagora',
  phone: '+359 42 600 100',
  email: 'office@vereya.example',
});
const VEREYA_GARDEN = customer({
  id: 4,
  name: 'Hotel Vereya',
  address: 'ul. General Gurko 54, Stara Zagora',
  phone: '+359 42 600 102',
  email: null,
  lat: 42.4301,
  lng: 25.6412,
});

describe('JobEditPage', () => {
  let fixture: ComponentFixture<JobEditPage>;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        MessageService,
        { provide: NOW, useValue: () => new Date(2026, 2, 10, 8, 20) },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  async function open(jobId?: number): Promise<void> {
    fixture = TestBed.createComponent(JobEditPage);
    if (jobId !== undefined) fixture.componentRef.setInput('id', String(jobId));
    await fixture.whenStable();
    http.expectOne('/api/customers').flush({ data: [VEREYA_CENTRE, VEREYA_GARDEN] });
    await settle();
    await fixture.whenStable();
  }

  /** As the dropdown does when the dispatcher picks a customer. */
  async function choose(customerId: number): Promise<void> {
    fixture.componentInstance['form'].controls.customerId.setValue(customerId);
    fixture.componentInstance['customerChosen']();
    await fixture.whenStable();
  }

  async function type(id: string, value: string): Promise<void> {
    const input = (fixture.nativeElement as HTMLElement).querySelector(
      `#${id}`,
    ) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  const siteAddress = () => fixture.componentInstance['form'].controls.siteAddress.value;
  const locating = () =>
    fixture.debugElement.query(By.directive(Locating))?.componentInstance as Locating | undefined;

  /** Submits the form and answers the request with an error, so that the page stays. */
  async function submit(): Promise<Record<string, unknown>> {
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    const request = http.expectOne('/api/jobs');
    const body = request.request.body as Record<string, unknown>;
    request.flush(
      { error: { code: 'INTERNAL_ERROR', message: 'Not this time' } },
      { status: 500, statusText: 'Error' },
    );
    await settle();
    await fixture.whenStable();
    return body;
  }

  const byTestId = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${id}"]`);
  const text = (id: string) => byTestId(id)?.textContent?.replace(/\s+/g, ' ').trim();

  it('asks for a customer before showing one', async () => {
    await open();
    expect(byTestId('customer-summary')).toBeNull();
    expect(text('no-customer')).toContain('Choose a customer');
  });

  it('shows the chosen customer, so that a namesake is not taken for them', async () => {
    await open();
    await choose(3);
    expect(text('customer-name')).toBe('Hotel Vereya');
    expect(text('customer-summary')).toContain('bul. Ruski 7, Stara Zagora');
    expect(byTestId('customer-phone')?.querySelector('a')?.getAttribute('href')).toBe(
      'tel:+359 42 600 100',
    );
    expect(byTestId('customer-email')?.querySelector('a')?.getAttribute('href')).toBe(
      'mailto:office@vereya.example',
    );
    expect(byTestId('customer-summary')?.querySelector('app-point-map')).not.toBeNull();

    await choose(4);
    expect(text('customer-summary')).toContain('ul. General Gurko 54, Stara Zagora');
    expect(text('customer-summary')).not.toContain('bul. Ruski 7');
    expect(text('customer-email')).toBe('None, so the report cannot be emailed');
  });

  it('shows the customer of the job being edited', async () => {
    await open(12);
    http
      .expectOne('/api/jobs/12')
      .flush(jobDetail({ id: 12, customer: { ...VEREYA_GARDEN }, allowedActions: ['edit'] }));
    await settle();
    await fixture.whenStable();
    expect(text('customer-summary')).toContain('ul. General Gurko 54, Stara Zagora');
  });

  it('lets the dropdown find a customer by address, phone or email', async () => {
    await open();
    const options = fixture.componentInstance['customerOptions']();
    expect(options.map((option) => option.search)).toEqual([
      'Hotel Vereya bul. Ruski 7, Stara Zagora +359 42 600 100 office@vereya.example',
      'Hotel Vereya ul. General Gurko 54, Stara Zagora +359 42 600 102 ',
    ]);
  });

  describe('the address of the job', () => {
    const ELSEWHERE = 'ul. Han Asparuh 12, Stara Zagora';

    async function newJobFor(customerId: number): Promise<void> {
      await open();
      await choose(customerId);
      await type('job-title', 'Boiler annual service');
    }

    it("is filled in with the chosen customer's address, and follows another choice", async () => {
      await open();
      await choose(3);
      expect(siteAddress()).toBe('bul. Ruski 7, Stara Zagora');
      expect(text('site-at-customer')).toContain("The customer's address");
      expect(locating()).toBeUndefined();

      await choose(4);
      expect(siteAddress()).toBe('ul. General Gurko 54, Stara Zagora');
    });

    it("keeps an address of the job's own when another customer is chosen", async () => {
      await open();
      await choose(3);
      await type('job-site', ELSEWHERE);
      expect(text('site-elsewhere')).toContain('for this job only');
      expect(locating()).toBeDefined();

      await choose(4);
      expect(siteAddress()).toBe(ELSEWHERE);
    });

    it("creates a job at the customer's address without an address of its own", async () => {
      await newJobFor(3);
      const body = await submit();
      expect(body['customerId']).toBe(3);
      expect(body).not.toHaveProperty('siteAddress');
    });

    it('creates a job somewhere else, looked up or at the point set on the map', async () => {
      await newJobFor(3);
      await type('job-site', ELSEWHERE);
      expect(await submit()).toMatchObject({ siteAddress: ELSEWHERE });

      locating()!.locatedBy.set('map');
      locating()!.point.set({ lat: 42.4311, lng: 25.6187 });
      await fixture.whenStable();
      expect(await submit()).toMatchObject({
        siteAddress: ELSEWHERE,
        siteLat: 42.4311,
        siteLng: 25.6187,
      });
    });

    it('asks for the point on the map when the address of the job is not found', async () => {
      await newJobFor(3);
      await type('job-site', 'Nowhere street 0');
      (fixture.nativeElement as HTMLElement)
        .querySelector('form')!
        .dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      http.expectOne('/api/jobs').flush(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'siteAddress: could not be found on the map',
            details: [
              {
                field: 'siteAddress',
                message: 'could not be found on the map; send siteLat and siteLng',
              },
            ],
          },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      await settle();
      await fixture.whenStable();
      expect(locating()!.locatedBy()).toBe('map');
      expect(byTestId('point-picker')).not.toBeNull();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain(
        "The job's address was not found on the map",
      );
    });

    it('opens a job somewhere else with its address and the point set on the map', async () => {
      await open(12);
      http.expectOne('/api/jobs/12').flush(
        jobDetail({
          id: 12,
          customer: {
            id: 3,
            name: 'Hotel Vereya',
            phone: null,
            address: 'bul. Ruski 7, Stara Zagora',
          },
          site: {
            address: ELSEWHERE,
            lat: 42.4311,
            lng: 25.6187,
            locatedBy: 'map',
            atCustomerAddress: false,
          },
          allowedActions: ['edit'],
        }),
      );
      await settle();
      await fixture.whenStable();
      expect(siteAddress()).toBe(ELSEWHERE);
      expect(locating()!.locatedBy()).toBe('map');
      expect(locating()!.point()).toEqual({ lat: 42.4311, lng: 25.6187 });
    });
  });
});
