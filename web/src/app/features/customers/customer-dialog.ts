import {
  ChangeDetectionStrategy,
  Component,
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
import type { Customer, CustomerCreate } from '../../core/api/models';
import { PointPicker, type Point } from '../../shared/point-picker';

/** The API's limits (CUSTOMER_LIMITS in api/src/modules/customers/customers.router.ts). */
export const CUSTOMER_LIMITS = { name: 160, phone: 40, email: 255, address: 255 } as const;

type Field = 'name' | 'phone' | 'email' | 'address';

/**
 * Adds or changes a customer. The API looks the address up on the map; when it cannot find it
 * (or the lookup is down), the dispatcher clicks the point on the map instead.
 */
@Component({
  selector: 'app-customer-dialog',
  imports: [
    ReactiveFormsModule,
    ButtonModule,
    DialogModule,
    InputTextModule,
    MessageModule,
    PointPicker,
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
  /** Shown when the dispatcher chose to set the point, or the lookup could not. */
  protected readonly pickOnMap = signal(false);
  protected readonly point = signal<Point | null>(null);
  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly serverErrors = signal<Partial<Record<Field, string>>>({});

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

  protected setPickOnMap(on: boolean): void {
    this.pickOnMap.set(on);
    if (!on) this.point.set(null);
  }

  protected save(): void {
    this.submitted.set(true);
    this.error.set(null);
    this.serverErrors.set({});
    if (this.form.invalid || this.saving()) return;
    if (this.pickOnMap() && this.point() === null) {
      this.error.set('Click on the map where the customer is.');
      return;
    }
    const value = this.form.getRawValue();
    const point = this.pickOnMap() ? this.point() : null;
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
    this.form.reset({
      name: customer?.name ?? '',
      phone: customer?.phone ?? '',
      email: customer?.email ?? '',
      address: customer?.address ?? '',
    });
    this.pickOnMap.set(false);
    this.point.set(customer ? { lat: customer.lat, lng: customer.lng } : null);
    this.submitted.set(false);
    this.error.set(null);
    this.serverErrors.set({});
  }

  private showSaveError(error: ApiError): void {
    // The form already checks the address is there and short enough, so a problem the API
    // finds with it is the lookup's: the address is not on the map.
    const addressNotFound = error.details.some((detail) => detail.field === 'address');
    if (addressNotFound || error.code === 'UPSTREAM_UNAVAILABLE') {
      this.pickOnMap.set(true);
      this.error.set(
        addressNotFound
          ? 'The address was not found on the map. Check it, or click where the customer is.'
          : 'The address lookup is not available right now. Click where the customer is.',
      );
      return;
    }
    const fields: Partial<Record<Field, string>> = {};
    for (const { field, message } of error.details) {
      if (field === 'name' || field === 'phone' || field === 'email' || field === 'address') {
        fields[field] = message;
      }
    }
    this.serverErrors.set(fields);
    if (Object.keys(fields).length === 0) this.error.set(error.message);
  }
}
