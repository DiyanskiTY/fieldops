import { TestBed } from '@angular/core/testing';
import { NonNullableFormBuilder } from '@angular/forms';

import { jobSummary } from '../../testing/fixtures';
import {
  createJobForm,
  JobForm,
  jobFormValue,
  toJobCreate,
  toJobUpdate,
  type SiteChoice,
} from './job-form';

const NOW = new Date(2026, 2, 10, 8, 20); // 10 March 2026, 08:20 local time

const CUSTOMER_ADDRESS = 'bul. Ruski 7, Stara Zagora';
const ELSEWHERE = 'ul. Han Asparuh 12, Stara Zagora';
/** The job at the customer's address (the fixtures' customer). */
const AT_CUSTOMER: SiteChoice = {
  customerAddress: CUSTOMER_ADDRESS,
  locatedBy: 'address',
  point: null,
};

function newForm(): JobForm {
  return createJobForm(TestBed.inject(NonNullableFormBuilder), NOW);
}

describe('the job form', () => {
  it('starts today at the next full hour, for two hours, with normal priority', () => {
    const value = newForm().getRawValue();
    expect(value.windowStart).toEqual(new Date(2026, 2, 10, 9, 0));
    expect(value.windowEnd).toEqual(new Date(2026, 2, 10, 11, 0));
    expect(value.priority).toBe('normal');
    expect(value.customerId).toBeNull();
  });

  it('needs a customer, a title and an address, and limits the title', () => {
    const form = newForm();
    expect(form.controls.customerId.hasError('required')).toBe(true);
    expect(form.controls.title.hasError('required')).toBe(true);
    expect(form.controls.siteAddress.hasError('required')).toBe(true);
    form.controls.title.setValue('x'.repeat(161));
    expect(form.controls.title.hasError('maxlength')).toBe(true);
    form.patchValue({
      customerId: 3,
      title: 'Boiler annual service',
      siteAddress: CUSTOMER_ADDRESS,
    });
    expect(form.valid).toBe(true);
  });

  it('refuses a window that ends before or when it starts', () => {
    const form = newForm();
    form.patchValue({
      customerId: 3,
      title: 'Boiler annual service',
      siteAddress: CUSTOMER_ADDRESS,
    });
    form.controls.windowEnd.setValue(new Date(2026, 2, 10, 9, 0));
    expect(form.hasError('windowOrder')).toBe(true);
    form.controls.windowEnd.setValue(new Date(2026, 2, 10, 8, 0));
    expect(form.hasError('windowOrder')).toBe(true);
    form.controls.windowEnd.setValue(new Date(2026, 2, 10, 9, 30));
    expect(form.hasError('windowOrder')).toBe(false);
    expect(form.valid).toBe(true);
  });

  it('needs both ends of the window', () => {
    const form = newForm();
    form.controls.windowStart.setValue(null);
    expect(form.controls.windowStart.hasError('required')).toBe(true);
    expect(form.hasError('windowOrder')).toBe(false);
  });
});

describe('toJobCreate', () => {
  const value = {
    customerId: 3,
    title: '  Boiler annual service ',
    description: '   ',
    windowStart: new Date('2026-03-10T07:00:00.000Z'),
    windowEnd: new Date('2026-03-10T09:00:00.000Z'),
    priority: 'high' as const,
    siteAddress: ' bul. Ruski 7, Stara Zagora',
  };

  it('trims the text, sends an empty description as null and the window as instants', () => {
    expect(toJobCreate(value, AT_CUSTOMER)).toEqual({
      customerId: 3,
      title: 'Boiler annual service',
      description: null,
      windowStart: '2026-03-10T07:00:00.000Z',
      windowEnd: '2026-03-10T09:00:00.000Z',
      priority: 'high',
    });
  });

  it("sends an address of the job's own to be looked up, or with its point on the map", () => {
    const elsewhere = { ...value, siteAddress: ELSEWHERE };
    expect(toJobCreate(elsewhere, AT_CUSTOMER)).toMatchObject({ siteAddress: ELSEWHERE });
    expect(toJobCreate(elsewhere, AT_CUSTOMER)).not.toHaveProperty('siteLat');
    const point = { lat: 42.43, lng: 25.62 };
    expect(toJobCreate(elsewhere, { ...AT_CUSTOMER, locatedBy: 'map', point })).toMatchObject({
      siteAddress: ELSEWHERE,
      siteLat: 42.43,
      siteLng: 25.62,
    });
  });
});

