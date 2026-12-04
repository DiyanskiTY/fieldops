import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MessageService } from 'primeng/api';

import { NOW } from '../../core/clock';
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

  async function choose(customerId: number): Promise<void> {
    fixture.componentInstance['form'].controls.customerId.setValue(customerId);
    await fixture.whenStable();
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
});
