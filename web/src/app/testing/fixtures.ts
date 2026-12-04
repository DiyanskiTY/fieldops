/*
 * Made-up API objects for specs. Only specs import this file.
 */

import type { Customer, JobDetail, JobSummary, Technician } from '../core/api/models';

export function jobSummary(overrides: Partial<JobSummary> = {}): JobSummary {
  return {
    id: 1,
    title: 'Boiler annual service',
    description: null,
    status: 'new',
    priority: 'normal',
    windowStart: '2026-03-10T07:00:00.000Z',
    windowEnd: '2026-03-10T09:00:00.000Z',
    customer: {
      id: 3,
      name: 'Hotel Vereya',
      phone: '+359 42 600 100',
      address: 'bul. Ruski 7, Stara Zagora',
    },
    site: {
      address: 'bul. Ruski 7, Stara Zagora',
      lat: 42.4246,
      lng: 25.6306,
      locatedBy: 'address',
      atCustomerAddress: true,
    },
    technician: null,
    createdAt: '2026-03-09T12:00:00.000Z',
    updatedAt: '2026-03-09T12:00:00.000Z',
    allowedActions: ['assign', 'cancel', 'edit'],
    ...overrides,
  };
}

export function jobDetail(overrides: Partial<JobDetail> = {}): JobDetail {
  return {
    ...jobSummary(),
    events: [
      {
        id: 10,
        kind: 'create',
        fromStatus: null,
        toStatus: 'new',
        user: { id: 1, name: 'Desislava Petrova' },
        technician: null,
        note: null,
        createdAt: '2026-03-09T12:00:00.000Z',
      },
    ],
    photos: [],
    report: null,
    ...overrides,
  };
}

export function technician(overrides: Partial<Technician> = {}): Technician {
  return {
    id: 2,
    name: 'Georgi Ivanov',
    email: 'tech1@fieldops.local',
    role: 'technician',
    onShift: false,
    position: null,
    ...overrides,
  };
}

export function customer(overrides: Partial<Customer> = {}): Customer {
  return {
    id: 3,
    name: 'Hotel Vereya',
    phone: '+359 42 600 100',
    email: 'office@vereya.example',
    address: 'bul. Ruski 7, Stara Zagora',
    lat: 42.4246,
    lng: 25.6306,
    locatedBy: 'address',
    createdAt: '2026-03-01T09:00:00.000Z',
    updatedAt: '2026-03-01T09:00:00.000Z',
    ...overrides,
  };
}
