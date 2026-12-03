import { Routes } from '@angular/router';

import { authGuard, dispatcherGuard, guestGuard } from './core/auth/auth-guards';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'use-the-app',
    title: 'Use the app',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/use-the-app/use-the-app-page').then((m) => m.UseTheAppPage),
  },
  {
    path: '',
    // The dispatcher's layout, with the live connection and the day's store.
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    canActivate: [authGuard, dispatcherGuard],
    canActivateChild: [authGuard, dispatcherGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'board' },
      {
        path: 'board',
        title: 'Board',
        loadComponent: () => import('./features/board/board-page').then((m) => m.BoardPage),
      },
      {
        path: 'map',
        title: 'Map',
        loadComponent: () => import('./features/map/map-page').then((m) => m.MapPage),
      },
      {
        path: 'jobs/new',
        title: 'New job',
        loadComponent: () => import('./features/jobs/job-edit-page').then((m) => m.JobEditPage),
      },
      {
        path: 'jobs/:id',
        title: 'Job',
        loadComponent: () => import('./features/jobs/job-detail-page').then((m) => m.JobDetailPage),
      },
      {
        path: 'jobs/:id/edit',
        title: 'Edit job',
        loadComponent: () => import('./features/jobs/job-edit-page').then((m) => m.JobEditPage),
      },
      {
        path: 'customers',
        title: 'Customers',
        loadComponent: () =>
          import('./features/customers/customers-page').then((m) => m.CustomersPage),
      },
      {
        path: '**',
        title: 'Page not found',
        loadComponent: () =>
          import('./features/not-found/not-found-page').then((m) => m.NotFoundPage),
      },
    ],
  },
];
