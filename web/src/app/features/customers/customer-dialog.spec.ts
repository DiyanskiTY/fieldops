import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import type { Customer } from '../../core/api/models';
import { PointMap } from '../../shared/point-map';
import { customer } from '../../testing/fixtures';
import { CustomerDialog } from './customer-dialog';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('CustomerDialog', () => {
  let fixture: ComponentFixture<CustomerDialog>;
  let http: HttpTestingController;
  let saved: Customer[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  async function open(existing: Customer | null = null): Promise<void> {
    fixture = TestBed.createComponent(CustomerDialog);
    saved = [];
    fixture.componentInstance.saved.subscribe((customer) => saved.push(customer));
    fixture.componentRef.setInput('customer', existing);
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
  }

  // The dialog may render its content outside the component's element, so look in the document.
  const byId = (id: string) => document.getElementById(id);
  const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`);

  async function type(id: string, value: string): Promise<void> {
    const input = byId(id) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    byId('customer-form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  async function answer(body: object, status = 200): Promise<void> {
    const request = http.expectOne('/api/customers');
    request.flush(body, { status, statusText: status === 200 ? 'OK' : 'Error' });
    await settle();
    await fixture.whenStable();
  }

  /** Clicks one of the two ways of putting the customer on the map. */
  async function locateBy(label: 'Look the address up' | 'Set the point on the map') {
    const options = document.querySelectorAll<HTMLElement>(
      '[data-testid="locating"] [role="button"]',
    );
    const option = [...options].find((element) => element.textContent?.includes(label));
    option!.click();
    await fixture.whenStable();
  }

  const pointMap = () =>
    fixture.debugElement.query(By.directive(PointMap))?.componentInstance as PointMap | undefined;

  async function setPoint(point: { lat: number; lng: number }): Promise<void> {
    pointMap()!.point.set(point);
    await fixture.whenStable();
  }

  async function fillNewCustomer(): Promise<void> {
    await open();
    await type('customer-name', '  Orbit Print Shop ');
    await type('customer-address', 'ul. Sv. Knyaz Boris 50, Stara Zagora');
  }

  it('adds a customer, sending empty optional fields as null', async () => {
    await fillNewCustomer();
    await submit();
    const request = http.expectOne('/api/customers');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      name: 'Orbit Print Shop',
      phone: null,
      email: null,
      address: 'ul. Sv. Knyaz Boris 50, Stara Zagora',
    });
    request.flush(customer({ id: 9, name: 'Orbit Print Shop' }));
    await settle();
    expect(saved.map((one) => one.id)).toEqual([9]);
    expect(fixture.componentInstance.visible()).toBe(false);
  });

  it('asks for the point on the map when the address is not found, then sends it', async () => {
    await fillNewCustomer();
    expect(byTestId('point-picker')).toBeNull();
    await submit();
    await answer(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'address: was not found on the map',
          details: [{ field: 'address', message: 'was not found on the map' }],
        },
      },
      400,
    );
    expect(byTestId('point-picker')).not.toBeNull();
    expect(byTestId('dialog-error')?.textContent).toContain('not found on the map');

    await submit(); // no point yet: nothing is sent
    expect(byTestId('dialog-error')?.textContent).toContain('Click on the map');

    await setPoint({ lat: 42.4251, lng: 25.6343 });
    await submit();
    expect(http.expectOne('/api/customers').request.body).toMatchObject({
      lat: 42.4251,
      lng: 25.6343,
    });
  });

  it('removes a point set on the map when switched to looking the address up', async () => {
    await fillNewCustomer();
    expect(byTestId('address-lookup')?.textContent).toContain('looked up on the map');
    await locateBy('Set the point on the map');
    await setPoint({ lat: 42.4251, lng: 25.6343 });
    expect(byTestId('picked-point')?.textContent).toContain('42.4251, 25.6343');

    await locateBy('Look the address up');
    expect(byTestId('point-picker')).toBeNull();
    await submit();
    const request = http.expectOne('/api/customers');
    expect(request.request.body).not.toHaveProperty('lat');
    expect(request.request.body).not.toHaveProperty('lng');
    request.flush(customer({ id: 9 }));
    await settle();
  });

  it('starts a new point after switching back to the map', async () => {
    await fillNewCustomer();
    await locateBy('Set the point on the map');
    await setPoint({ lat: 42.4251, lng: 25.6343 });
    await locateBy('Look the address up');
    await locateBy('Set the point on the map');
    expect(pointMap()!.point()).toBeNull();
    expect(byTestId('picked-point')?.textContent).toContain('Click on the map');

    await submit(); // no point yet: nothing is sent
    expect(byTestId('dialog-error')?.textContent).toContain('Click on the map');
  });

  it('opens a customer whose point was set on the map with that point, and keeps it', async () => {
    await open(customer({ locatedBy: 'map', lat: 42.4301, lng: 25.6412 }));
    expect(pointMap()!.point()).toEqual({ lat: 42.4301, lng: 25.6412 });
    await type('customer-phone', '+359 42 600 109');
    await submit();
    const request = http.expectOne('/api/customers/3');
    expect(request.request.body).toMatchObject({
      phone: '+359 42 600 109',
      lat: 42.4301,
      lng: 25.6412,
    });
    request.flush(customer({ locatedBy: 'map' }));
    await settle();
  });

  it('has the address looked up in place of a point set on the map', async () => {
    await open(customer({ locatedBy: 'map', lat: 42.4301, lng: 25.6412 }));
    await locateBy('Look the address up');
    expect(byTestId('address-lookup')?.textContent).toContain(
      'The point set on the map is removed',
    );
    await submit();
    const request = http.expectOne('/api/customers/3');
    expect(request.request.body).toEqual({
      name: 'Hotel Vereya',
      phone: '+359 42 600 100',
      email: 'office@vereya.example',
      address: 'bul. Ruski 7, Stara Zagora',
    });
    request.flush(customer());
    await settle();
  });

  it('makes a fresh map each time it opens', async () => {
    await open(customer({ locatedBy: 'map', lat: 42.4301, lng: 25.6412 }));
    const first = pointMap();
    fixture.componentRef.setInput('visible', false);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 500)); // the dialog's closing animation
    fixture.componentRef.setInput(
      'customer',
      customer({ id: 4, locatedBy: 'map', lat: 42.41, lng: 25.62 }),
    );
    fixture.componentRef.setInput('visible', true);
    await fixture.whenStable();
    expect(pointMap()).not.toBe(first);
    expect(pointMap()!.point()).toEqual({ lat: 42.41, lng: 25.62 });
  });

  it('opens the map where a looked-up customer is now, with no point yet', async () => {
    await open(customer({ locatedBy: 'address', lat: 42.4246, lng: 25.6306 }));
    expect(byTestId('point-picker')).toBeNull();
    await locateBy('Set the point on the map');
    expect(pointMap()!.point()).toBeNull();
    expect(pointMap()!.near()).toEqual({ lat: 42.4246, lng: 25.6306 });
  });

  it('offers the map when the address lookup is down', async () => {
    await fillNewCustomer();
    await submit();
    await answer(
      { error: { code: 'UPSTREAM_UNAVAILABLE', message: 'The address lookup is not available' } },
      503,
    );
    expect(byTestId('point-picker')).not.toBeNull();
    expect(byTestId('dialog-error')?.textContent).toContain('not available right now');
  });

  it('shows a problem the API found under its field until the field is changed', async () => {
    await open(customer());
    await submit();
    const request = http.expectOne('/api/customers/3');
    expect(request.request.method).toBe('PATCH');
    request.flush(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'email: is used by another customer',
          details: [{ field: 'email', message: 'is used by another customer' }],
        },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();
    await fixture.whenStable();
    expect(byTestId('email-error')?.textContent).toContain('is used by another customer');
    expect(byTestId('dialog-error')).toBeNull();

    await type('customer-email', 'bookings@vereya.example');
    expect(byTestId('email-error')).toBeNull();
    expect(saved).toEqual([]);
  });
});
