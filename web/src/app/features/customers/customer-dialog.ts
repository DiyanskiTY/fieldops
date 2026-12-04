import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { finalize } from 'rxjs';

import { toApiError, type ApiError } from '../../core/api/api-error';
import { CustomersApi } from '../../core/api/fieldops-api';
import { CUSTOMER_LIMITS } from '../../core/api/limits';
import type { Customer, CustomerCreate, LocatedBy } from '../../core/api/models';
import { Locating } from '../../shared/locating';
import type { Point } from '../../shared/point-map';
import { applyServerErrors } from '../../shared/server-errors';

type Field = 'name' | 'phone' | 'email' | 'address';

/**
 * Adds or changes a customer, who is put on the map one of two ways: the API looks the address
 * up, or the dispatcher clicks the point (when the lookup cannot find the address, or finds the
 * wrong place). The dialog opens with the way the customer was put there, and either can be
 * switched to the other.
 */
@Component({
  selector: 'app-customer-dialog',
  imports: [
    ReactiveFormsModule,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    Locating,
  ],
  templateUrl: './customer-dialog.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerDialog {
  private readonly api = inject(CustomersApi);

  readonly visible = model(false);
  /** The customer to change; null to add one. */
  readonly customer = input<Customer | null>(null);
  readonly saved = output<Customer>();

  protected readonly limits = CUSTOMER_LIMITS;
  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(CUSTOMER_LIMITS.name)]],
    phone: ['', Validators.maxLength(CUSTOMER_LIMITS.phone)],
    email: ['', [Validators.email, Validators.maxLength(CUSTOMER_LIMITS.email)]],
    address: ['', [Validators.required, Validators.maxLength(CUSTOMER_LIMITS.address)]],
  });
  protected readonly locatedBy = signal<LocatedBy>('address');
  /** The point set on the map; only ever set while locating by the map. */
  protected readonly point = signal<Point | null>(null);
  /** Where the customer is now: the map opens there before a point is set. */
  protected readonly near = computed(() => {
    const customer = this.customer();
    return customer ? { lat: customer.lat, lng: customer.lng } : null;
  });
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    // A fresh form each time the dialog opens.
    effect(() => {
      if (!this.visible()) return;
      const customer = this.customer();
      untracked(() => this.reset(customer));
    });
  }

  protected showError(field: Field): boolean {
    return (
      this.form.controls[field].invalid && (this.form.controls[field].touched || this.submitted())
    );
  }

  protected save(): void {
    this.submitted.set(true);
    this.error.set(null);
    if (this.form.invalid || this.saving()) return;
    const value = this.form.getRawValue();
    const point = this.locatedBy() === 'map' ? this.point() : null;
    if (this.locatedBy() === 'map' && point === null) {
      this.error.set('Click on the map where the customer is.');
      return;
    }
    // Without a point the API looks the address up, also in place of a point set before.
    const body: CustomerCreate = {
      name: value.name.trim(),
      phone: value.phone.trim() || null,
      email: value.email.trim() || null,
      address: value.address.trim(),
      ...(point ? { lat: point.lat, lng: point.lng } : {}),
    };
    const existing = this.customer();
    const request = existing ? this.api.update(existing.id, body) : this.api.create(body);
    this.saving.set(true);
    request.pipe(finalize(() => this.saving.set(false))).subscribe({
      next: (customer) => {
        this.saved.emit(customer);
        this.visible.set(false);
      },
      error: (error: unknown) => this.showSaveError(toApiError(error)),
    });
  }

  private reset(customer: Customer | null): void {
    const locatedBy = customer?.locatedBy ?? 'address';
    this.form.reset({
      name: customer?.name ?? '',
      phone: customer?.phone ?? '',
      email: customer?.email ?? '',
      address: customer?.address ?? '',
    });
    this.locatedBy.set(locatedBy);
    this.point.set(
      customer && locatedBy === 'map' ? { lat: customer.lat, lng: customer.lng } : null,
    );
    this.submitted.set(false);
    this.error.set(null);
  }

  private showSaveError(error: ApiError): void {
    // The form already checks the address is there and short enough, so a problem the API
    // finds with it is the lookup's: the address is not on the map.
    const addressNotFound = error.details.some((detail) => detail.field === 'address');
    if (addressNotFound || error.code === 'UPSTREAM_UNAVAILABLE') {
      this.locatedBy.set('map');
      this.error.set(
        addressNotFound
          ? 'The address was not found on the map. Check it, or click where the customer is.'
          : 'The address lookup is not available right now. Click where the customer is.',
      );
      return;
    }
    const rest = applyServerErrors(this.form, error.details);
    if (error.details.length === 0) this.error.set(error.message);
    else if (rest.length > 0) this.error.set(rest.join(' · '));
  }
}