describe('toJobUpdate', () => {
  const original = jobSummary({ updatedAt: '2026-03-09T12:30:00.000Z' });

  it('sends only what changed, with the updatedAt the form was loaded with', () => {
    const value = {
      ...jobFormValue(original),
      title: 'Boiler repair',
      priority: 'urgent' as const,
    };
    expect(toJobUpdate(value, AT_CUSTOMER, original)).toEqual({
      title: 'Boiler repair',
      priority: 'urgent',
      expectedUpdatedAt: '2026-03-09T12:30:00.000Z',
    });
  });

  it('sends a changed window and a cleared description', () => {
    const withText = jobSummary({ description: 'Old notes' });
    const value = {
      ...jobFormValue(withText),
      description: '',
      windowEnd: new Date('2026-03-10T10:00:00.000Z'),
    };
    expect(toJobUpdate(value, AT_CUSTOMER, withText)).toEqual({
      description: null,
      windowEnd: '2026-03-10T10:00:00.000Z',
      expectedUpdatedAt: withText.updatedAt,
    });
  });

  it('is null when nothing changed', () => {
    expect(toJobUpdate(jobFormValue(original), AT_CUSTOMER, original)).toBeNull();
  });

  it("moves the job to an address of its own, and back to the customer's with null", () => {
    const moved = toJobUpdate(
      { ...jobFormValue(original), siteAddress: ELSEWHERE },
      AT_CUSTOMER,
      original,
    );
    expect(moved).toEqual({ siteAddress: ELSEWHERE, expectedUpdatedAt: original.updatedAt });

    const elsewhere = jobSummary({
      site: {
        address: ELSEWHERE,
        lat: 42.43,
        lng: 25.62,
        locatedBy: 'address',
        atCustomerAddress: false,
      },
    });
    const back = toJobUpdate(
      { ...jobFormValue(elsewhere), siteAddress: CUSTOMER_ADDRESS },
      AT_CUSTOMER,
      elsewhere,
    );
    expect(back).toEqual({ siteAddress: null, expectedUpdatedAt: elsewhere.updatedAt });
    expect(toJobUpdate(jobFormValue(elsewhere), AT_CUSTOMER, elsewhere)).toBeNull();
  });

  it('sends the address again when the way it is put on the map or its point changed', () => {
    const elsewhere = jobSummary({
      site: {
        address: ELSEWHERE,
        lat: 42.43,
        lng: 25.62,
        locatedBy: 'map',
        atCustomerAddress: false,
      },
    });
    const keep = { ...AT_CUSTOMER, locatedBy: 'map' as const, point: { lat: 42.43, lng: 25.62 } };
    expect(toJobUpdate(jobFormValue(elsewhere), keep, elsewhere)).toBeNull();
    expect(
      toJobUpdate(
        jobFormValue(elsewhere),
        { ...keep, point: { lat: 42.44, lng: 25.62 } },
        elsewhere,
      ),
    ).toMatchObject({ siteAddress: ELSEWHERE, siteLat: 42.44, siteLng: 25.62 });
    expect(toJobUpdate(jobFormValue(elsewhere), AT_CUSTOMER, elsewhere)).toEqual({
      siteAddress: ELSEWHERE,
      expectedUpdatedAt: elsewhere.updatedAt,
    });
  });
});
