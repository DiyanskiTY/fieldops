import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { MessageModule } from 'primeng/message';
import { TableModule } from 'primeng/table';
import { debounceTime, distinctUntilChanged, map, merge, Subject } from 'rxjs';

import { toApiError } from '../../core/api/api-error';
import { CustomersApi } from '../../core/api/fieldops-api';
import type { Customer } from '../../core/api/models';
import { remoteState } from '../../shared/remote-state';
import { CustomerDialog } from './customer-dialog';

/** The company's customers: search, add, change and delete (one with jobs cannot be). */
@Component({
  selector: 'app-customers-page',
  imports: [
    FormsModule,
    ButtonModule,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    MessageModule,
    TableModule,
    CustomerDialog,
  ],
  templateUrl: './customers-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomersPage {
  private readonly api = inject(CustomersApi);
  private readonly messages = inject(MessageService);
  private readonly confirmation = inject(ConfirmationService);
  private readonly reloads = new Subject<void>();

  protected readonly query = signal('');
  /** The list for the search, again after every change. */
  protected readonly list = toSignal(
    remoteState(
      merge(
        toObservable(this.query).pipe(debounceTime(250), distinctUntilChanged()),
        this.reloads.pipe(map(() => this.query())),
      ),
      (query) => this.api.list(query.trim() || undefined),
    ),
    { requireSync: true },
  );
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<Customer | null>(null);

  protected add(): void {
    this.editing.set(null);
    this.dialogOpen.set(true);
  }

  protected edit(customer: Customer): void {
    this.editing.set(customer);
    this.dialogOpen.set(true);
  }

  protected saved(customer: Customer): void {
    this.messages.add({ severity: 'success', summary: `${customer.name} was saved` });
    this.reloads.next();
  }

  protected remove(customer: Customer): void {
    this.confirmation.confirm({
      header: 'Delete the customer?',
      message: `${customer.name} will be deleted. A customer who has jobs cannot be deleted.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Delete',
      rejectLabel: 'Keep',
      acceptButtonProps: { severity: 'danger' },
      rejectButtonProps: { severity: 'secondary', text: true },
      accept: () =>
        this.api.remove(customer.id).subscribe({
          next: () => {
            this.messages.add({ severity: 'success', summary: `${customer.name} was deleted` });
            this.reloads.next();
          },
          error: (error: unknown) =>
            this.messages.add({
              severity: 'error',
              summary: `${customer.name} was not deleted`,
              detail: toApiError(error).message,
            }),
        }),
    });
  }
}
