import type { FormGroup } from '@angular/forms';

import type { ErrorDetail } from '../core/api/models';

/**
 * Puts the API's field problems on the form's controls, as the error `server` with the API's
 * message (editing the field clears it, as its validators run again). Returns the problems of
 * fields the form does not have, as "field: message", for the form to show above its fields.
 */
export function applyServerErrors(form: FormGroup, details: readonly ErrorDetail[]): string[] {
  const rest: string[] = [];
  for (const { field, message } of details) {
    const control = form.get(field);
    if (control) {
      control.setErrors({ ...control.errors, server: message });
      control.markAsTouched();
    } else {
      rest.push(`${field}: ${message}`);
    }
  }
  return rest;
}
