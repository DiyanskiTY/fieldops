import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToastModule } from 'primeng/toast';

import { AuthSession } from '../core/auth/auth-session';
import { DispatchStore } from '../core/dispatch/dispatch-store';
import { LIVE_CONNECTION } from '../core/live/live-connection';
import { SocketIoConnection } from '../core/live/socket-io-connection';
import { BrandMark } from '../shared/brand-mark';

export interface NavItem {
  label: string;
  path: string;
  /** PrimeIcons class, e.g. "pi pi-map". */
  icon: string;
}

const LIVE_LABELS = {
  live: 'Live',
  connecting: 'Reconnecting…',
  offline: 'Offline',
} as const;

/**
 * The dispatcher's layout: skip link, top bar with the brand, navigation, live status and the
 * user, the page, and the app-wide toast and confirmation dialog. It owns the live connection
 * and the day's DispatchStore, so both live exactly as long as a dispatcher is signed in.
 */
@Component({
  selector: 'app-shell',
  imports: [
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    ButtonModule,
    ConfirmDialogModule,
    ToastModule,
    BrandMark,
  ],
  providers: [{ provide: LIVE_CONNECTION, useClass: SocketIoConnection }, DispatchStore],
  templateUrl: './shell.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shell {
  private readonly session = inject(AuthSession);
  private readonly router = inject(Router);
  private readonly store = inject(DispatchStore);

  protected readonly user = this.session.user;
  protected readonly liveState = this.store.liveState;
  /** Jobs outstanding from earlier days, counted on the Board link so they are seen anywhere. */
  protected readonly outstandingCount = computed(() => this.store.outstanding().length);
  protected readonly liveLabel = computed(() => LIVE_LABELS[this.liveState()]);

  protected readonly navItems: readonly NavItem[] = [
    { label: 'Board', path: '/board', icon: 'pi pi-objects-column' },
    { label: 'Map', path: '/map', icon: 'pi pi-map' },
    { label: 'Customers', path: '/customers', icon: 'pi pi-users' },
  ];

  private readonly mainContent = viewChild.required<ElementRef<HTMLElement>>('mainContent');

  /**
   * Moves keyboard focus to the main landmark. The browser cannot follow the link by itself:
   * index.html sets <base href="/">, so "#main-content" resolves to "/#main-content" and would load
   * the root page instead of jumping within the current one.
   */
  protected skipToMainContent(event: Event): void {
    event.preventDefault();
    this.mainContent().nativeElement.focus();
  }

  protected logout(): void {
    this.session.end();
    void this.router.navigateByUrl('/login');
  }
}
