import { TestBed } from '@angular/core/testing';
import { NonNullableFormBuilder } from '@angular/forms';

import { jobSummary } from '../../testing/fixtures';
import {
  applyServerErrors,
  createJobForm,
  JobForm,
  jobFormValue,
  toJobCreate,
  toJobUpdate,
} from './job-form';

const NOW = new Date(2026, 2, 10, 8, 20); // 10 March 2026, 08:20 local time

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

  it('needs a customer and a title, and limits the title', () => {
    const form = newForm();
    expect(form.controls.customerId.hasError('required')).toBe(true);
    expect(form.controls.title.hasError('required')).toBe(true);
    form.controls.title.setValue('x'.repeat(161));
    expect(form.controls.title.hasError('maxlength')).toBe(true);
    form.patchValue({ customerId: 3, title: 'Boiler annual service' });
    expect(form.valid).toBe(true);
  });

  it('refuses a window that ends before or when it starts', () => {
    const form = newForm();
    form.patchValue({ customerId: 3, title: 'Boiler annual service' });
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
  it('trims the text, sends an empty description as null and the window as instants', () => {
    expect(
      toJobCreate({
        customerId: 3,
        title: '  Boiler annual service ',
        description: '   ',
        windowStart: new Date('2026-03-10T07:00:00.000Z'),
        windowEnd: new Date('2026-03-10T09:00:00.000Z'),
        priority: 'high',
      }),
    ).toEqual({
      customerId: 3,
      title: 'Boiler annual service',
      description: null,
      windowStart: '2026-03-10T07:00:00.000Z',
      windowEnd: '2026-03-10T09:00:00.000Z',
      priority: 'high',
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
    expect(toJobUpdate(value, original)).toEqual({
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
    expect(toJobUpdate(value, withText)).toEqual({
      description: null,
      windowEnd: '2026-03-10T10:00:00.000Z',
      expectedUpdatedAt: withText.updatedAt,
    });
  });

  it('is null when nothing changed', () => {
    expect(toJobUpdate(jobFormValue(original), original)).toBeNull();
  });
});

describe('applyServerErrors', () => {
  it('marks the fields the API named and returns the rest', () => {
    const form = newForm();
    const rest = applyServerErrors(form, [
      { field: 'windowEnd', message: 'must be after windowStart' },
      { field: 'customerId', message: 'does not exist' },
      { field: 'expectedUpdatedAt', message: 'must be a date-time' },
    ]);
    expect(form.controls.windowEnd.getError('server')).toBe('must be after windowStart');
    expect(form.controls.customerId.getError('server')).toBe('does not exist');
    expect(rest).toEqual(['expectedUpdatedAt: must be a date-time']);
  });
});
