import { TestBed } from '@angular/core/testing';
import { NonNullableFormBuilder, Validators } from '@angular/forms';

import { applyServerErrors } from './server-errors';

function newForm() {
  return TestBed.inject(NonNullableFormBuilder).group({
    name: ['Hotel Vereya', Validators.required],
    email: ['office@vereya.example', Validators.email],
  });
}

describe('applyServerErrors', () => {
  it('marks the fields the API named and returns the rest', () => {
    const form = newForm();
    const rest = applyServerErrors(form, [
      { field: 'email', message: 'must be a valid email address' },
      { field: 'expectedUpdatedAt', message: 'must be a date-time' },
    ]);
    expect(form.controls.email.getError('server')).toBe('must be a valid email address');
    expect(form.controls.email.touched).toBe(true);
    expect(form.controls.name.valid).toBe(true);
    expect(rest).toEqual(['expectedUpdatedAt: must be a date-time']);
  });

  it('keeps the field’s own errors, and the next edit clears the API’s', () => {
    const form = newForm();
    form.controls.name.setValue('');
    applyServerErrors(form, [{ field: 'name', message: 'is required' }]);
    expect(form.controls.name.errors).toEqual({ required: true, server: 'is required' });
    form.controls.name.setValue('Orbit Print Shop');
    expect(form.controls.name.errors).toBeNull();
  });
});
