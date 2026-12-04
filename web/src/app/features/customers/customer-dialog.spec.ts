import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import type { Customer } from '../../core/api/models';
import { PointPicker } from '../../shared/point-picker';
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

    const picker = fixture.debugElement.query(By.directive(PointPicker));
    (picker.componentInstance as PointPicker).point.set({ lat: 42.4251, lng: 25.6343 });
    await fixture.whenStable();
    await submit();
    expect(http.expectOne('/api/customers').request.body).toMatchObject({
      lat: 42.4251,
      lng: 25.6343,
    });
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
